/** Signs books that were paid for and sends the signatures to the contract. They leave this file only inside `issue`. */
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { bytesToHex, encodeFunctionData, hexToBytes, keccak256, parseAbi, parseAbiItem, type Account, type Hex, type PublicClient, type WalletClient } from 'viem';
import { blindSign, decodeG1, encodeG1, TICKETS_PER_BOOK } from '@farebox/client/tickets';
import type { Store } from './store.ts';
import type { Keys } from './verify.ts';

export const BOOKS_ABI = parseAbi([
  'struct Book { address payer; uint32 epoch; uint64 boughtAt; address buyer; uint8 status; uint64 newBuyersAtIssue; bytes32 pointsHash; }',
  'function getBook(uint256 id) view returns (Book)',
  'function lastBookId() view returns (uint256)',
  'function issue(uint256 id, bytes blinded, bytes signatures)',
]);
const BOUGHT_EVENT = parseAbiItem('event BookBought(uint256 indexed id, address indexed buyer, uint32 indexed epoch, bytes blinded)');
const ISSUED_EVENT = parseAbiItem('event BookIssued(uint256 indexed id, bytes signatures)');
const BOUGHT = 1;
const ISSUED = 2;
/** The contract allows an hour. A transaction that lands after it would give the signatures away for nothing. */
export const SIGN_WITHIN_S = 50 * 60;
const LOG_STEP = 5000n;

/** Signs all points of a book, or refuses the whole book. */
export function signBook(blinded: Hex, secretKey: bigint): Hex {
  const raw = hexToBytes(blinded);
  if (raw.length !== TICKETS_PER_BOOK * 128) throw new Error('wrong length');
  const points = Array.from({ length: TICKETS_PER_BOOK }, (_, i) => decodeG1(raw.subarray(i * 128, (i + 1) * 128)));
  return bytesToHex(Buffer.concat(points.map((p) => encodeG1(blindSign(p, secretKey)))));
}

interface Options {
  chain: PublicClient;
  wallet: WalletClient;
  account: Account;
  contract: Hex;
  keys: Keys;
  store: Store;
  now: () => number;
}

export class Issuer {
  readonly #o: Options;
  constructor(o: Options) {
    this.#o = o;
    for (const sk of o.keys.values()) if (sk <= 0n || sk >= bls12_381.fields.Fr.ORDER) throw new Error('bad epoch key');
  }

  /** Only what a finalized block says counts: a reorganisation must not turn signatures into free tickets. By number, because BNB Chain's nodes keep no state under the name `finalized`. */
  async #read<T>(functionName: 'getBook' | 'lastBookId', args: [] | [bigint]): Promise<T> {
    const { number } = await this.#o.chain.getBlock({ blockTag: 'finalized' });
    return (await this.#o.chain.readContract({ address: this.#o.contract, abi: BOOKS_ABI, functionName, args, blockNumber: number } as never)) as T;
  }

