/**
 * Which lane a call may use, or why it may not leave at all. Pure decisions, no network.
 * Order: what does the call name → would it link two of your wallets → which lane.
 */
import type { Hex } from 'viem';
import { AT_ONCE, HASHES, LOCAL, OF_AN_ADDRESS, READ_ONLY, SERVED, TIMETABLE } from './methods.ts';
import { mentions, readNames, Unreadable, type Call, type Names } from './names.ts';
import { isCommon } from './tokens.ts';

export const CODES = { noMixnet: -32050, noTickets: -32051, noAnswerYet: -32052, wouldLink: -32053, notServed: -32601, badParams: -32602 } as const;
export class RpcError extends Error {
  override name = 'RpcError';
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export type Route =
  | { to: 'local' }
  | { to: 'timetable' }
  /** `atOnce`: part of a transaction. `own`: one of your declared wallets, so its clock decides unless at once. */
  | { to: 'wallet'; wallet: Hex; atOnce: boolean; own: boolean }
  | { to: 'shared' }
  | { to: 'hash'; lane: string };

export interface RulesState {
  /** Marks, broadcast hashes and payers survive a restart. */
  marks: Record<Hex, Hex>;
  hashes: Record<Hex, string>;
  payers: Hex[];
  /** Exits a purchase left through. No wallet rides through them. */
  purchaseExits?: string[];
}

export class Rules {
  readonly declared = new Set<Hex>();
  /** Learning mode: every sender and holder so far. */
  readonly seen = new Set<Hex>();
  readonly state: RulesState;
  readonly #declaredMode: boolean;
  readonly #chain: number;
  readonly #now: () => number;
  readonly #recover: (raw: Hex) => Promise<Hex>;
  readonly #warn: (text: string) => void;
  readonly #askedOnShared: Names[] = [];
  readonly #calledContracts = new Set<Hex>();
  allowLinkedUntil = 0;
  /** The wallet whose questions leave at once, if a person has said so. */
  liveWallet: () => Hex | undefined = () => undefined;

  constructor(o: {
    declared: readonly Hex[];
    chain: number;
    now: () => number;
    recover: (raw: Hex) => Promise<Hex>;
    warn?: (text: string) => void;
    state?: RulesState;
  }) {
    o.declared.forEach((a) => this.declared.add(a.toLowerCase() as Hex));
    this.#declaredMode = o.declared.length > 0;
    this.#chain = o.chain;
    this.#now = o.now;
    this.#recover = o.recover;
    this.#warn = o.warn ?? (() => {});
    this.state = o.state ?? { marks: {}, hashes: {}, payers: [] };
  }

  get mode(): 'declared' | 'learning' {
    return this.#declaredMode ? 'declared' : 'learning';
  }
  /** Your wallets, as far as farebox knows. */
  get yours(): ReadonlySet<Hex> {
    return this.#declaredMode ? this.declared : this.seen;
  }
  /** With two or more declared wallets every read waits for its wallet's own clock. */
  get clockOn(): boolean {
    return this.#declaredMode && this.declared.size >= 2;
  }
  /** A purchase names its payer in public, so a ride about that wallet would tie the book to it. */
  paidInPublic(wallet: Hex): boolean {
    return this.state.payers.includes(wallet);
  }
  get allowLinked(): boolean {
    return this.#now() < this.allowLinkedUntil;
  }

