import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keccak256, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { describe, expect, test } from 'vitest';
import { Books } from '../src/books.ts';
import { CODES } from '../src/rules.ts';
import { BypassCheck } from '../src/bypass.ts';
import { createEndpoint } from '../src/endpoint.ts';
import type { Call } from '../src/names.ts';
import { COMMON_TOKENS } from '../src/tokens.ts';
import { balance, balanceOf, known, POOL, RARE, rig, USDT, W } from './fakes.ts';

const [A, B, C, D] = W as [Hex, Hex, Hex, Hex];
const MIN = 60_000;
const code = (a: { error?: { code: number } } | undefined) => a?.error?.code;
const signer = privateKeyToAccount(`0x${'42'.repeat(32)}`);
const S = signer.address.toLowerCase() as Hex;
const transfer = (nonce = 0) => signer.signTransaction({ to: POOL, value: 1n, gas: 21000n, gasPrice: 1n, nonce, chainId: 97, type: 'legacy' });

describe('one wallet, no clock', () => {
  test('a read leaves at once with one ticket, a poll within ten seconds costs nothing', async () => {
    const r = rig({ declared: [A], tickets: 5 });
    const [first] = await r.ask(balance(A));
    const [again] = await r.ask(balance(A));
    expect(again!.result).toBe(first!.result);
    expect(r.rides()).toHaveLength(1);
    expect(r.books.left()).toBe(4);
    r.time.now += 10_001;
    await r.ask(balance(A));
    expect(r.rides()).toHaveLength(2);
  });
  test('five calls travel on one ticket, block number and gas price on none', async () => {
    const r = rig({ declared: [A], tickets: 5 });
    const nonce: Call = { method: 'eth_getTransactionCount', params: [A, 'latest'] };
    const out = await r.ask(balance(A), nonce, balanceOf(USDT, A), balanceOf(RARE, A), { method: 'eth_blockNumber', params: [] }, { method: 'eth_gasPrice', params: [] });
    expect(out.every((a) => a.error === undefined)).toBe(true);
    expect(out.map((a) => a.id)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(r.rides()).toHaveLength(1);
    expect(r.books.left()).toBe(4);
  });
  test('the latest block keeps its transaction hashes; without them there is no answer, never an empty list', async () => {
    const latest: Call = { method: 'eth_getBlockByNumber', params: ['latest', false] };
    const [block] = await rig({ declared: [A] }).ask(latest);
    expect(block!.result).toMatchObject({ number: '0x100000', transactions: ['0xaa', '0xbb'] });
    const [refused] = await rig({ declared: [A], block: { transactions: undefined } }).ask(latest);
    expect(refused!.result).toBeUndefined();
    expect(code(refused)).toBe(CODES.noAnswerYet);
  });
  test('the nonce is never cached; a send clears the cache of its wallet', async () => {
    const r = rig({ declared: [S] });
    const nonce: Call = { method: 'eth_getTransactionCount', params: [S, 'latest'] };
    await r.ask(nonce);
    await r.ask(nonce);
    await r.ask(balance(S));
    await r.ask({ method: 'eth_sendRawTransaction', params: [await transfer()] });
    await r.ask(balance(S));
    expect(r.rides().map((s) => s.calls[0]!.method)).toEqual(['eth_getTransactionCount', 'eth_getTransactionCount', 'eth_getBalance', 'eth_sendRawTransaction', 'eth_getBalance']);
  });
  test('no tickets: an error, and nothing leaves', async () => {
    const r = rig({ declared: [A], tickets: 0 });
    const [a] = await r.ask(balance(A));
    expect(code(a)).toBe(-32051);
    expect(a!.error!.message).toContain('farebox buy');
    expect(r.sent).toHaveLength(0);
  });
});

describe('lanes', () => {
  test('two wallets, two exits; an exit in use by one is not taken for the other', async () => {
    const r = rig({ exits: ['198.51.100.1', '198.51.100.1', '198.51.100.2'] });
    await r.ask(balance(A));
    await r.ask(balance(B));
    expect(r.rides().map((s) => s.exit)).toEqual(['198.51.100.1', '198.51.100.2']);
    expect(r.events.map((e) => e.event)).toContain('exit in use');
  });
  test('a dead exit: a fresh ticket on a new lane of the same wallet, two tickets gone', async () => {
    let failed = false;
    const r = rig({ declared: [A], tickets: 5, failing: () => !failed && (failed = true) });
    const [a] = await r.ask(balance(A));
    expect(a!.error).toBeUndefined();
    const [x, y] = r.rides();
    expect(x!.ticket).not.toBe(y!.ticket);
    expect(x!.exit).not.toBe(y!.exit);
    expect(r.books.left()).toBe(3);
  });
  test('no mixnet: an error, never another way out', async () => {
    const check = new BypassCheck('app');
    const r = rig({ declared: [A], tickets: 9, failing: () => true });
    const [a] = await r.ask(balance(A));
    expect(code(a)).toBe(-32050);
    expect(r.books.left()).toBe(6);
    expect(check.connections).toEqual([]);
    check.stop();
  });
  test('a seventh tunnel is refused with the reason', async () => {
    const r = rig();
    await r.ask({ method: 'eth_getCode', params: [POOL, 'latest'] });
    for (const w of W.slice(0, 5)) expect((await r.ask(balance(w)))[0]!.error).toBeUndefined();
    const [a] = await r.ask(balance(W[5]!));
    expect(a!.error!.message).toContain('--max-tunnels');
    expect(r.lanes.size).toBe(6);
  });
  test('idle lanes are probed at an echo service, a silent one is dropped; lanes retire between 20 and 40 minutes', async () => {
    const r = rig();
    await r.ask(balance(A));
    r.silent.add(r.rides()[0]!.exit);
    await r.pass(2 * MIN);
    expect(r.events.map((e) => e.event)).toEqual(['start', 'ready', 'suspect', 'dead']);
    await r.ask(balance(A));
    const born = r.time.now;
    await r.pass(41 * MIN, 5000);
    const end = r.events.at(-1)!;
    expect(end.event).toBe('retired');
    expect(end.at - born).toBeGreaterThan(19 * MIN);
    expect(r.sent).toHaveLength(2); // no probe ever went to the gateway
  });
  test("a stranger's lane closes after two idle minutes", async () => {
    const r = rig({ declared: [A, B], known: known(A, B) });
    await r.ask(balance(POOL));
    await r.pass(3 * MIN);
    expect(r.events.some((e) => e.lane === POOL && e.event === 'closed')).toBe(true);
  });
});

describe('two or more wallets: own clocks', () => {
  const appOpens: Call[] = [A, B, C, D].flatMap((w) => [
    balance(w), balanceOf(USDT, w), { method: 'eth_getTransactionCount', params: [w, 'latest'] },
    { method: 'eth_getLogs', params: [{ address: USDT, topics: [null, `0x${w.slice(2).padStart(64, '0')}`], fromBlock: '0xfffff' }] },
  ]); // prettier-ignore

  test('no read leaves because an app asked, whatever it asks; the answer comes from the last refresh', async () => {
    const r = rig({ declared: [A, B, C, D], known: known(A, B, C, D) });
    await r.pass(5000);
    for (const a of await r.ask(...appOpens)) expect(code(a)).toBe(-32052);
    expect(r.rides()).toHaveLength(0);
    await r.pass(6 * 60 * MIN, 10_000);
    const before = r.rides().length;
    expect(before).toBeGreaterThan(20);
    for (const a of await r.ask(...appOpens)) expect(a.error).toBeUndefined();
    expect(r.rides()).toHaveLength(before);
  });

  test('ten openings leave no trace in the times: the same run without an app sends at the same moments', async () => {
    const times = async (open: boolean) => {
      const r = rig({ declared: [A, B, C, D], known: known(A, B, C, D), seed: 'openings' });
      for (let i = 0; i < 10; i++) {
        if (open) await r.ask(...appOpens);
        await r.pass(37 * MIN, 10_000);
      }
      return r.sent.map((s) => `${s.at} ${s.exit} ${s.calls.length > 0}`);
    };
    expect(await times(true)).toEqual(await times(false));
  });

  test('every refresh opens with the same questions for every wallet, at most two more, one ticket', async () => {
    const r = rig({ declared: [A, B], known: known(A, B), tickets: 400 });
    await r.ask(balanceOf(RARE, A), { method: 'eth_getLogs', params: [{ address: USDT, topics: [`0x${A.slice(2).padStart(64, '0')}`] }] }, { method: 'eth_getStorageAt', params: [A, '0x1', 'latest'] });
    await r.pass(12 * 60 * MIN, 10_000);
    const shape = (w: Hex) => (s: { calls: Call[] }) => JSON.stringify(s.calls.slice(0, 3).map((c) => [c.method, c.params])).replaceAll(w.slice(2), 'W');
    const about = (w: Hex) => r.rides().filter((s) => JSON.stringify(s.calls).includes(w.slice(2)));
    expect(new Set([...about(A).map(shape(A)), ...about(B).map(shape(B))]).size).toBe(1);
    expect(Math.max(...r.rides().map((s) => s.calls.length))).toBe(5);
    expect(about(B).every((s) => s.calls.length === 3)).toBe(true);
    expect(400 - r.books.left()).toBe(r.rides().length);
    expect(new Set(about(A).slice(0, 6).flatMap((s) => s.calls.slice(3).map((c) => c.method))).size).toBe(3); // the three extras take turns
  });

  test('new wallets: nothing before start, then the first on the clock and the others within seven days', async () => {
    const r = rig({ declared: [A, B, C, D] });
    await r.pass(3 * 60 * MIN, 30_000);
    expect(r.rides()).toHaveLength(0);
    const start = r.time.now;
    r.farebox.startClocks();
    await r.pass(8 * 24 * 60 * MIN, 5 * MIN);
    const first = [A, B, C, D].map((w) => r.rides().find((s) => JSON.stringify(s.calls).includes(w.slice(2)))!.at - start);
    expect(first[0]).toBeLessThan(6 * 60 * MIN);
    for (const t of first.slice(1)) expect(t).toBeLessThan(7 * 24 * 60 * MIN + 10 * MIN);
    expect(Math.max(...first) - Math.min(...first)).toBeGreaterThan(12 * 60 * MIN);
  });

  test('after a restart each wallet waits for a new draw', async () => {
    const r = rig({ declared: [A, B, C, D], known: known(A, B, C, D) });
    await r.pass(1000);
    expect(r.rides()).toHaveLength(0);
    expect(r.lanes.list().map((l) => l.lane)).toEqual(['lane-0']);
  });

  test('live: one wallet at a time leaves at once, a second within the hour is refused', async () => {
    const r = rig({ declared: [A, B], known: known(A, B) });
    r.farebox.live(A);
    expect((await r.ask(balance(A)))[0]!.error).toBeUndefined();
    expect(code((await r.ask(balance(B)))[0])).toBe(-32052);
    expect(() => r.farebox.live(B)).toThrow('within the hour');
    r.time.now += 61 * MIN;
    r.farebox.live(B);
    expect(code((await r.ask(balance(A)))[0])).toBe(-32052);
  });

  test('a transaction never waits: estimate, send and receipt go at once on its lane; then that wallet alone is refreshed', async () => {
    const r = rig({ declared: [S, B], known: known(S, B) });
    const raw = await transfer(3);
    expect((await r.ask({ method: 'eth_estimateGas', params: [{ from: S, to: POOL, value: '0x1' }] }))[0]!.error).toBeUndefined();
    expect((await r.ask({ method: 'eth_sendRawTransaction', params: [raw] }))[0]!.error).toBeUndefined();
    expect((await r.ask({ method: 'eth_getTransactionReceipt', params: [keccak256(raw)] }))[0]!.error).toBeUndefined();
    expect(new Set(r.rides().map((s) => s.exit)).size).toBe(1);
    await r.pass(1000);
    expect(r.rides()).toHaveLength(4);
    expect(JSON.stringify(r.rides()[3]!.calls)).toContain(S.slice(2));
    expect((await r.ask({ method: 'eth_getTransactionCount', params: [S, 'pending'] }))[0]!.result).toBe('0x3');
    await r.ask({ method: 'eth_sendRawTransaction', params: [await transfer(4)] });
    expect((await r.ask({ method: 'eth_getTransactionCount', params: [S, 'pending'] }))[0]!.result).toBe('0x4');
  });

  test('the same transaction sent twice counts once in the nonce', async () => {
    const r = rig({ declared: [S, B], known: known(S, B) });
    await r.pass(3 * 3_600_000, 10_000);
    const raw = await transfer(3);
    const nonce = async () => (await r.ask({ method: 'eth_getTransactionCount', params: [S, 'latest'] }))[0]!.result;
    const before = Number(await nonce());
    await r.ask({ method: 'eth_sendRawTransaction', params: [raw] });
    await r.ask({ method: 'eth_sendRawTransaction', params: [raw] });
    expect(Number(await nonce())).toBe(before + 1);
  });

  test('which wallet asks about a rare token is on disk before the answer', async () => {
    const saved: string[] = [];
    const r = rig({ declared: [A, B], known: known(A, B), options: { save: () => saved.push(JSON.stringify(r.rules.state.marks)) } });
    const rare = `0x${'9e'.repeat(20)}`;
    await r.ask({ method: 'eth_call', params: [{ to: rare, data: `0x70a08231${A.slice(2).padStart(64, '0')}` }, 'latest'] });
    expect(saved.at(-1)).toContain(rare);
  });

  test('until the public record of the gateway is confirmed, nothing leaves for it', async () => {
    const r = rig({ declared: [A], options: { recordChecked: () => Promise.reject(new Error('the record names another gateway')) } });
    const out = await r.ask({ method: 'eth_getBalance', params: [A, 'latest'] }, { method: 'eth_blockNumber', params: [] });
    expect(out.map((a) => a.error?.message)).toEqual(['the record names another gateway', 'the record names another gateway']);
    expect(r.sent).toEqual([]);
  });

  test('the timetable runs on its own clock; before its first answer apps get an error, not a request', async () => {
    const r = rig({ declared: [A, B], known: known(A, B) });
    const block: Call = { method: 'eth_blockNumber', params: [] };
    expect(code((await r.ask(block))[0])).toBe(-32052);
    expect(r.sent).toHaveLength(0);
    await r.pass(1000);
    expect((await r.ask(block))[0]!.result).toBe('0x100000');
    await r.ask(...Array<Call>(50).fill(block));
    expect(r.sent).toHaveLength(1);
    await r.pass(20 * MIN);
    expect(r.sent.filter((s) => s.calls.length === 0).length).toBeGreaterThan(40);
  });

  test('ten blocks in which nobody paid do not make an app offer less than the node accepts', async () => {
    const reward = ['0x0', '0x7', '0x0'].map((r) => Array<string>(10).fill(r));
    const r = rig({ declared: [A], feeHistory: { oldestBlock: '0x10', baseFeePerGas: ['0x0', '0x0', '0x0', '0x0'], gasUsedRatio: [0, 0.5, 0], reward } });
    const [fees, tip] = await r.ask({ method: 'eth_feeHistory', params: ['0x3', 'latest', [20]] }, { method: 'eth_maxPriorityFeePerGas', params: [] });
    expect((fees!.result as { reward: string[][] }).reward).toEqual([['0x5'], ['0x7'], ['0x5']]);
    expect(tip!.result).toBe('0x5');
  });

  test('status warns before the tickets run out', async () => {
    const r = rig({ declared: [A, B], known: known(A, B), tickets: 60 });
    const s = r.farebox.status();
    expect(s.tickets).toMatchObject({ left: 60, daysLeft: 0.6 });
    expect(s.warnings.join()).toContain('less than a day');
  });
});

test('a ticket is on disk as spent before the request leaves, in a file only you can read', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'farebox-')), 'books.json');
  const store = new Books(path);
  store.books.push(...structuredClone(rig({ tickets: 2 }).books.books));
  store.save();
  expect(store.spend()).toMatch(/^Farebox /);
  expect((JSON.parse(readFileSync(path, 'utf8')) as { books: { tickets: { state: string }[] }[] }).books[0]!.tickets.map((t) => t.state)).toEqual(['spent', 'good']);
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(new Books(path).left()).toBe(1);
});