  async issue(id: bigint): Promise<{ status: number; tx?: string; error?: string }> {
    const { chain, store } = this.#o;
    const book = await this.#read<{ epoch: number; boughtAt: bigint; status: number; pointsHash: Hex }>('getBook', [id]);
    if (book.boughtAt === 0n) return { status: 425, error: 'no such book in a finalized block yet' };
    const claim = await store.claimBook(id, this.#o.now());
    if (claim.bad) return { status: 422, error: 'this book holds a point that must not be signed; refund it after the hour' };
    if (claim.tx) {
      // Undone by the contract, or dropped by the nodes: look again. The signatures would be the same.
      const hash = claim.tx as Hex;
      const lost =
        (await chain.getTransactionReceipt({ hash }).then((r) => r.status === 'reverted', () => false)) ||
        (this.#o.now() - claim.at > 180_000 && (await chain.getTransaction({ hash }).then(() => false, (e: Error) => e.name === 'TransactionNotFoundError')));
      if (!lost) return { status: 200, tx: claim.tx };
      await store.forgetIssue(id, claim.tx);
      return { status: 425, error: 'being issued again' };
    }
    if (!claim.mine) return { status: 425, error: 'being issued' };
    try {
      return await this.#issueClaimed(id, book);
    } finally {
      await store.releaseBook(id); // without a transaction the next request may try at once
    }
  }

  async #issueClaimed(id: bigint, book: { epoch: number; boughtAt: bigint; status: number; pointsHash: Hex }): Promise<{ status: number; tx?: string; error?: string }> {
    const { chain, store, keys, contract } = this.#o;
    const head = await chain.getBlock({ blockTag: 'latest' });
    const age = Number(head.timestamp - book.boughtAt);
    if (book.status === ISSUED) {
      // Issued, and the answer got lost on our side: the chain still knows which transaction it was.
      const tx = await this.#issueTx(id, head.number, age);
      if (tx) await store.finishBook(id, { tx });
      return tx ? { status: 200, tx } : { status: 503, error: 'issued, but its transaction was not found; ask again' };
    }
    if (book.status !== BOUGHT) return { status: 409, error: 'refunded' };
    if (age > SIGN_WITHIN_S) return { status: 410, error: 'too old to issue safely; refund it after the hour' };
    const sk = keys.get(book.epoch);
    if (sk === undefined) return { status: 503, error: 'no key for this epoch' };

    const blinded = await this.#points(id, head.number, age);
    if (blinded === null || keccak256(blinded) !== book.pointsHash) return { status: 503, error: 'the purchase event was not found' };
    let signatures: Hex;
    try {
      signatures = signBook(blinded, sk);
    } catch {
      await store.finishBook(id, { bad: true }); // never tried again, so it cannot burn gas every minute
      return { status: 422, error: 'this book holds a point that must not be signed; refund it after the hour' };
    }
    const data = encodeFunctionData({ abi: BOOKS_ABI, functionName: 'issue', args: [id, blinded, signatures] });
    const tx = await this.send(contract, data);
    await store.finishBook(id, { tx });
    return { status: 200, tx };
  }

  #queue: Promise<unknown> = Promise.resolve();
  /** One account pays for every issue. In this process they take turns; another instance shows up as a used nonce.
   * "Already known" is not retried: the node has these bytes, and signing again with the next nonce would pay twice. */
  send(to: Hex, data: Hex, value?: bigint): Promise<Hex> {
    const turn = this.#queue.then(async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          const nonce = await this.#o.chain.getTransactionCount({ address: this.#o.account.address, blockTag: 'pending' });
          return await this.#o.wallet.sendTransaction({ account: this.#o.account, chain: this.#o.wallet.chain, to, data, nonce, ...(value ? { value } : {}) });
        } catch (e) {
          if (attempt === 6 || !/nonce|underpriced/i.test(e instanceof Error ? e.message : '')) throw e;
          await new Promise((r) => setTimeout(r, 200 * attempt * (1 + Math.random())));
        }
      }
    });
    this.#queue = turn.catch(() => {});
    return turn;
  }

  async #points(id: bigint, head: bigint, ageSeconds: number): Promise<Hex | null> {
    // Newest first, in steps, because public nodes limit the range. BSC makes at most about three blocks a second.
    const oldest = head - BigInt(Math.ceil(ageSeconds * 3)) - 200n;
    for (let to = head; to > oldest && to > 0n; to -= LOG_STEP) {
      const fromBlock = to - LOG_STEP + 1n > 0n ? to - LOG_STEP + 1n : 0n;
      const logs = await this.#o.chain.getLogs({ address: this.#o.contract, event: BOUGHT_EVENT, args: { id }, fromBlock, toBlock: to });
      if (logs[0]?.args.blinded) return logs[0].args.blinded;
    }
    return null;
  }

  /** A book is issued within the hour after its purchase, so only that hour is searched. BSC makes one to three blocks a second. */
  async #issueTx(id: bigint, head: bigint, ageSeconds: number): Promise<Hex | null> {
    const oldest = head - BigInt(Math.ceil(ageSeconds * 3)) - 200n;
    const newest = head - BigInt(Math.max(0, Math.floor(ageSeconds - 3600)));
    for (let to = newest, step = 0; to > oldest && to > 0n && step < 60; to -= LOG_STEP, step++) {
      const fromBlock = to - LOG_STEP + 1n > 0n ? to - LOG_STEP + 1n : 0n;
      const logs = await this.#o.chain.getLogs({ address: this.#o.contract, event: ISSUED_EVENT, args: { id }, fromBlock, toBlock: to });
      if (logs[0]) return logs[0].transactionHash;
    }
    return null;
  }

  /** Every book that waits, oldest first. There is no other reason to skip one than those in `issue`. */
  async sweep(limit = 50n): Promise<{ issued: string[] }> {
    await this.#o.store.purge(this.#o.now());
    const last = await this.#read<bigint>('lastBookId', []);
    const issued: string[] = [];
    for (let id = last > limit ? last - limit + 1n : 1n; id <= last; id++) {
      const { status } = await this.#read<{ status: number }>('getBook', [id]);
      if (status === BOUGHT && (await this.issue(id)).tx) issued.push(String(id));
    }
    return { issued };
  }
}