  async route(call: Call): Promise<Route> {
    if (LOCAL.has(call.method)) return { to: 'local' };
    if (!SERVED.has(call.method)) throw new RpcError(CODES.notServed, `farebox does not serve ${call.method}: it cannot tell which wallets such a call names`);
    if (READ_ONLY.has(this.#chain) && call.method === 'eth_sendRawTransaction') throw new RpcError(CODES.notServed, 'this chain is served for reading only, so the transaction stays here');
    let names: Names;
    try {
      names = await readNames(call, this.#recover);
    } catch (e) {
      if (e instanceof Unreadable) throw new RpcError(CODES.badParams, `farebox cannot read this ${call.method} (${e.message}), so it stays here`);
      throw e;
    }

    if (HASHES.has(call.method)) {
      const hash = String(call.params[0]).toLowerCase() as Hex;
      const lane = this.state.hashes[hash];
      if (lane !== undefined) return { to: 'hash', lane };
      if (this.yours.size >= 2 && !this.allowLinked)
        throw new RpcError(CODES.wouldLink, 'farebox did not send this transaction. Its hash names its sender, so asking on the shared lane could tie that wallet to your others');
      return { to: 'shared' };
    }
    if (TIMETABLE.has(call.method) || (call.method === 'eth_getBlockByNumber' && call.params[0] === 'latest' && call.params[1] !== true)) return { to: 'timetable' };

    // In a log filter, a contract that nobody has called may be a wallet.
    const suspects = call.method === 'eth_getLogs' ? [...names.contracts].filter((a) => !this.#isContract(a)) : [];
    const named = new Set<Hex>([...(names.sender ? [names.sender] : []), ...names.holders, ...suspects]);
    const mine = new Set([...this.yours].filter((a) => named.has(a) || mentions(names, a)));
    if (names.sender && call.method === 'eth_sendRawTransaction') mine.add(names.sender);
    const together = this.#declaredMode ? mine : new Set([...named, ...mine]);
    if (names.sender) together.add(names.sender);
    if (together.size >= 2 && !this.allowLinked) {
      throw new RpcError(
        CODES.wouldLink,
        `this ${call.method} names ${[...together].join(' and ')} together, and the node would see that they belong together. ` +
          (this.#declaredMode ? '' : 'If only one is yours, start farebox with --address for each of your wallets. ') +
          'To send it anyway: farebox allow-linked --for 5m. A transfer between two wallets is public on chain in any case',
      );
    }

    const wallet = names.sender ?? [...mine][0] ?? (OF_AN_ADDRESS.has(call.method) ? [...names.holders][0] : undefined) ?? (this.#declaredMode ? undefined : [...named][0]);
    const payer = this.state.payers.find((a) => named.has(a) || a === wallet || mentions(names, a));
    if (payer !== undefined && !this.allowLinked)
      throw new RpcError(CODES.wouldLink, `${payer} paid for a book, and that is public. A ride about it would tie the book to it. Use another wallet, or farebox allow-linked`);
    if (this.clockOn && wallet !== undefined && this.declared.has(wallet) && !AT_ONCE.has(call.method)) this.#keepMarks(names, wallet);

    for (const c of names.contracts) if (call.method !== 'eth_getLogs') this.#calledContracts.add(c);
    if (wallet === undefined) {
      // "How many decimals has this rare token?" names no wallet, but the wallet that asks about the token next is easy to guess.
      const rare = this.clockOn && !this.allowLinked ? [...names.contracts].filter((c) => !isCommon(this.#chain, c)) : [];
      if (rare.length) {
        const keepers = new Set(rare.flatMap((c) => this.state.marks[c] ?? []));
        const keeper = [...keepers][0] ?? this.liveWallet();
        if (keepers.size > 1) throw new RpcError(CODES.wouldLink, `this ${call.method} names contracts that different wallets of yours asked about. farebox allow-linked overrides this`);
        if (keeper === undefined) throw new RpcError(CODES.noAnswerYet, `no answer yet: few people ask about ${rare[0]}, so farebox waits until one of your wallets asks about it and lets that wallet ask this too. To have it now: farebox live WALLET`);
        if (this.paidInPublic(keeper)) throw new RpcError(CODES.wouldLink, `${keeper} asked about ${rare[0]} before, and it paid for a book, which is public. farebox allow-linked overrides this`);
        for (const c of rare) this.state.marks[c] = keeper;
        return { to: 'wallet', wallet: keeper, atOnce: false, own: true };
      }
      this.#askedOnShared.push(names);
      if (this.#askedOnShared.length > 1000) this.#askedOnShared.shift();
      return { to: 'shared' };
    }
    this.#learn(wallet, names, call.method);
    return { to: 'wallet', wallet, atOnce: AT_ONCE.has(call.method), own: this.declared.has(wallet) };
  }

  #isContract(a: Hex): boolean {
    return isCommon(this.#chain, a) || this.#calledContracts.has(a) || a in this.state.marks;
  }

  /** A rare token or contract is a mark: the first of your wallets that asks about it keeps it, for good. */
  #keepMarks(names: Names, wallet: Hex): void {
    const rare = [...names.contracts].filter((c) => !isCommon(this.#chain, c) && c !== wallet);
    const taken = rare.find((c) => this.state.marks[c] !== undefined && this.state.marks[c] !== wallet);
    if (taken !== undefined && !this.allowLinked)
      throw new RpcError(CODES.wouldLink, `few people ask about ${taken}, and ${this.state.marks[taken]} already did. The same question from ${wallet} would tie the two together. farebox allow-linked overrides this`);
    for (const c of rare) this.state.marks[c] ??= wallet;
  }

  #learn(wallet: Hex, names: Names, method: string): void {
    const isNew = !this.yours.has(wallet);
    if (this.#declaredMode) {
      // Whoever signs is certainly yours.
      if (isNew && names.sender === wallet && method === 'eth_sendRawTransaction') this.declared.add(wallet);
    } else this.seen.add(wallet);
    if (!isNew || !this.yours.has(wallet)) return;
    if (this.#askedOnShared.some((n) => mentions(n, wallet))) this.#warn(`${wallet} was asked about earlier on the shared lane. Declare it with --address next time`);
    if (!this.#declaredMode && this.seen.size === 2)
      this.#warn('Two wallets seen. Declare them with --address to give each its own clock; until then time can link them');
  }
}
