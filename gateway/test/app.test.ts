import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { beforeEach, expect, test } from 'vitest';
import { blindSign, encodeHeader, openTicket, randomScalar, sealTicket, type Domain } from '@farebox/client/tickets';
import { createGateway, type Env } from '../src/app.ts';
import type { Forward } from '../src/nodes.ts';
import { Store } from '../src/store.ts';

const contract = `0x${'ab'.repeat(20)}` as const;
const sk = randomScalar();
const GENESIS = 1_700_000_000;
const EPOCH = 60 * 86_400;
const db = new PGlite();
await db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
let epoch = 0;
let asked: string[] = [];
let broken = false;
const fakeNode: Forward = async (_chain, calls) => {
  asked.push(...calls.map((c) => c.method));
  if (broken && calls[0]!.method === 'eth_getBalance') throw new Error('down');
  return calls.map((c) => {
    const block = { number: '0x10', timestamp: '0x' + (GENESIS + epoch * EPOCH + 5).toString(16), transactions: ['0x1'] };
    return { jsonrpc: '2.0', id: c.id, result: c.method === 'eth_getBlockByNumber' ? block : '0x1' };
  });
};
let now = 1_800_000_000_000;
const env = (over: Partial<Env> = {}): Env => ({
  store: new Store(db), contract, genesis: GENESIS, keys: new Map([[0, sk], [1, sk + 1n]]), forward: fakeNode,
  apiKeys: new Set(['test-key']), issuer: null, isExit: () => true, now: () => now, ...over,
}); // prettier-ignore

