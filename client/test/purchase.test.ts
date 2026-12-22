import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { encodeAbiParameters, encodeEventTopics, encodeFunctionResult, decodeFunctionData, bytesToHex, hexToBytes, keccak256, parseTransaction, toHex, type Hex } from 'viem';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { expect, test } from 'vitest';
import { Books } from '../src/books.ts';
import { ABI, buyBook, Chain, draftBook, finishBook, sendSigned, type Purchase } from '../src/chain.ts';
import { blindSign, decodeG1, encodeG1, encodeG2 } from '../src/tickets.ts';

const BOOKS = `0x${'b0'.repeat(20)}` as const;
const TOKEN = `0x${'70'.repeat(20)}` as const;
const SK = 123456789n;

/** A chain and an operator in memory: they check nothing the client should check itself. */
function world(store = new Books(null), fail: (method: string, sent: number) => string | null = () => null, status = '0x1') {
  const sent: Hex[] = [];
  const logs = new Map<Hex, unknown[]>();
  let blinded: Hex = '0x';
  const answer = (method: string, params: unknown[]): unknown => {
    if (method === 'eth_getTransactionCount') return '0x7';
    if (method === 'eth_gasPrice') return '0x5f5e100';
    if (method === 'eth_getBlockByNumber') return { number: '0x64' };
    if (method === 'eth_getTransactionReceipt') return { status, blockNumber: '0x1', logs: logs.get(params[0] as Hex) ?? [] };
    if (method === 'eth_sendRawTransaction') {
      const raw = params[0] as Hex;
      if (sent.includes(raw)) throw new Error('already known');
      sent.push(raw);
      const tx = parseTransaction(raw);
      if (tx.to === BOOKS) {
        blinded = (decodeFunctionData({ abi: ABI, data: tx.data! }).args as [number, Hex])[1];
        logs.set(keccak256(raw), [{ address: BOOKS, topics: encodeEventTopics({ abi: ABI, eventName: 'BookBought', args: { id: 5n, buyer: TOKEN, epoch: 0 } }), data: encodeAbiParameters([{ type: 'bytes' }], [blinded]) }]);
      }
      return keccak256(raw);
    }
    const { functionName } = decodeFunctionData({ abi: ABI, data: (params[0] as { data: Hex }).data });
    const result = { currentEpoch: 0, price: 1000n, newBuyers: 3n, epochKey: bytesToHex(encodeG2(bls12_381.G2.Point.BASE.multiply(SK))) }[functionName as 'price'];
    return encodeFunctionResult({ abi: ABI, functionName, result } as never);
  };
  const door = {
    fetch: async (url: string, init: { body?: string }) => {
      if (url.includes('/api/issue/5')) {
        const raw = hexToBytes(blinded);
        const signatures = bytesToHex(Buffer.concat(Array.from({ length: raw.length / 128 }, (_, i) => encodeG1(blindSign(decodeG1(raw.subarray(i * 128, (i + 1) * 128)), SK)))));
        logs.set('0x1551', [{ address: BOOKS, topics: encodeEventTopics({ abi: ABI, eventName: 'BookIssued', args: { id: 5n } }), data: encodeAbiParameters([{ type: 'bytes' }], [signatures]) }]);
        return { status: 200, body: JSON.stringify({ tx: '0x1551' }), ms: 1 };
      }
      const asked = [JSON.parse(init.body!)].flat() as { id: number; method: string; params: unknown[] }[];
      const out = asked.map((q) => {
        const before = fail(q.method, sent.length);
        if (before) throw new Error(before);
        try {
          return { jsonrpc: '2.0', id: q.id, result: answer(q.method, q.params) };
        } catch (e) {
          return { jsonrpc: '2.0', id: q.id, error: { code: -32000, message: (e as Error).message } };
        }
      });
      if (asked[0]!.method === 'eth_sendRawTransaction' && fail('answer', sent.length)) throw new Error('lane died'); // sent, but the answer is lost
      return { status: 200, body: JSON.stringify(init.body!.startsWith('[') ? out : out[0]), ms: 1 };
    },
  };
  const p: Purchase = { chain: new Chain(door, ['https://a.example', 'https://b.example'], BOOKS), door, gateway: 'https://g.example', chainId: 97, token: TOKEN, store, random: Math.random, now: () => 0, say: () => {}, pollMs: 1 };
  return { p, sent };
}
const wallet = privateKeyToAccount(generatePrivateKey());
const sign = (t: Awaited<ReturnType<typeof draftBook>>[number]) => wallet.signTransaction({ type: 'legacy', chainId: t.chainId, nonce: t.nonce, to: t.to, data: t.data, gas: BigInt(t.gas), gasPrice: BigInt(t.gasPrice) });