test('buying while the client runs: no book is lost and no ticket is spent twice', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'farebox-')), 'books.json');
  const five = structuredClone(rig({ tickets: 5 }).books.books[0]!);
  const [first, second] = [{ ...five, tickets: five.tickets.slice(0, 3) }, { ...five, tickets: five.tickets.slice(3) }];
  const setup = new Books(path);
  setup.books.push(first);
  setup.save();
  const [run, buy] = [new Books(path), new Books(path)]; // two processes, each with its own copy in memory
  const spent = [run.spend(), run.spend()];
  buy.books.push(second);
  buy.save(); // its copy still says that all three are good
  spent.push(buy.spend(), run.spend(), buy.spend());
  expect(new Set(spent).size).toBe(5);
  expect(spent).not.toContain(null);
  expect([run.spend(), run.left(), buy.left(), new Books(path).books.length]).toEqual([null, 0, 0, 2]);
});

test('the endpoint serves this machine and refuses other hosts and web pages', async () => {
  const r = rig({ declared: [A] });
  const server = createEndpoint({ answer: (c) => r.farebox.answer(c), origins: new Set(['chrome-extension://ok']) }).listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  const { port } = server.address() as AddressInfo;
  const post = (headers: Record<string, string>, body = JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'eth_chainId' })) =>
    new Promise<{ status: number; body: string }>((resolve) => {
      const q = request({ port, host: '127.0.0.1', method: 'POST', headers }, (res) => {
        let text = '';
        res.on('data', (d) => (text += String(d))).on('end', () => resolve({ status: res.statusCode!, body: text }));
      });
      q.end(body);
    });
  expect(JSON.parse((await post({})).body)).toEqual({ jsonrpc: '2.0', id: 5, result: '0x61' });
  expect((await post({ host: 'evil.example' })).status).toBe(403);
  expect((await post({ origin: 'https://evil.example' })).status).toBe(403);
  expect((await post({ origin: 'chrome-extension://ok' })).status).toBe(200);
  expect(JSON.parse((await post({}, '{')).body)).toMatchObject({ error: { code: -32700 } });
  server.close();
});

