/** Reads and purchases on BSC through one lane. Everything read is asked at two public nodes and has to agree. */
import { bls12_381 } from '@noble/curves/bls12-381.js';
import {
  bytesToHex, decodeAbiParameters, decodeEventLog, decodeFunctionData, decodeFunctionResult, encodeFunctionData, hexToBytes, keccak256, parseAbi, parseTransaction, toHex,
  type Hex, type LocalAccount,
} from 'viem'; // prettier-ignore
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { crowdToWaitFor, waitAfterIssue, type Random } from './clock.ts';
import type { Crowd } from './advice.ts';
import type { Books, StoredBook } from './books.ts';
import type { LaneInit } from './lane.ts';
import { ORDER_DOMAIN, ORDER_TYPES } from './order.ts';
import { blindTicket, decodeG1, encodeG1, openTicket, sealTicket, TICKETS_PER_BOOK, type Domain, type G2Point, type Ticket } from './tickets.ts';
import { rpcRequest } from './wire.ts';

/** Anything that can carry a request: a lane, or in tests and on a local fork a stand-in. */
export interface Door {
  fetch(url: string, init: LaneInit): Promise<{ status: number; body: string; ms: number }>;
}
export const ABI = parseAbi([
  'function price() view returns (uint256)',
  'function genesis() view returns (uint64)',
  'function currentEpoch() view returns (uint32)',
  'function epochKey(uint32 epoch) view returns (bytes)',
  'function booksIssued(uint32 epoch) view returns (uint256)',
  'function newBuyers(uint32 epoch) view returns (uint256)',
  'function firstIssue(address buyer) view returns (uint32 epoch, uint64 number)',
  'function buy(uint32 epoch, bytes blinded) returns (uint256 id)',
  'function refund(uint256 id)',
  'struct Book { address payer; uint32 epoch; uint64 boughtAt; address buyer; uint8 status; uint64 newBuyersAtIssue; bytes32 pointsHash; }',
  'function lastBookId() view returns (uint256)',
  'function getBook(uint256 id) view returns (Book)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function tokenURI(uint256 agentId) view returns (string)',
  'event BookBought(uint256 indexed id, address indexed buyer, uint32 indexed epoch, bytes blinded)',
  'event BookIssued(uint256 indexed id, bytes signatures)',
]);
interface Receipt {
  status: Hex;
  blockNumber: Hex;
  logs: { address: Hex; topics: [Hex, ...Hex[]]; data: Hex }[];
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In a block, and undone by the contract. */
export class Reverted extends Error {}

/** The contract's key bytes as a point that is checked to be one. */
export function decodeEpochKey(bytes: Hex, epoch: number): G2Point {
  const raw = hexToBytes(bytes);
  if (raw.length !== 256) throw new Error(`epoch ${epoch} has no key yet`);
  const [x0, x1, y0, y1] = decodeAbiParameters([{ type: 'bytes32[8]' }], bytesToHex(raw))[0].reduce<bigint[]>(
    (out, w, i, all) => (i % 2 ? [...out, (BigInt(all[i - 1]!) << 256n) | BigInt(w)] : out),
    [],
  ) as [bigint, bigint, bigint, bigint];
  const p = bls12_381.G2.Point.fromAffine({ x: { c0: x0, c1: x1 }, y: { c0: y0, c1: y1 } });
  p.assertValidity();
  if (p.is0()) throw new Error('the epoch key is infinity');
  return p;
}

export class Chain {
  readonly #door: Door;
  readonly #nodes: readonly string[];
  readonly books: Hex;
  constructor(door: Door, nodes: readonly string[], books: Hex) {
    this.#door = door;
    this.#nodes = nodes;
    this.books = books;
  }

  async rpc<T>(method: string, params: unknown[], node = this.#nodes[0]!): Promise<T> {
    const { init, read } = rpcRequest([{ method, params }]);
    const res = await this.#door.fetch(node, init);
    if (res.status !== 200) throw new Error(`${new URL(node).host} answered ${res.status}`);
    const [a] = read(res.body);
    if (a!.error) throw new Error(`${new URL(node).host}: ${a!.error.message}`);
    return a!.result as T;
  }

