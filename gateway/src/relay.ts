/**
 * The no-wallet path: the visitor signs an order in the tab, the relay pays for the book with test money and, once, a little gas.
 * The relay never sees a serial: it gets 50 blinded points and a signature over their hash. Everything is capped, so that
 * nobody can empty its test BNB.
 */
import { hexToBytes, isAddress, keccak256, maxUint256, parseAbi, parseEther, parseEventLogs, toHex, verifyTypedData, encodeFunctionData, type Account, type Hex, type PublicClient } from 'viem';
import { decodeG1, TICKETS_PER_BOOK } from '@farebox/client/tickets';
import { ORDER_DOMAIN, ORDER_TYPES } from '@farebox/client/order';
import type { Store } from './store.ts';

const HOUR = 3_600_000;
/** Until the close of the submissions only half of each total may be used, so that judges find some left. */
export const HALF_UNTIL = Date.UTC(2027, 0, 15);
export const BOOK_CAPS = { perHour: 20, total: 1000 };
/** An hour allows more drops than one book has tickets (50), so one book's tickets cannot use an hour up. */
export const DRIP_CAPS = { perHour: 120, total: 2000 };
/** Held back for whoever has the pass that goes to the judges: used only once the public count is used up. */
export const RESERVE_CAPS = { perHour: 5, total: 100 };
export const DRIP_WEI = parseEther('0.00002');
/** Below this the relay cannot pay for a book and its issue with room to spare. */
export const RELAY_FLOOR = parseEther('0.002');
const totalAt = (total: number, now: number) => (now < HALF_UNTIL ? total / 2 : total);

const RELAY_ABI = parseAbi([
  'struct Order { address buyer; uint32 epoch; bytes32 pointsHash; uint256 nonce; uint256 deadline; }',
  'function buyFor(Order o, bytes blinded, bytes sig) returns (uint256 id)',
  'function price() view returns (uint256)',
  'function currentEpoch() view returns (uint32)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address, address) view returns (uint256)',
  'function approve(address, uint256) returns (bool)',
  'function mint(address, uint256)',
  'event BookBought(uint256 indexed id, address indexed buyer, uint32 indexed epoch, bytes blinded)',
]);

export interface Cap {
  hour: number;
  total: number;
  /** Minutes until the hour's count starts again. */
  nextInMinutes: number;
}
export class CapReached extends Error {}

export function capMessage(what: 'test books' | 'drops of test gas', perHour: number, total: number, used: { hour: number; total: number }, now: number): string | null {
  if (used.total >= totalAt(total, now)) return `All ${what} of this period have been handed out.`;
  if (used.hour < perHour) return null;
  const minutes = Math.max(1, Math.ceil((HOUR - (now % HOUR)) / 60_000));
  return `${perHour} ${what} were handed out this hour. Next one in ${minutes} minutes.`;
}

interface Options {
  chain: PublicClient;
  account: Account;
  /** Sends from the relay's account, one at a time (the issuer's queue). */
  send: (to: Hex, data: Hex, value?: bigint) => Promise<Hex>;
  contract: Hex;
  token: Hex;
  store: Store;
  now: () => number;
  /** The judges' pass. Without one, nothing is held back. */
  pass?: string;
}

export type OrderResult = { status: 200; id: string; buyTx: Hex } | { status: 400 | 409 | 425 | 429 | 503; error: string };

export class Relay {
  readonly #o: Options;
  #deployed: { at: number; yes: boolean } | null = null;
  constructor(o: Options) {
    this.#o = o;
  }

  /** Books are on sale only where the contract actually is. */
  async onSale(): Promise<boolean> {
    const { chain, contract, now } = this.#o;
    if (!this.#deployed || (!this.#deployed.yes && now() - this.#deployed.at > 60_000)) {
      const code = await chain.getCode({ address: contract });
      this.#deployed = { at: now(), yes: !!code && code !== '0x' };
    }
    return this.#deployed.yes;
  }

