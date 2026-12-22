import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { keccak256, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { beforeEach, expect, test } from 'vitest';
import { blindSign, decodeG1, encodeG1, sealTicket, TICKETS_PER_BOOK } from '@farebox/client/tickets';
import { Issuer, signBook } from '../src/issuer.ts';
import { Store } from '../src/store.ts';

const contract = `0x${'ab'.repeat(20)}` as const;
const SK = 987654321n;
const db = new PGlite();
await db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const blinded = `0x${Array.from({ length: TICKETS_PER_BOOK }, () => Buffer.from(encodeG1(sealTicket({ chainId: 97, contract, epoch: 0 }).blinded)).toString('hex')).join('')}` as Hex;

/** A chain in memory: one book, and what became of the operator's transactions. */
let world: { status: number; now: number; boughtAt: number; fate: Record<string, 'success' | 'reverted' | 'dropped'>; issuedBy: Hex | null; sent: Hex[]; failSend: boolean };
let id = 0n;
const make = () => {
  const missing = (name: string) => Object.assign(new Error(name), { name });
  const chain = {
    getBlock: async () => ({ number: 1000n, timestamp: BigInt(world.now / 1000) }),
    readContract: async () => ({ epoch: 0, boughtAt: BigInt(world.boughtAt), status: world.status, pointsHash: keccak256(blinded) }),
    getTransactionReceipt: async ({ hash }: { hash: Hex }) => (world.fate[hash] && world.fate[hash] !== 'dropped' ? { status: world.fate[hash] } : Promise.reject(missing('TransactionReceiptNotFoundError'))),
    getTransaction: async ({ hash }: { hash: Hex }) => (world.fate[hash] === 'dropped' ? Promise.reject(missing('TransactionNotFoundError')) : { hash }),
    getTransactionCount: async () => 0,
    getLogs: async ({ event }: { event: { name: string } }) => (event.name === 'BookBought' ? [{ args: { blinded } }] : world.issuedBy ? [{ transactionHash: world.issuedBy }] : []),
  };
  const wallet = {
    chain: undefined,
    sendTransaction: async () => {
      if (world.failSend) throw new Error('the node is down');
      const tx = `0x${String(world.sent.length + 1).repeat(64)}` as Hex;
      world.sent.push(tx);
      return tx;
    },
  };
  return new Issuer({ chain: chain as never, wallet: wallet as never, account: privateKeyToAccount(`0x${'42'.repeat(32)}`), contract, keys: new Map([[0, SK]]), store: new Store(db), now: () => world.now });
};
beforeEach(() => {
  id++;
  world = { status: 1, now: 1_800_000_000_000, boughtAt: 1_800_000_000 - 60, fate: {}, issuedBy: null, sent: [], failSend: false };
});

test('a book is signed once, and asking again names the same transaction', async () => {
  const issuer = make();
  const [a, b] = await Promise.all([issuer.issue(id), issuer.issue(id)]);
  expect([a, b].filter((r) => r.status !== 425).every((r) => r.tx === world.sent[0])).toBe(true);
  expect(await issuer.issue(id)).toEqual({ status: 200, tx: world.sent[0] });
  expect(world.sent).toHaveLength(1);
});

test('a dropped transaction is sent again, but not before three minutes', async () => {
  const issuer = make();
  const { tx } = await issuer.issue(id);
  world.fate[tx!] = 'dropped';
  expect(await issuer.issue(id)).toEqual({ status: 200, tx });
  world.now += 181_000;
  expect((await issuer.issue(id)).status).toBe(425);
  expect(await issuer.issue(id)).toEqual({ status: 200, tx: world.sent[1] });
});

test('ours was undone because an earlier one had issued the book: the buyer gets that one', async () => {
  const issuer = make();
  const { tx } = await issuer.issue(id);
  Object.assign(world, { status: 2, issuedBy: `0x${'e'.repeat(64)}`, fate: { [tx!]: 'reverted' } });
  expect((await issuer.issue(id)).status).toBe(425);
  expect(await issuer.issue(id)).toEqual({ status: 200, tx: world.issuedBy });
  expect(world.sent).toHaveLength(1);
});

test('a refusal says why, every time, and a failed send can be tried again at once', async () => {
  const issuer = make();
  world.status = 3;
  expect([await issuer.issue(id), await issuer.issue(id)]).toEqual([{ status: 409, error: 'refunded' }, { status: 409, error: 'refunded' }]);
  Object.assign(world, { status: 1, boughtAt: world.now / 1000 - 51 * 60 });
  expect((await issuer.issue(id)).status).toBe(410);
  Object.assign(world, { boughtAt: world.now / 1000 - 60, failSend: true });
  await expect(issuer.issue(id)).rejects.toThrow('down');
  world.failSend = false;
  expect((await issuer.issue(id)).status).toBe(200);
});

test('the signatures are those of the key, in order, and a book with a bad point gets none', () => {
  const raw = Buffer.from(blinded.slice(2), 'hex');
  const out = Buffer.from(signBook(blinded, SK).slice(2), 'hex');
  for (const i of [0, 49]) expect(out.subarray(i * 128, (i + 1) * 128)).toEqual(Buffer.from(encodeG1(blindSign(decodeG1(raw.subarray(i * 128, (i + 1) * 128)), SK))));
  expect(() => signBook(`0x${'00'.repeat(128)}${blinded.slice(258)}`, SK)).toThrow();
});