function ticket(over: Partial<Domain> = {}, key = sk): string {
  const d: Domain = { chainId: 97, contract, epoch: 0, ...over };
  const { sealed, blinded } = sealTicket(d);
  return encodeHeader(openTicket(d, sealed, blindSign(blinded, key), bls12_381.G2.Point.BASE.multiply(key)));
}
const WALLET = '0x' + '11'.repeat(20);
const balance = { jsonrpc: '2.0', id: 77, method: 'eth_getBalance', params: [WALLET, 'latest'] };
const post = (g: ReturnType<typeof createGateway>, header: Record<string, string>, body: unknown = balance, chain = 97) =>
  g(new Request(`http://x/api/rpc/${chain}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '198.51.100.7', ...header }, body: JSON.stringify(body) }));
const ride = (g: ReturnType<typeof createGateway>, authorization: string, body?: unknown, chain?: number) => post(g, { authorization }, body, chain);

beforeEach(async () => {
  [epoch, asked, broken, now] = [0, [], false, now + 100_000];
  await db.exec('truncate log, spent, issues, counters');
});

test('a ticket buys one answer, and the id comes back', async () => {
  const res = await ride(createGateway(env()), ticket());
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 77, result: '0x1' });
});

test('one ticket, 20 requests at once: one answer, 19 refusals, one question to the node', async () => {
  const g = createGateway(env());
  const t = ticket();
  const all = await Promise.all(Array.from({ length: 20 }, () => ride(g, t)));
  expect(all.map((r) => r.status).sort()).toEqual([200, ...Array(19).fill(409)]);
  expect(asked.filter((m) => m === 'eth_getBalance')).toHaveLength(1);
});

test('tickets for another contract, chain, epoch or key are refused, and good ones from the same address still work', async () => {
  const g = createGateway(env());
  const bad = [
    ticket({ contract: `0x${'cd'.repeat(20)}` }), ticket({ chainId: 56 }), ticket({}, sk + 5n), ticket({ epoch: 1 }, sk + 1n),
    'Farebox AAAA', 'Bearer x', '',
  ]; // prettier-ignore
  for (const b of bad) expect((await ride(g, b)).status).toBe(401);
  expect((await ride(g, ticket())).status).toBe(200);
  expect(asked.filter((m) => m === 'eth_getBalance')).toHaveLength(1);
});

test('epochs: good in its own and the next one, over after that', async () => {
  const at = async (e: number) => {
    epoch = e;
    return (await ride(createGateway(env()), ticket())).status;
  };
  expect([await at(0), await at(1), await at(2)]).toEqual([200, 200, 410]);
});

test('a ticket bought on 97 pays for opBNB; mainnets take no transactions; other chains do not exist', async () => {
  const g = createGateway(env());
  expect((await ride(g, ticket(), balance, 5611)).status).toBe(200);
  const send = { ...balance, method: 'eth_sendRawTransaction', params: ['0x00'] };
  expect((await ride(g, ticket(), send, 56)).status).toBe(403);
  expect((await ride(g, ticket(), balance, 1)).status).toBe(404);
});

test('a request that cannot be served does not burn the ticket; a node that fails does', async () => {
  const g = createGateway(env());
  const t = ticket();
  expect((await ride(g, t, { ...balance, method: 'debug_traceCall' })).status).toBe(400);
  expect((await ride(g, t, Array(6).fill(balance))).status).toBe(400);
  expect((await ride(g, t, { ...balance, method: 'farebox_drip' })).status).toBe(503);
  broken = true;
  expect((await ride(g, t)).status).toBe(502);
  expect((await ride(g, t)).status).toBe(409);
});

test('five calls about one wallet cost one ticket', async () => {
  const res = await ride(createGateway(env()), ticket(), Array.from({ length: 5 }, (_, id) => ({ ...balance, id })));
  expect(((await res.json()) as { id: number }[]).map((a) => a.id)).toEqual([0, 1, 2, 3, 4]);
  expect(await db.query('select count(*)::int as n from spent')).toMatchObject({ rows: [{ n: 1 }] });
});

test('the log holds everything the node saw, and the public sees minute, chain and method', async () => {
  const g = createGateway(env());
  const t = ticket();
  await ride(g, t);
  await post(g, { 'x-api-key': 'test-key' });
  await g(new Request('http://x/api/head/97', { headers: { 'x-real-ip': '198.51.100.8' } }));
  const { rows } = await db.query('select * from log order by id');
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({ src_ip: '198.51.100.7', auth: 'ticket', method: 'eth_getBalance', ticket_epoch: 0, status: 200, api_key: null });
  expect((rows[0] as { calls: unknown }).calls).toEqual([{ id: 77, method: 'eth_getBalance', params: [WALLET, 'latest'] }]);
  expect(JSON.stringify((rows[0] as { headers: unknown }).headers)).not.toContain('Farebox');
  expect(rows[1]).toMatchObject({ auth: 'key', api_key: 'test-key', ticket_serial: null });
  expect(rows[2]).toMatchObject({ method: 'head', auth: 'none', calls: [] });

  const pub = (await (await g(new Request('http://x/api/log'))).json()) as { rows: Record<string, unknown>[] };
  expect(pub.rows).toHaveLength(3);
  for (const r of pub.rows) expect(Object.keys(r).sort()).toEqual(['chain', 'method', 'minute']);
  expect(JSON.stringify(pub)).not.toMatch(/198\.51|1111|77/);

  const own = (authorization: string) => g(new Request('http://x/api/log/row', { headers: { authorization } }));
  expect(await (await own(t)).json()).toMatchObject({ src_ip: '198.51.100.7', method: 'eth_getBalance' });
  expect((await own(ticket())).status).toBe(404);
});

test('baseline keys work only when the test has set them', async () => {
  expect((await post(createGateway(env()), { 'x-api-key': 'other' })).status).toBe(401);
  expect((await post(createGateway(env({ apiKeys: new Set() })), { 'x-api-key': 'test-key' })).status).toBe(401);
});

test('without a readable epoch nothing rides', async () => {
  const g = createGateway(env({ forward: async () => Promise.reject(new Error('down')) }));
  expect((await ride(g, ticket())).status).toBe(502);
});

test('the timetable is the same for everyone and asked once for three seconds', async () => {
  const g = createGateway(env());
  const get = () => g(new Request('http://x/api/head/97'));
  const [a, b] = await Promise.all([get(), get()]);
  const first = (await a.json()) as { block: { transactions: string[] } };
  expect(first).toEqual(await b.json());
  expect(first.block.transactions).toEqual(['0x1']);
  expect(asked.filter((m) => m === 'eth_gasPrice')).toHaveLength(1);
  now += 3001;
  await get();
  expect(asked.filter((m) => m === 'eth_gasPrice')).toHaveLength(2);
});

test('who asks for the timetable can see the row the log got about it, and only then', async () => {
  const g = createGateway(env());
  const ask = async (query: string) => (await (await g(new Request(`http://x/api/head/97${query}`, { headers: { 'x-real-ip': '198.51.100.8' } }))).json()) as { block: unknown; seen?: Record<string, unknown> };
  const { block, seen } = await ask('?seen=1');
  expect(block).toBeTruthy();
  expect(seen).toMatchObject({ method: 'head', src_ip: '198.51.100.8', is_exit: true, auth: 'none', api_key: null, ticket_serial: null, status: 200 });
  const { rows } = await db.query<Record<string, unknown>>('select * from log');
  expect(rows).toHaveLength(1);
  for (const field of ['ref', 'src_ip', 'is_exit', 'headers', 'method', 'auth', 'status']) expect(seen![field]).toEqual(rows[0]![field]);
  expect(await ask('')).not.toHaveProperty('seen');
});

