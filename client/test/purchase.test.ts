import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { encodeAbiParameters, encodeEventTopics, encodeFunctionResult, decodeFunctionData, bytesToHex, hexToBytes, keccak256, parseTransaction, toHex, type Hex } from 'viem';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { expect, test } from 'vitest';
import { Books } from '../src/books.ts';
import { ABI, Chain, draftBook, sendSigned, type Purchase } from '../src/chain.ts';
import { blindSign, decodeG1, encodeG1, encodeG2 } from '../src/tickets.ts';

const BOOKS = `0x${'b0'.repeat(20)}` as const;
const TOKEN = `0x${'70'.repeat(20)}` as const;
const SK = 123456789n;

/** A chain and an operator in memory: they check nothing the client should check itself. */
function world(store = new Books(null)) {
  const sent: Hex[] = [];
  const logs = new Map<Hex, unknown[]>();
  let blinded: Hex = '0x';
  const answer = (method: string, params: unknown[]): unknown => {
    if (method === 'eth_getTransactionCount') return '0x7';
    if (method === 'eth_gasPrice') return '0x5f5e100';
    if (method === 'eth_getBlockByNumber') return { number: '0x64' };
    if (method === 'eth_getTransactionReceipt') return { status: '0x1', blockNumber: '0x1', logs: logs.get(params[0] as Hex) ?? [] };
    if (method === 'eth_sendRawTransaction') {
      const raw = params[0] as Hex;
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
      const out = asked.map((q) => ({ jsonrpc: '2.0', id: q.id, result: answer(q.method, q.params) }));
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