  #funds: { at: number; yes: boolean } | null = null;
  async funded(): Promise<boolean> {
    const { chain, account, now } = this.#o;
    if (!this.#funds || now() - this.#funds.at > 60_000) this.#funds = { at: now(), yes: (await chain.getBalance({ address: account.address })) >= RELAY_FLOOR };
    return this.#funds.yes;
  }

  async left(): Promise<{ books: Cap; drips: Cap }> {
    const { store, now } = this.#o;
    const t = now();
    const of = async (name: string, caps: typeof BOOK_CAPS): Promise<Cap> => {
      const used = await store.used(name, t);
      const total = Math.max(0, totalAt(caps.total, t) - used.total);
      return { hour: Math.min(total, Math.max(0, caps.perHour - used.hour)), total, nextInMinutes: Math.max(1, Math.ceil((HOUR - (t % HOUR)) / 60_000)) };
    };
    return { books: await of('book', BOOK_CAPS), drips: await of('drip', DRIP_CAPS) };
  }

  /** Checks everything that costs nothing first, then counts the book, then pays. */
  async order(text: string): Promise<OrderResult> {
    const bad = (error: string): OrderResult => ({ status: 400, error });
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return bad('not JSON');
    }
    const { buyer, epoch, nonce, deadline, signature, blinded, pass } = b ?? {};
    const hex = (v: unknown, bytes: number): v is Hex => typeof v === 'string' && v.length === 2 + bytes * 2 && /^0x[0-9a-fA-F]*$/.test(v);
    if (typeof buyer !== 'string' || !isAddress(buyer, { strict: false })) return bad('buyer is not an address');
    if (!Number.isInteger(epoch) || (epoch as number) < 0 || (epoch as number) > 1000) return bad('epoch');
    if (typeof nonce !== 'string' || !/^\d{1,40}$/.test(nonce)) return bad('nonce');
    if (typeof deadline !== 'string' || !/^\d{1,12}$/.test(deadline)) return bad('deadline');
    if (!hex(signature, 65)) return bad('signature');
    if (!hex(blinded, TICKETS_PER_BOOK * 128)) return bad(`a book is ${TICKETS_PER_BOOK} points of 128 bytes`);
    const { chain, account, send, contract, token, store, now } = this.#o;
    const invited = !!this.#o.pass && pass === this.#o.pass;
    if (Number(deadline) * 1000 < now()) return bad('the order is past its deadline');
    // Closed or used up: say so before the signature and the fifty curve checks cost anything.
    if (!(await this.onSale())) return { status: 503, error: 'the contract is not on this chain yet' };

    const used = await store.used('book', now());
    const full = capMessage('test books', BOOK_CAPS.perHour, BOOK_CAPS.total, used, now());
    if (full) {
      const held = invited ? await store.used('book:reserve', now()) : null;
      if (!held || held.hour >= RESERVE_CAPS.perHour || held.total >= RESERVE_CAPS.total) return { status: 429, error: full };
    }

    const message = { buyer: buyer as Hex, epoch: epoch as number, pointsHash: keccak256(blinded), nonce: BigInt(nonce), deadline: BigInt(deadline) };
    const signed = await verifyTypedData({ address: buyer as Hex, domain: ORDER_DOMAIN(contract), types: ORDER_TYPES, primaryType: 'BookOrder', message, signature }).catch(() => false);
    if (!signed) return bad('the order is not signed by its buyer');
    // A point that must not be signed would leave a paid book that can only be refunded.
    try {
      const raw = hexToBytes(blinded);
      for (let i = 0; i < TICKETS_PER_BOOK; i++) decodeG1(raw.subarray(i * 128, (i + 1) * 128));
    } catch {
      return bad('a point is not in the group');
    }
    // Money first: the test token has an open mint, so the relay tops itself up.
    const read = <T>(address: Hex, functionName: string, args: unknown[] = []) => chain.readContract({ address, abi: RELAY_ABI, functionName, args } as never) as Promise<T>;
    const price = await read<bigint>(contract, 'price');
    const confirm = async (hash: Hex) => {
      const r = await chain.waitForTransactionReceipt({ hash, pollingInterval: 750, timeout: 60_000 });
      if (r.status !== 'success') throw new Error(`transaction ${hash} failed`);
      return r;
    };
    if ((await read<bigint>(token, 'balanceOf', [account.address])) < price)
      await confirm(await send(token, encodeFunctionData({ abi: RELAY_ABI, functionName: 'mint', args: [account.address, parseEther('1000')] })));
    if ((await read<bigint>(token, 'allowance', [account.address, contract])) < price)
      await confirm(await send(token, encodeFunctionData({ abi: RELAY_ABI, functionName: 'approve', args: [contract, maxUint256] })));

    const data = encodeFunctionData({ abi: RELAY_ABI, functionName: 'buyFor', args: [message, blinded, signature] });
    try {
      await chain.call({ account: account.address, to: contract, data });
    } catch {
      return { status: 409, error: 'the contract refuses this order: already used, wrong epoch or no key for it' };
    }
    // One signed order is paid for once, however many copies arrive together: two would both pass the call above.
    // 425, not 409: the first copy may still buy the book, so the tab must keep its numbers.
    const id = keccak256(toHex(`${message.buyer.toLowerCase()} ${message.epoch} ${message.pointsHash} ${message.nonce} ${message.deadline}`));
    if (!(await store.take(`order:${id}`, 1, 1, now()))) return { status: 425, error: 'this order is already being paid for' };
    const counted =
      (await store.take('book', BOOK_CAPS.perHour, totalAt(BOOK_CAPS.total, now()), now())) ||
      (invited && (await store.take('book:reserve', RESERVE_CAPS.perHour, RESERVE_CAPS.total, now())));
    if (!counted)
      return { status: 429, error: capMessage('test books', BOOK_CAPS.perHour, BOOK_CAPS.total, await store.used('book', now()), now()) ?? 'no test books left this hour' };
    const receipt = await confirm(await send(contract, data));
    const event = parseEventLogs({ abi: RELAY_ABI, eventName: 'BookBought', logs: receipt.logs }).find((l) => l.address.toLowerCase() === contract.toLowerCase());
    if (!event) throw new Error('no BookBought in the receipt');
    return { status: 200, id: String(event.args.id), buyTx: receipt.transactionHash };
  }

  /** Why a drip would be refused, without spending anything. `null` means go ahead. */
  async dripRefusal(address: unknown): Promise<{ status: 400 | 429; error: string } | null> {
    if (typeof address !== 'string' || !isAddress(address, { strict: false })) return { status: 400, error: 'farebox_drip needs an address' };
    const { chain, store, now } = this.#o;
    // The wallet first: a retry after a lost answer must hear "new wallets only", even when the hour is full.
    const [nonce, balance] = await Promise.all([chain.getTransactionCount({ address: address as Hex, blockTag: 'pending' }), chain.getBalance({ address: address as Hex, blockTag: 'pending' })]);
    if (nonce !== 0 || balance !== 0n) return { status: 400, error: 'test gas goes to new wallets only' };
    const full = capMessage('drops of test gas', DRIP_CAPS.perHour, DRIP_CAPS.total, await store.used('drip', now()), now());
    if (full) return { status: 429, error: full };
    return null;
  }

  async drip(address: Hex): Promise<Hex> {
    const { send, store, now } = this.#o;
    if (!(await store.take('drip', DRIP_CAPS.perHour, totalAt(DRIP_CAPS.total, now()), now()))) throw new CapReached('no test gas left this hour');
    return send(address, '0x', DRIP_WEI);
  }
}