test('any wallet can pay: farebox prints two transactions, takes them back signed, and opens 50 tickets', async () => {
  const { p, sent } = world();
  const txs = await draftBook(p, wallet.address.toLowerCase() as Hex);
  expect(txs.map((t) => [t.to, t.nonce, t.chainId, t.gasPrice])).toEqual([[TOKEN, 7, 97, toHex(100_000_000n)], [BOOKS, 8, 97, toHex(100_000_000n)]]);
  expect(sent).toEqual([]);
  const book = await sendSigned(p, await Promise.all(txs.map(sign)));
  expect(sent).toHaveLength(2);
  expect(book).toMatchObject({ id: '5', status: 'good', newBuyersAtIssue: 3 });
  expect(p.store.left()).toBe(50);
});

test('a signed purchase whose secrets are elsewhere is not sent: nobody could ever open those tickets', async () => {
  const other = world();
  const txs = await draftBook(other.p, wallet.address.toLowerCase() as Hex);
  const { p, sent } = world();
  const raws = await Promise.all(txs.map(sign));
  await expect(sendSigned(p, raws)).rejects.toThrow('not on this computer');
  await expect(sendSigned(other.p, [raws[0]!])).rejects.toThrow('does not buy a book');
  expect([...sent, ...other.sent]).toEqual([]);
});

test('the tunnel dies right after the purchase left: running it again continues, and pays once', async () => {
  let dead = true;
  const { p, sent } = world(undefined, (what, n) => (what === 'answer' && dead && n === 2 ? 'lane died' : null));
  const paid: [Hex, Hex[]][] = [];
  p.onPay = (buyer, hashes) => paid.push([buyer, hashes]);
  await expect(buyBook(p, wallet)).rejects.toThrow('lane died');
  const book = p.store.books[0]!;
  expect(book).toMatchObject({ status: 'sealed', buyTx: keccak256(sent[1]!) });
  expect(paid).toEqual([[wallet.address.toLowerCase(), sent.map((r) => keccak256(r))]]); // known as the payer before anything left
  dead = false;
  await finishBook(p, book);
  expect(sent).toHaveLength(2);
  expect(p.store.left()).toBe(50);
});

test('a purchase that fails on chain is closed, so the next one is not held up', async () => {
  const { p } = world(undefined, undefined, '0x0');
  await expect(buyBook(p, wallet)).rejects.toThrow('nothing was paid');
  expect(p.store.books[0]!.status).toBe('closed');
});

test('opening a book twice does not make spent tickets good again', async () => {
  const { p } = world();
  const book = await buyBook(p, wallet);
  const tickets = book.tickets.map((t) => ({ epoch: 0, serial: hexToBytes(t.serial), signature: decodeG1(hexToBytes(t.signature!)) }));
  p.store.spend();
  p.store.open(book, tickets);
  expect(p.store.left()).toBe(49);
});

test('tickets of an epoch that is over or has not begun are left alone', async () => {
  const { p } = world();
  const book = await buyBook(p, wallet);
  let epoch = 2;
  const store = new Books(null, () => 0, () => epoch);
  store.books.push(book);
  expect([store.left(), store.spend()]).toEqual([0, null]);
  epoch = 1;
  expect(store.left()).toBe(50);
  book.epoch = 2;
  expect(store.spend()).toBeNull();
  expect(book.tickets.every((t) => t.state === 'good')).toBe(true);
});

test('contract reads ask both nodes for one block by its number, the lower finalized one, and take a fresh one when its state is gone', async () => {
  const asked: { node: string; block: unknown }[] = [];
  const heads: Record<string, number[]> = { 'https://a.example': [100, 300], 'https://b.example': [98, 299] };
  const chain = new Chain({
    fetch: async (url: string, init: { body?: string }) => {
      const q = ([JSON.parse(init.body!)].flat() as { id: number; method: string; params: unknown[] }[])[0]!;
      const say = (answer: object) => ({ status: 200, ms: 1, body: JSON.stringify(init.body!.startsWith('[') ? [{ jsonrpc: '2.0', id: q.id, ...answer }] : { jsonrpc: '2.0', id: q.id, ...answer }) });
      if (q.method === 'eth_getBlockByNumber') return say({ result: { number: toHex(heads[url]!.shift()!) } });
      asked.push({ node: url.slice(8, 9), block: q.params[1] });
      // What BNB Chain's nodes do: no state under the name, and none for an old block.
      return say(q.params[1] === toHex(299) ? { result: encodeFunctionResult({ abi: ABI, functionName: 'price', result: 7n }) } : { error: { code: -32000, message: 'missing trie node abc' } });
    },
  }, ['https://a.example', 'https://b.example'], BOOKS);
  expect(await chain.read('price')).toBe(7n);
  expect(asked).toEqual([{ node: 'a', block: toHex(98) }, { node: 'a', block: toHex(299) }, { node: 'b', block: toHex(299) }]);
});