  /**
   * A finalized block that both nodes have, so that two nodes a block apart do not seem to disagree. Asked for by number: the nodes
   * of BNB Chain answer `finalized` with "missing trie node", and keep the state of about the last 100 blocks (23 Dec 2026).
   */
  #block: { at: number; number: Hex } | null = null;
  async atFinalized<T>(work: (block: Hex) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      if (!this.#block || Date.now() - this.#block.at > 15_000) {
        const at = Date.now();
        const heads = await Promise.all(this.#nodes.map(async (node) => BigInt((await this.rpc<{ number: Hex }>('eth_getBlockByNumber', ['finalized', false], node)).number)));
        this.#block = { at, number: toHex(heads.reduce((a, b) => (a < b ? a : b))) };
      }
      try {
        return await work(this.#block.number);
      } catch (e) {
        if (attempt === 2 || !/missing trie node|header not found|unknown block/i.test(e instanceof Error ? e.message : '')) throw e;
        this.#block = null; // too old by now, or not there yet
      }
    }
  }

  /** One contract read at both nodes. A single lying node cannot show you a key of your own. */
  async read<T>(functionName: string, args: unknown[] = [], to: Hex = this.books): Promise<T> {
    return (await this.readMany([{ functionName, args, to }]))[0] as T;
  }

  /** Several reads in one question to each node, both nodes at the same moment: the mixnet's delay is paid once. */
  async readMany(reads: { functionName: string; args?: unknown[]; to?: Hex }[]): Promise<unknown[]> {
    const calls = reads.map((r) => ({ to: r.to ?? this.books, data: encodeFunctionData({ abi: ABI, functionName: r.functionName, args: r.args ?? [] } as never) }));
    const answers = await this.atFinalized((block) =>
      Promise.all(
        this.#nodes.map(async (node) => {
          const { init, read } = rpcRequest(calls.map((c) => ({ method: 'eth_call', params: [c, block] })));
          const res = await this.#door.fetch(node, init);
          if (res.status !== 200) throw new Error(`${new URL(node).host} answered ${res.status}`);
          return read(res.body).map((a) => {
            if (a.error) throw new Error(`${new URL(node).host}: ${a.error.message}`);
            return a.result as Hex;
          });
        }),
      ),
    );
    return reads.map((r, i) => {
      const [first, ...rest] = answers.map((a) => a[i]);
      if (rest.some((a) => a !== first)) throw new Error(`two public nodes disagree about ${r.functionName}: do not buy or ride`);
      if (first === undefined || first === '0x') throw new Error(`nothing answers at ${calls[i]!.to}: the contract is not on this chain`);
      return decodeFunctionResult({ abi: ABI, functionName: r.functionName, data: first } as never);
    });
  }

  async epochKey(epoch: number): Promise<G2Point> {
    return decodeEpochKey(await this.read<Hex>('epochKey', [epoch]), epoch);
  }