test('the row that is shown waits for the list of exits; a plain question does not', async () => {
  let list: boolean | null = null;
  const arrives = () => new Promise<void>((r) => setTimeout(() => ((list = false), r()), 20));
  const ask = async (query: string) => {
    list = null;
    const g = createGateway(env({ isExit: () => list, exitsRead: arrives }));
    await g(new Request(`http://x/api/head/97${query}`, { headers: { 'x-real-ip': '198.51.100.8' } }));
    const { rows } = await db.query<{ is_exit: boolean | null }>('select is_exit from log order by id desc limit 1');
    return rows[0]!.is_exit;
  };
  expect(await ask('?seen=1')).toBe(false);
  expect(await ask('')).toBe(null);
});

test('caps count per hour and in total; a book is claimed once', async () => {
  const s = new Store(db);
  const take = async (n: number, at: number) => (await Promise.all(Array.from({ length: n }, () => s.take('x', 3, 5, at)))).filter(Boolean).length;
  expect(await take(6, now)).toBe(3);
  expect(await take(6, now + 3_600_000)).toBe(2);
  expect(await s.used('x', now)).toEqual({ hour: 3, total: 5 });
  expect((await s.claimBook(1n, now)).mine).toBe(true);
  expect((await s.claimBook(1n, now + 1000)).mine).toBe(false);
  await s.finishBook(1n, { tx: '0xaa' });
  expect(await s.claimBook(1n, now + 1000)).toMatchObject({ mine: false, tx: '0xaa', bad: false });
  // Asked again much later, after a lost answer: the transaction is still there, or a paid book could never be opened.
  expect(await s.claimBook(1n, now + 999_000)).toMatchObject({ mine: false, tx: '0xaa' });
  await s.forgetIssue(1n, '0xbb'); // another transaction than the one that is stored
  expect((await s.claimBook(1n, now + 999_000)).tx).toBe('0xaa');
  await s.forgetIssue(1n, '0xaa');
  expect((await s.claimBook(1n, now + 1_000_000)).mine).toBe(true);
  expect((await s.claimBook(1n, now + 1_121_001)).mine).toBe(true); // a claim whose process died
  await s.finishBook(1n, { bad: true });
  expect(await s.claimBook(1n, now + 9_999_000)).toMatchObject({ mine: false, bad: true });
});

test('a log that will not write does not turn an answer into "the node did not answer"', async () => {
  const e = env();
  const broken = Object.create(e.store, { log: { value: () => Promise.reject(new Error('database gone')) } }) as typeof e.store;
  // Methods of the store read a private field: bind them to the real one.
  for (const name of ['burn', 'isSpent'] as const) Object.assign(broken, { [name]: e.store[name].bind(e.store) });
  const res = await ride(createGateway({ ...e, store: broken }), ticket());
  expect(res.status).toBe(200);
});
