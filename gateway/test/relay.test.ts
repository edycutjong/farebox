import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { keccak256, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { beforeEach, expect, test } from 'vitest';
import { ORDER_DOMAIN, ORDER_TYPES } from '@farebox/client/order';
import { encodeG1, sealTicket, TICKETS_PER_BOOK } from '@farebox/client/tickets';
import { BOOK_CAPS, capMessage, DRIP_WEI, HALF_UNTIL, Relay, RELAY_FLOOR, RESERVE_CAPS } from '../src/relay.ts';
import { Store } from '../src/store.ts';

const contract = `0x${'ab'.repeat(20)}` as const;
const token = `0x${'cd'.repeat(20)}` as const;
const db = new PGlite();
await db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const store = new Store(db);
const blinded = `0x${Array.from({ length: TICKETS_PER_BOOK }, () => Buffer.from(encodeG1(sealTicket({ chainId: 97, contract, epoch: 0 }).blinded)).toString('hex')).join('')}` as Hex;

let sent: { to: Hex; value: bigint | undefined }[] = [];
let deployed = true;
let wallet = { nonce: 0, balance: 0n };
const now = Date.UTC(2026, 11, 24, 10, 30);
const chain = {
  getCode: async () => (deployed ? '0x60' : undefined),
  readContract: async ({ functionName }: { functionName: string }) => (functionName === 'price' ? 1n : 10n),
  call: async () => ({}),
  getTransactionCount: async () => wallet.nonce,
  getBalance: async () => wallet.balance,
  waitForTransactionReceipt: async ({ hash }: { hash: Hex }) => ({
    status: 'success',
    transactionHash: hash,
    logs: [{ address: contract, topics: ['0x0', '0x0'], data: '0x' }],
  }),
};
const relay = new Relay({
  chain: chain as never,
  account: privateKeyToAccount(`0x${'42'.repeat(32)}`),
  send: async (to, _data, value) => {
    sent.push({ to, value });
    return `0x${'11'.repeat(32)}`;
  },
  contract,
  token,
  store,
  now: () => now,
});

async function order(over: Record<string, unknown> = {}, signer = privateKeyToAccount(generatePrivateKey())) {
  const message = { buyer: signer.address, epoch: 0, pointsHash: keccak256(blinded), nonce: 7n, deadline: BigInt(Math.floor(now / 1000) + 300) };
  const signature = await signer.signTypedData({ domain: ORDER_DOMAIN(contract), types: ORDER_TYPES, primaryType: 'BookOrder', message });
  return JSON.stringify({ buyer: signer.address, epoch: 0, nonce: '7', deadline: String(message.deadline), signature, blinded, ...over });
}

beforeEach(() => {
  sent = [];
  deployed = true;
  wallet = { nonce: 0, balance: 0n };
});

test('an order that is wrong costs nothing: no transaction and no count', async () => {
  const other = privateKeyToAccount(generatePrivateKey()).address;
  const cases = [
    '{',
    await order({ buyer: other }),
    await order({ epoch: 1 }),
    await order({ blinded: blinded.slice(0, -256) }),
    await order({ blinded: `0x${'00'.repeat(TICKETS_PER_BOOK * 128)}` }),
    await order({ deadline: '1' }),
    await order({ signature: '0x12' }),
  ];
  for (const c of cases) expect((await relay.order(c)).status).toBe(400);
  expect(sent).toHaveLength(0);
  expect((await store.used('book', now)).total).toBe(0);
});

test('nothing is paid where the contract is not', async () => {
  const fresh = new Relay({ chain: chain as never, account: privateKeyToAccount(`0x${'42'.repeat(32)}`), send: async () => '0x', contract, token, store, now: () => now });
  deployed = false;
  expect((await fresh.order(await order())).status).toBe(503);
});

test('the hour has a cap, and the message says when the next book comes', async () => {
  for (let i = 0; i < BOOK_CAPS.perHour; i++) await store.take('book', BOOK_CAPS.perHour, 500, now);
  const r = await relay.order(await order());
  expect(r).toEqual({ status: 429, error: '20 test books were handed out this hour. Next one in 30 minutes.' });
  expect(sent).toHaveLength(0);
});

test('half of the total is kept back until the submissions close', () => {
  const used = { hour: 0, total: 500 };
  expect(capMessage('test books', 20, 1000, used, HALF_UNTIL - 1)).toMatch(/handed out/);
  expect(capMessage('test books', 20, 1000, used, HALF_UNTIL)).toBeNull();
});

test('gas goes to a new wallet once, and nowhere else', async () => {
  const to = privateKeyToAccount(generatePrivateKey()).address;
  expect(await relay.dripRefusal('nobody')).toMatchObject({ status: 400 });
  expect(await relay.dripRefusal(to)).toBeNull();
  wallet.balance = 1n;
  expect(await relay.dripRefusal(to)).toMatchObject({ status: 400 });
  wallet = { nonce: 1, balance: 0n };
  expect(await relay.dripRefusal(to)).toMatchObject({ status: 400 });
  await relay.drip(to);
  expect(sent).toEqual([{ to, value: DRIP_WEI }]);
});

test('an empty relay says so instead of taking orders it cannot pay for', async () => {
  const at = (balance: bigint) => {
    wallet = { nonce: 0, balance };
    return new Relay({ chain: chain as never, account: privateKeyToAccount(`0x${'42'.repeat(32)}`), send: async () => '0x', contract, token, store, now: () => now }).funded();
  };
  expect(await at(RELAY_FLOOR - 1n)).toBe(false);
  expect(await at(RELAY_FLOOR)).toBe(true);
});

// The stub's receipt holds no BookBought, so an order that was paid for ends in this error: what was sent is what counts.
const paid = (r: Relay, text: string) => r.order(text).then((x) => x.status, () => 'paid' as const);
const withPass = (pass?: string) =>
  new Relay({ chain: chain as never, account: privateKeyToAccount(`0x${'42'.repeat(32)}`), send: async (to, _d, value) => (sent.push({ to, value }), `0x${'11'.repeat(32)}`), contract, token, store, now: () => now, pass });

test('two copies of one signed order arriving together are paid for once', async () => {
  await db.exec('delete from counters');
  const text = await order();
  const results = await Promise.all([paid(withPass(), text), paid(withPass(), text)]);
  expect(results.sort()).toEqual([425, 'paid'].sort());
  expect(sent.filter((s) => s.to === contract)).toHaveLength(1);
  expect((await store.used('book', now)).total).toBe(1);
});

test('when the hour is used up, only the pass opens the held-back books, and only so many', async () => {
  await db.exec('delete from counters');
  for (let i = 0; i < BOOK_CAPS.perHour; i++) await store.take('book', BOOK_CAPS.perHour, 500, now);
  const relay = withPass('open-sesame');
  expect(await paid(relay, await order())).toBe(429);
  expect(await paid(relay, await order({ pass: 'guess' }))).toBe(429);
  expect(await paid(withPass(), await order({ pass: 'open-sesame' }))).toBe(429);
  for (let i = 0; i < RESERVE_CAPS.perHour; i++) expect(await paid(relay, await order({ pass: 'open-sesame' }))).toBe('paid');
  expect(await paid(relay, await order({ pass: 'open-sesame' }))).toBe(429);
  expect((await store.used('book:reserve', now)).total).toBe(RESERVE_CAPS.perHour);
});