  /** The size of the crowd, from both nodes. Asks about every one of our test buyers, the same question from everyone. */
  async crowd(house: readonly Hex[]): Promise<Crowd> {
    const epoch = await this.read<number>('currentEpoch');
    const genesis = Number(await this.read<bigint>('genesis'));
    const newBuyers: Crowd['newBuyers'] = {};
    for (const e of [epoch - 1, epoch, epoch + 1]) if (e >= 0) newBuyers[e] = Number(await this.read<bigint>('newBuyers', [e]));
    const houseNumbers: Crowd['houseNumbers'] = {};
    const answers = await this.atFinalized(async (block) => {
      const calls = house.map((h) => ({ method: 'eth_call', params: [{ to: this.books, data: encodeFunctionData({ abi: ABI, functionName: 'firstIssue', args: [h] }) }, block] }));
      const { init, read } = rpcRequest(calls);
      const out = read((await this.#door.fetch(this.#nodes[0]!, init)).body);
      const bad = out.find((a) => a.error);
      if (bad) throw new Error(bad.error!.message);
      return out;
    });
    for (const a of answers) {
      const [e, n] = decodeFunctionResult({ abi: ABI, functionName: 'firstIssue', data: a.result as Hex });
      if (n > 0n) (houseNumbers[e] ??= []).push(Number(n));
    }
    const keysAgree = await this.epochKey(epoch).then(() => true, () => false);
    return { epoch, newBuyers, houseNumbers, epochStartedAt: (genesis + epoch * 60 * 86_400) * 1000, keysAgree };
  }

  async receipt(hash: Hex, finalized: boolean, everyMs = 2000, tries = Math.ceil(120_000 / everyMs)): Promise<Receipt> {
    for (let i = 0; i < tries; i++) {
      const r = await this.rpc<Receipt | null>('eth_getTransactionReceipt', [hash]);
      if (r && r.status !== '0x1') throw new Reverted(`transaction ${hash} failed`);
      if (r && !finalized) return r;
      if (r) {
        const { number } = await this.rpc<{ number: Hex }>('eth_getBlockByNumber', ['finalized', false]);
        if (BigInt(number) >= BigInt(r.blockNumber)) return r;
      }
      await sleep(everyMs);
    }
    throw new Error(`transaction ${hash} is not ${finalized ? 'finalized' : 'in a block'} yet; run the command again to continue`);
  }

  /** Both nodes have to say so. */
  async refunded(id: string): Promise<boolean> {
    return (await this.read<{ status: number }>('getBook', [BigInt(id)])).status === 3;
  }

  async next(sender: Hex): Promise<{ nonce: number; gasPrice: bigint }> {
    return { nonce: Number(await this.rpc<Hex>('eth_getTransactionCount', [sender, 'pending'])), gasPrice: BigInt(await this.rpc<Hex>('eth_gasPrice', [])) };
  }

  async sign(account: LocalAccount, chainId: number, txs: { to: Hex; data: Hex; gas: bigint }[]): Promise<Hex[]> {
    const { nonce, gasPrice } = await this.next(account.address);
    return Promise.all(txs.map((tx, i) => account.signTransaction({ ...tx, chainId, nonce: nonce + i, gasPrice, type: 'legacy' })));
  }
  /** Sends what is signed. Sending it again is harmless: a node that has it, or has it in a block already, says so. */
  async broadcast(raws: readonly Hex[]): Promise<void> {
    for (const raw of raws)
      await this.rpc<Hex>('eth_sendRawTransaction', [raw]).catch((e: unknown) => {
        if (!/already known|known transaction|nonce too low/i.test(e instanceof Error ? e.message : '')) throw e;
      });
  }
}

/** 50 fresh serials, blinded and saved, before anything is sent. */
export function sealBook(domain: Domain, buyer: Hex, store: Books, random: Random): { book: StoredBook; blinded: Hex } {
  const sealed = Array.from({ length: TICKETS_PER_BOOK }, () => sealTicket(domain));
  const book: StoredBook = {
    epoch: domain.epoch,
    buyer,
    id: null,
    buyTx: null,
    issueTx: null,
    status: 'sealed',
    newBuyersAtIssue: null,
    waitFor: crowdToWaitFor(random),
    notBefore: null,
    tickets: sealed.map(({ sealed: s }) => ({ serial: bytesToHex(s.serial), r: `0x${s.r.toString(16)}`, signature: null, state: 'sealed' })),
  };
  store.books.push(book);
  store.save();
  return { book, blinded: bytesToHex(Buffer.concat(sealed.map((s) => encodeG1(s.blinded)))) };
}

export interface Purchase {
  chain: Chain;
  door: Door;
  gateway: string;
  chainId: number;
  token: Hex;
  store: Books;
  random: Random;
  now: () => number;
  say: (step: string) => void;
  /** Called before anything is sent: from then on this wallet and these transactions are public. */
  onPay?: (buyer: Hex, hashes: Hex[]) => void;
  pollMs?: number;
}

/** What a wallet has to sign for one book: approve and buy, with everything filled in. */
export interface ToSign {
  chainId: number;
  nonce: number;
  to: Hex;
  data: Hex;
  value: '0x0';
  gas: Hex;
  gasPrice: Hex;
}
async function preparePurchase(p: Purchase, buyer: Hex, epochsAhead: 0 | 1) {
  const epoch = (await p.chain.read<number>('currentEpoch')) + epochsAhead;
  const price = await p.chain.read<bigint>('price');
  await p.chain.epochKey(epoch); // no key, no purchase
  p.say(`epoch ${epoch}, price ${price}; making 50 secret tickets`);
  const { book, blinded } = sealBook({ chainId: p.chainId, contract: p.chain.books, epoch }, buyer, p.store, p.random);
  const txs = [
    { to: p.token, data: encodeFunctionData({ abi: ABI, functionName: 'approve', args: [p.chain.books, price] }), gas: 80_000n },
    { to: p.chain.books, data: encodeFunctionData({ abi: ABI, functionName: 'buy', args: [epoch, blinded] }), gas: 450_000n },
  ];
  return { book, txs };
}
/** Buys one book: approve and buy in escrow, ask for the issue, take the signatures from the chain, open the tickets. */
export async function buyBook(p: Purchase, account: LocalAccount, epochsAhead: 0 | 1 = 0): Promise<StoredBook> {
  const { book, txs } = await preparePurchase(p, account.address.toLowerCase() as Hex, epochsAhead);
  return pay(p, book, await p.chain.sign(account, p.chainId, txs));
}
/** Written down first, sent second: whatever breaks from here on, running the command again continues this purchase. */
function pay(p: Purchase, book: StoredBook, signed: Hex[]): Promise<StoredBook> {
  const hashes = signed.map((r) => keccak256(r));
  p.onPay?.(book.buyer, hashes);
  book.signed = signed;
  book.buyTx = hashes.at(-1)!;
  p.store.save();
  return finishBook(p, book);
}
/** The same for a wallet that signs elsewhere: farebox never sees its key. */
export async function draftBook(p: Purchase, buyer: Hex, epochsAhead: 0 | 1 = 0): Promise<ToSign[]> {
  const { txs } = await preparePurchase(p, buyer, epochsAhead);
  const { nonce, gasPrice } = await p.chain.next(buyer);
  return txs.map((t, i) => ({ chainId: p.chainId, nonce: nonce + i, to: t.to, data: t.data, value: '0x0', gas: toHex(t.gas), gasPrice: toHex(gasPrice) }));
}
/** Sends what that wallet signed, after checking that it pays for a book whose secrets are here. Given again, it goes on with that purchase. */
export async function sendSigned(p: Purchase, raws: readonly Hex[]): Promise<StoredBook> {
  const blinded = (b: StoredBook) => {
    const domain = { chainId: p.chainId, contract: p.chain.books, epoch: b.epoch };
    return bytesToHex(Buffer.concat(b.tickets.map((t) => encodeG1(blindTicket(domain, { serial: hexToBytes(t.serial), r: BigInt(t.r!) })))));
  };
  const signed = raws.map((r) => parseTransaction(r));
  const last = signed.at(-1);
  if (!last?.data || last.to?.toLowerCase() !== p.chain.books.toLowerCase() || last.chainId !== p.chainId) throw new Error('the last signed transaction does not buy a book: give approve first, then buy');
  const call = decodeFunctionData({ abi: ABI, data: last.data });
  const book = call.functionName === 'buy' ? p.store.books.find((b) => (b.status === 'sealed' || b.status === 'bought') && b.epoch === call.args[0] && blinded(b) === call.args[1]) : undefined;
  if (!book) throw new Error('the secrets of this book are not on this computer. Do not send it: the tickets could never be opened');
  return pay(p, book, [...raws]);
}

/** A free test book: a wallet made for this one order signs it, and the gateway's test relay pays. Nobody needs funds. */
export async function orderTestBook(p: Purchase): Promise<StoredBook> {
  const epoch = await p.chain.read<number>('currentEpoch');
  await p.chain.epochKey(epoch); // no key, no purchase
  const account = privateKeyToAccount(generatePrivateKey());
  p.say(`epoch ${epoch}; making 50 secret tickets for the throwaway wallet ${account.address}`);
  const { book, blinded } = sealBook({ chainId: p.chainId, contract: p.chain.books, epoch }, account.address.toLowerCase() as Hex, p.store, p.random);
  const message = { buyer: account.address, epoch, pointsHash: keccak256(blinded), nonce: BigInt(p.now()), deadline: BigInt(Math.floor(p.now() / 1000) + 600) };
  const signature = await account.signTypedData({ domain: ORDER_DOMAIN(p.chain.books), types: ORDER_TYPES, primaryType: 'BookOrder', message });
  const body = JSON.stringify({ buyer: account.address, epoch, nonce: String(message.nonce), deadline: String(message.deadline), signature, blinded });
  const answer = await p.door.fetch(`${p.gateway}/api/order`, { method: 'POST', body });
  const order = JSON.parse(answer.body) as { buyTx?: Hex; error?: string };
  if (answer.status !== 200 || !order.buyTx) throw new Error(`no test book this time: ${order.error ?? `the gateway answered ${answer.status}`}`);
  p.onPay?.(book.buyer, [order.buyTx]);
  book.buyTx = order.buyTx;
  p.store.save();
  return finishBook(p, book);
}

/** Continues a purchase from wherever it stopped. */
export async function finishBook(p: Purchase, book: StoredBook): Promise<StoredBook> {
  const event = (r: Receipt, name: 'BookBought' | 'BookIssued') => {
    for (const log of r.logs) {
      if (log.address.toLowerCase() !== p.chain.books.toLowerCase()) continue;
      try {
        const e = decodeEventLog({ abi: ABI, eventName: name, topics: log.topics, data: log.data });
        return e.args as unknown as { id: bigint; signatures: Hex };
      } catch {
        // another event of the same contract
      }
    }
    throw new Error(`no ${name} in this transaction`);
  };
  if (book.id === null) {
    if (book.buyTx === null) throw new Error('this book was never sent');
    if (book.signed) await p.chain.broadcast(book.signed);
    p.say(`sent: ${book.buyTx}`);
    const receipt = await p.chain.receipt(book.buyTx, true, p.pollMs).catch(async (e: unknown) => {
      if (e instanceof Reverted) {
        book.status = 'closed';
        p.store.save();
        throw new Error(`the purchase failed on chain and nothing was paid: ${book.buyTx}. Buy again`);
      }
      if (book.signed) {
        // Was the nonce used by something else? Then this purchase can never get into a block.
        const used = Number(await p.chain.atFinalized((block) => p.chain.rpc<Hex>('eth_getTransactionCount', [book.buyer, block])));
        const missing = (await p.chain.rpc<unknown>('eth_getTransactionReceipt', [book.buyTx])) === null;
        if (missing && used > (parseTransaction(book.signed.at(-1)!).nonce ?? 0)) {
          book.status = 'closed';
          p.store.save();
          throw new Error('another transaction of this wallet took the place of the purchase, so nothing was paid for this book. Buy again');
        }
      }
      throw e;
    });
    book.id = String(event(receipt, 'BookBought').id);
    p.say(`paid into escrow as book ${book.id}`);
    book.status = 'bought';
    p.store.save();
  }
  // The operator's transaction can be dropped or replaced, so its hash is only kept once it is final. Until then we ask again.
  const bookId = book.id;
  const askForIssue = async (): Promise<Hex> => {
    for (let i = 0; ; i++) {
      const res = await p.door.fetch(`${p.gateway}/api/issue/${bookId}`, { method: 'POST' });
      const body = JSON.parse(res.body) as { tx?: Hex; error?: string };
      if (res.status === 200 && body.tx) return body.tx;
      if (res.status === 409 && (await p.chain.refunded(bookId))) {
        book.status = 'closed';
        p.store.save();
        throw new Error(`book ${bookId} was refunded, so it is closed. Buy again`);
      }
      if ((res.status !== 425 && res.status !== 502) || i >= 30) throw new Error(`the operator did not issue book ${bookId}: ${body.error ?? res.status}. After one hour: farebox refund`);
      await sleep(p.pollMs ?? 2000);
    }
  };
  let issued: { id: bigint; signatures: Hex } | null = null;
  let tx = book.issueTx;
  for (let attempt = 1; !issued; attempt++) {
    tx ??= await askForIssue();
    try {
      issued = event(await p.chain.receipt(tx, true, p.pollMs), 'BookIssued');
    } catch (e) {
      if (attempt === 3) throw e;
      p.say(`the issue ${tx} is not on chain, asking the operator again`);
      tx = null;
      await sleep(p.pollMs ?? 2000);
    }
  }
  const { signatures, id } = issued;
  if (String(id) !== book.id) throw new Error('the operator named the issue of another book');
  book.issueTx = tx;
  p.store.save();
  p.say(`issued, checked by the contract: ${tx}`);
  book.newBuyersAtIssue = Number(await p.chain.read<bigint>('newBuyers', [book.epoch]));
  book.notBefore = p.now() + waitAfterIssue(p.random);
  const key = await p.chain.epochKey(book.epoch);
  const raw = hexToBytes(signatures);
  const domain = { chainId: p.chainId, contract: p.chain.books, epoch: book.epoch };
  const tickets: Ticket[] = book.tickets.map((t, i) =>
    openTicket(domain, { serial: hexToBytes(t.serial), r: BigInt(t.r!) }, decodeG1(raw.subarray(i * 128, (i + 1) * 128)), key),
  );
  p.store.open(book, tickets);
  p.say(`50 tickets are good. Book ${book.id}`);
  return book;
}