test('the common list is short and the same for everyone', () => expect(COMMON_TOKENS[97]).toHaveLength(4));

test('a wallet that paid for a book is left off the clock, also when it pays while the client runs', async () => {
  const r = rig({ declared: [A, B, C], tickets: 50, known: { [A]: 0, [B]: 0, [C]: 0 }, options: { clockMeanMs: MIN } });
  r.rules.state.payers.push(A);
  const run = async (minutes: number) => {
    for (let i = 0; i < minutes * 4; i++) {
      r.time.now += 15_000;
      await r.farebox.tick();
    }
  };
  const about = (w: Hex) => r.sent.filter((s) => JSON.stringify(s.calls).toLowerCase().includes(w.slice(2))).length;
  await run(20);
  expect(about(A)).toBe(0);
  expect(about(B)).toBeGreaterThan(3);
  r.farebox.allowLinked(60 * MIN); // for questions of an app, not for the clock
  r.rules.state.payers.push(C);
  const before = about(C);
  await run(20);
  expect(about(C)).toBe(before);
  expect(r.farebox.status().warnings.filter((w) => w.includes('paid for a book'))).toHaveLength(2);
});

test('no wallet rides through an exit that a purchase used', async () => {
  const r = rig({ declared: [A], tickets: 5, exits: ['198.51.100.1', '198.51.100.2'] });
  r.taken.push('198.51.100.1');
  await r.ask(balance(A));
  expect(r.rides().map((s) => s.exit)).toEqual(['198.51.100.2']);
});
