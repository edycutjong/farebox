/**
 * The client itself: takes JSON-RPC calls from your wallet app, decides what may leave, when, and on which lane.
 * It knows your addresses and holds your tickets, and it opens no socket. Lanes do that, in processes of their own.
 */
import { decodeFunctionResult, keccak256, type Hex } from 'viem';
import type { Books } from './books.ts';
import { CLOCK_MEAN_MS, firstRefresh, gap, TIMETABLE_MEAN_MS, type Random } from './clock.ts';
import type { Lanes } from './lanes.ts';
import type { Call } from './names.ts';
import { CODES, RpcError, type Route, type Rules } from './rules.ts';
import { COMMON_TOKENS, READ_ABI, refreshCalls } from './tokens.ts';
import { gatewayHead, gatewayRpc, rpcRequest, type RpcAnswer } from './wire.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SHARED = 'lane-0';
const HOUR_OF_BLOCKS = 8000n; // BSC makes a block every 0.45 s
const LIVE_MS = 10 * 60_000;
const STRANGER_IDLE_MS = 2 * 60_000;

interface Answer {
  value: Pick<RpcAnswer, 'result' | 'error'>;
  at: number;
}
interface Extra {
  call: Call;
  askedAt: number;
  servedAt: number;
}
interface Own {
  /** When this wallet asks next. Null: the node has never seen it and its day has not come. */
  due: number | null;
  answers: Map<string, Answer>;
  extras: Map<string, Extra>;
  sentSinceNonce: number;
  running: boolean;
}
export interface Head {
  block: Record<string, unknown> & { number: Hex };
  gasPrice: Hex;
  feeHistory: { oldestBlock: Hex; baseFeePerGas: Hex[]; gasUsedRatio: number[]; reward?: Hex[][] } | null;
}
const PERCENTILES = [5, 10, 20, 25, 30, 50, 60, 75, 90, 95];

export interface Options {
  chain: number;
  gateway: string;
  publicNode: string;
  rules: Rules;
  lanes: Lanes;
  books: Books;
  now: () => number;
  random: Random;
  clockMeanMs?: number;
  pollCacheMs?: number;
  /** Wallets the gateway has already seen from this client, with the time the first refresh is due. Saved by the caller. */
  known?: Record<Hex, number>;
  save?: () => void;
  say?: (text: string) => void;
  /** Settles once the gateway's public record has been checked. Until then, and if it does not match, nothing leaves for the gateway. */
  recordChecked?: () => Promise<void>;
  onLeave?: (e: { at: number; lane: string; wallet: Hex | null; calls: string[]; why: string; ref: string | null }) => void;
}

export class Farebox {
  readonly #o: Options & { clockMeanMs: number; pollCacheMs: number; known: Record<Hex, number>; save: () => void; say: (t: string) => void };
  readonly #own = new Map<Hex, Own>();
  readonly #cache = new Map<string, Map<string, { until: number; answer: Promise<RpcAnswer> }>>();
  #head: { at: number; value: Head } | null = null;
  #headRequest: Promise<Head> | null = null;
  #headDue = 0;
  #started = false;
  #live: { wallet: Hex; until: number } | null = null;
  #lastLive: { wallet: Hex; at: number } | null = null;
  #lastSend: { wallet: Hex; at: number } | null = null;
  readonly startedAt: number;

  constructor(o: Options) {
    this.#o = { clockMeanMs: CLOCK_MEAN_MS, pollCacheMs: 10_000, known: {}, save: () => {}, say: () => {}, ...o };
    this.startedAt = o.now();
    o.rules.liveWallet = () => (this.#live && o.now() < this.#live.until ? this.#live.wallet : undefined);
    this.#headDue = o.now(); // the first fetch belongs to the start of the client, not to an app
    for (const w of o.rules.declared) this.#wallet(w);
  }

  #wallet(w: Hex): Own {
    let own = this.#own.get(w);
    if (!own) {
      const first = this.#o.known[w];
      const now = this.#o.now();
      // Drawn again after a restart, so the lanes of one client never start together.
      const due = first === undefined ? null : first > now ? first : now + gap(this.#o.clockMeanMs, this.#o.random);
      this.#own.set(w, (own = { due, answers: new Map(), extras: new Map(), sentSinceNonce: 0, running: false }));
    }
    return own;
  }

  /** `farebox start`, or RIDE: the first new wallet goes on the clock now, each further one within seven days. */
  startClocks(): void {
    this.#started = true;
    const now = this.#o.now();
    const riders = [...this.#o.rules.declared].filter((w) => !this.#o.rules.paidInPublic(w));
    const fresh = riders.filter((w) => this.#o.known[w] === undefined);
    const nobodyYet = fresh.length === riders.length;
    fresh.forEach((w, i) => {
      const due = now + (nobodyYet && i === 0 ? gap(this.#o.clockMeanMs, this.#o.random) : firstRefresh(this.#o.random));
      this.#o.known[w] = due;
      this.#wallet(w).due = due;
    });
    this.#o.save();
  }
  /** A transaction shows the wallet to the node anyway, so its clock starts with it. */
  #showWallet(w: Hex, why: string): void {
    if (!this.#o.rules.declared.has(w)) return;
    const own = this.#wallet(w);
    const now = this.#o.now();
    if (this.#o.known[w] !== undefined && this.#o.known[w] <= now) return;
    if (this.#o.rules.clockOn) this.#o.say(`${w} shows itself to the node now, because of ${why}`);
    this.#o.known[w] = now;
    own.due = now + gap(this.#o.clockMeanMs, this.#o.random);
    this.#o.save();
  }

  // ── answering an app ──

  async answer(calls: readonly { id: unknown; method: string; params: unknown[] }[]): Promise<RpcAnswer[]> {
    const out: (RpcAnswer | null)[] = calls.map(() => null);
    const groups = new Map<string, { route: Route; items: number[] }>();
    const fail = (i: number, e: unknown) => {
      const code = e instanceof RpcError ? e.code : CODES.noMixnet;
      out[i] = { jsonrpc: '2.0', id: calls[i]!.id, error: { code, message: e instanceof Error ? e.message : String(e) } };
    };
    const ok = (i: number, value: Pick<RpcAnswer, 'result' | 'error'>) => {
      out[i] = { jsonrpc: '2.0', id: calls[i]!.id, ...(value.error ? { error: value.error } : { result: value.result ?? null }) };
    };
    // Every call is judged alone, and all of them before any of them leaves.
    const marks = Object.keys(this.#o.rules.state.marks).length;
    for (const [i, call] of calls.entries()) {
      try {
        const route = await this.#o.rules.route(call);
        if (route.to === 'local') ok(i, { result: this.#local(call) });
        else if (route.to === 'wallet' && route.own && !route.atOnce && this.#o.rules.clockOn && !this.#isLive(route.wallet)) ok(i, this.#fromClock(route.wallet, call));
        else {
          const key = route.to === 'timetable' ? 'timetable' : this.#laneOf(route);
          const g = groups.get(key) ?? { route, items: [] };
          // A send says most about a group, then the wallet itself, then a hash.
          if (route.to === 'wallet' && (g.route.to !== 'wallet' || (route.atOnce && !g.route.atOnce))) g.route = route;
          g.items.push(i);
          groups.set(key, g);
        }
      } catch (e) {
        fail(i, e);
      }
    }
    if (Object.keys(this.#o.rules.state.marks).length !== marks) this.#o.save(); // a mark has to outlive a restart
    await Promise.all(
      [...groups].map(async ([lane, { route, items }]) => {
        if (route.to === 'timetable') {
          for (const i of items) await this.#timetable(calls[i]!).then((r) => ok(i, { result: r }), (e) => fail(i, e));
          return;
        }
        const fresh = items.filter((i) => {
          const hit = this.#cached(lane, calls[i]!);
          hit?.then((a) => ok(i, a), (e) => fail(i, e));
          return hit === null;
        });
        const waiting = items.filter((i) => !fresh.includes(i)).map((i) => this.#cached(lane, calls[i]!)!.catch(() => {}));
        for (let k = 0; k < fresh.length; k += 5) {
          const part = fresh.slice(k, k + 5);
          const answers = this.#sendNow(lane, route, part.map((i) => calls[i]!));
          part.forEach((i, n) => this.#remember(lane, calls[i]!, answers.then((a) => a[n]!)));
          await answers.then((a) => part.forEach((i, n) => ok(i, a[n]!)), (e) => part.forEach((i) => fail(i, e)));
        }
        await Promise.all(waiting);
      }),
    );
    return out.map((a) => a!);
  }

  #laneOf(route: Route): string {
    return route.to === 'wallet' ? route.wallet : route.to === 'hash' ? route.lane : SHARED;
  }
  #isLive = (w: Hex): boolean => this.#live?.wallet === w && this.#o.now() < this.#live.until;

  #local(call: Call): unknown {
    const chain = this.#o.chain;
    const fixed: Record<string, unknown> = {
      eth_chainId: `0x${chain.toString(16)}`,
      net_version: String(chain),
      web3_clientVersion: 'farebox/0.1.0',
      eth_syncing: false,
      net_listening: true,
      eth_accounts: [],
    };
    return fixed[call.method];
  }

  // ── leaving at once ──

  async #sendNow(lane: string, route: Route, calls: readonly Call[]): Promise<RpcAnswer[]> {
    const wallet = route.to === 'wallet' ? route.wallet : null;
    const sends = calls.filter((c) => c.method === 'eth_sendRawTransaction');
    const atOnce = route.to === 'wallet' && route.atOnce;
    if (wallet && atOnce) {
      this.#showWallet(wallet, calls[0]!.method);
      const last = this.#lastSend;
      if (this.#o.rules.declared.size >= 2 && last && last.wallet !== wallet && this.#o.now() - last.at < HOUR)
        this.#o.say(`These two transactions are public and close in time: ${last.wallet} and ${wallet}`);
      this.#lastSend = { wallet, at: this.#o.now() };
    }
    // The hash is known before the node answers, so a lost answer does not lose the lane.
    const sentBefore = new Set(Object.keys(this.#o.rules.state.hashes));
    for (const s of sends) this.#o.rules.state.hashes[keccak256(s.params[0] as Hex)] = lane;
    if (sends.length) this.#o.save();
    if (lane.startsWith('purchase')) return this.#ask(lane, this.#o.publicNode, calls);

    const answers = await this.#ride(lane, calls, wallet, atOnce ? 'transaction' : 'asked');
    calls.forEach((c, i) => {
      const a = answers[i]!;
      if (c.method === 'eth_sendRawTransaction') {
        const hash = keccak256(c.params[0] as Hex);
        if (a.error && /already known|known transaction/i.test(a.error.message)) answers[i] = { ...a, result: hash, error: undefined as never };
        if (!answers[i]!.error && wallet) {
          this.#cache.delete(lane);
          const own = this.#own.get(wallet);
          if (own && !sentBefore.has(hash)) own.sentSinceNonce++; // the same transaction again is not a second one
        } else if (a.error && /nonce too low/i.test(a.error.message) && wallet) this.#refreshSoon(wallet);
      }
      if (c.method === 'farebox_drip') this.#cache.delete(lane);
      if (c.method === 'eth_getTransactionReceipt' && a.result) {
        this.#cache.delete(lane);
        if (lane.startsWith('0x')) this.#refreshSoon(lane as Hex);
      }
    });
    return answers;
  }
  readonly #refreshedFor = new Set<string>();
  #refreshSoon(w: Hex): void {
    const own = this.#own.get(w);
    if (!own || !this.#o.rules.clockOn) return;
    const key = `${w} ${Object.values(this.#o.rules.state.hashes).filter((l) => l === w).length}`;
    if (this.#refreshedFor.has(key)) return; // once per transaction
    this.#refreshedFor.add(key);
    own.due = this.#o.now();
  }

  /** One request, one ticket. A failed one goes again with a fresh ticket on a new lane of the same wallet, never on another's. */
  async #ride(lane: string, calls: readonly Call[], wallet: Hex | null, why: string): Promise<RpcAnswer[]> {
    await this.#o.recordChecked?.();
    let last: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { init, read } = rpcRequest(calls);
      try {
        if (this.#o.books.left() === 0) throw new RpcError(CODES.noTickets, 'no tickets left, nothing was sent. Buy a book: farebox buy');
        const res = await this.#o.lanes.fetch(lane, gatewayRpc(this.#o.gateway, this.#o.chain), () => {
          const header = this.#o.books.spend(); // on disk as spent before it leaves
          if (header === null) throw new RpcError(CODES.noTickets, 'no tickets left, nothing was sent. Buy a book: farebox buy');
          return { ...init, headers: { ...init.headers, authorization: header } };
        });
        this.#o.onLeave?.({ at: this.#o.now(), lane, wallet, calls: calls.map((c) => c.method), why, ref: res.ref ?? null });
        if (res.status === 200) return read(res.body);
        const message = (JSON.parse(res.body) as { error?: string }).error ?? '';
        last = new RpcError(-32000, `the gateway answered ${res.status}: ${message}`);
        if (res.status !== 409) break; // a used ticket: try the next one
      } catch (e) {
        last = e;
        if (e instanceof RpcError && e.code !== CODES.noMixnet) throw e;
        if (e instanceof RpcError && /tunnels are in use|stopping|nothing was sent/.test(e.message)) throw e;
      }
    }
    if (last instanceof RpcError) throw last;
    throw new RpcError(CODES.noMixnet, `mixnet unavailable: ${last instanceof Error ? last.message : String(last)}`);
  }
  async #ask(lane: string, url: string, calls: readonly Call[]): Promise<RpcAnswer[]> {
    const { init, read } = rpcRequest(calls);
    return read((await this.#o.lanes.fetch(lane, url, init)).body);
  }

  // ── the short cache of a client without a clock ──

  #cacheKey = (c: Call): string => JSON.stringify([c.method, c.params]).toLowerCase();
  #cached(lane: string, c: Call): Promise<RpcAnswer> | null {
    const hit = this.#cache.get(lane)?.get(this.#cacheKey(c));
    return hit && this.#o.now() < hit.until ? hit.answer : null;
  }
  #remember(lane: string, c: Call, answer: Promise<RpcAnswer>): void {
    answer.catch(() => {});
    const live = lane.startsWith('0x') && this.#isLive(lane as Hex);
    const isRead = c.method === 'eth_getBalance' || c.method === 'eth_call' || (live && !/send|estimate|drip|Receipt/i.test(c.method));
    const receipt = c.method === 'eth_getTransactionReceipt';
    if (this.#o.pollCacheMs === 0 || !(isRead || receipt)) return;
    const slot = this.#cache.get(lane) ?? new Map<string, { until: number; answer: Promise<RpcAnswer> }>();
    this.#cache.set(lane, slot);
    const key = this.#cacheKey(c);
    const entry = { until: this.#o.now() + (receipt ? 3000 : this.#o.pollCacheMs), answer };
    slot.set(key, entry);
    answer.then((a) => a.error && slot.delete(key), () => slot.delete(key));
  }

  // ── the timetable, on lane 0 ──

  async #timetable(call: Call): Promise<unknown> {
    if (this.#o.rules.clockOn) {
      if (!this.#head) throw new RpcError(CODES.noAnswerYet, 'no answer yet: the first timetable is on its way');
    } else if (!this.#head || this.#o.now() - this.#head.at > this.#o.pollCacheMs) await this.#fetchHead();
    const { block, gasPrice, feeHistory: f } = this.#head!.value;
    const over = BigInt(gasPrice) - BigInt((block.baseFeePerGas as Hex | undefined) ?? '0x0');
    const tip: Hex = `0x${(over > 0n ? over : 0n).toString(16)}`;
    switch (call.method) {
      case 'eth_blockNumber':
        return block.number;
      case 'eth_gasPrice':
        return gasPrice;
      case 'eth_maxPriorityFeePerGas':
        return tip;
      case 'eth_getBlockByNumber':
        // An app counts the list. An empty one in its place would be a wrong answer.
        if (!Array.isArray(block.transactions)) throw new RpcError(CODES.noAnswerYet, 'the gateway sent this block without its transactions');
        return block;
      default: {
        const [n, newest, wanted = []] = call.params as [Hex | number, string, number[] | undefined];
        const count = Number(n);
        if (!f || newest !== 'latest' || !(count >= 1 && count <= 20) || !wanted.every((p) => PERCENTILES.includes(p)))
          throw new RpcError(CODES.badParams, `the timetable has the fees of the last 20 blocks at percentiles ${PERCENTILES.join(', ')}`);
        const from = f.gasUsedRatio.length - Math.min(count, f.gasUsedRatio.length);
        return {
          oldestBlock: `0x${(BigInt(f.oldestBlock) + BigInt(from)).toString(16)}`,
          baseFeePerGas: f.baseFeePerGas.slice(from),
          gasUsedRatio: f.gasUsedRatio.slice(from),
          // A block in which nobody paid has reward 0. After ten of those `cast send` offers 1 wei, and BSC refuses that: say what the node asks for.
          ...(wanted.length && f.reward ? { reward: f.reward.slice(from).map((r) => wanted.map((p) => (BigInt(r[PERCENTILES.indexOf(p)]!) > 0n ? r[PERCENTILES.indexOf(p)]! : tip))) } : {}),
        };
      }
    }
  }
  #fetchHead(): Promise<Head> {
    this.#headRequest ??= (async () => {
      await this.#o.recordChecked?.();
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await this.#o.lanes.fetch(SHARED, gatewayHead(this.#o.gateway, this.#o.chain), { method: 'GET' });
          this.#o.onLeave?.({ at: this.#o.now(), lane: SHARED, wallet: null, calls: ['head'], why: 'timetable', ref: res.ref ?? null });
          if (res.status !== 200) throw new Error(`the gateway answered ${res.status}`);
          const value = JSON.parse(res.body) as Head;
          this.#head = { at: this.#o.now(), value };
          return value;
        } catch (e) {
          if (attempt === 1 || e instanceof RpcError) throw e;
        }
      }
    })().finally(() => (this.#headRequest = null));
    return this.#headRequest;
  }

  // ── each wallet's own clock ──

  /** The same question asked twice counts once: `latest`, `pending` and any block of the last hour are one. */
  #question(wallet: Hex, c: Call): string {
    const [first] = c.params as [unknown];
    if (c.method === 'eth_getBalance' && this.#recent(c.params[1])) return 'balance';
    if (c.method === 'eth_getTransactionCount' && this.#recent(c.params[1])) return 'nonce';
    if (c.method === 'eth_call' && this.#recent(c.params[1]) && c.params.length < 3) {
      const { to, data, input } = first as { to?: string; data?: Hex; input?: Hex };
      const body = (input ?? data ?? '0x').toLowerCase();
      if (to && body === `0x70a08231${wallet.slice(2).padStart(64, '0')}`) return `token ${to.toLowerCase()}`;
    }
    const params = c.params.map((p, i) => (i > 0 && c.method !== 'eth_getLogs' && this.#recent(p) ? 'recent' : p));
    return JSON.stringify([c.method, params]).toLowerCase();
  }
  #recent(block: unknown): boolean {
    if (block === undefined || block === 'latest' || block === 'pending' || block === 'safe' || block === 'finalized') return true;
    if (typeof block !== 'string' || !block.startsWith('0x') || !this.#head) return false;
    return BigInt(block) + HOUR_OF_BLOCKS >= BigInt(this.#head.value.block.number);
  }

  #fromClock(wallet: Hex, call: Call): Pick<RpcAnswer, 'result' | 'error'> {
    const own = this.#wallet(wallet);
    const q = this.#question(wallet, call);
    const isFixed = q === 'balance' || q === 'nonce' || (q.startsWith('token ') && COMMON_TOKENS[this.#o.chain]?.includes(q.slice(6) as Hex));
    if (!isFixed) {
      const e = own.extras.get(q);
      if (e) e.askedAt = this.#o.now();
      else own.extras.set(q, { call: { method: call.method, params: call.params }, askedAt: this.#o.now(), servedAt: 0 });
    }
    const have = own.answers.get(q);
    if (!have) {
      const when = own.due === null ? 'this wallet has not started yet (farebox start)' : 'it joins the next refresh of this wallet';
      throw new RpcError(CODES.noAnswerYet, `no answer yet: ${when}. To have it now: farebox live ${wallet}`);
    }
    if (q === 'nonce' && have.value.result) return { result: `0x${(BigInt(have.value.result as Hex) + BigInt(own.sentSinceNonce)).toString(16)}` };
    return have.value;
  }

  /** What leaves when a clock strikes: the same three questions for every wallet, and at most two more about this one. */
  async #refresh(wallet: Hex, own: Own): Promise<void> {
    own.running = true;
    const now = this.#o.now();
    for (const [q, e] of own.extras) if (now - e.askedAt > DAY) own.extras.delete(q);
    const extras = [...own.extras].sort((a, b) => a[1].servedAt - b[1].servedAt || a[1].askedAt - b[1].askedAt).slice(0, 2);
    const fixed = refreshCalls(this.#o.chain, wallet);
    try {
      const answers = await this.#ride(wallet, [...fixed, ...extras.map(([, e]) => e.call)], wallet, 'clock');
      const at = this.#o.now();
      own.answers.set('balance', { value: answers[0]!, at });
      own.answers.set('nonce', { value: answers[1]!, at });
      own.sentSinceNonce = 0;
      const batch = answers[2]!;
      if (batch.result) {
        const rows = decodeFunctionResult({ abi: READ_ABI, functionName: 'aggregate3', data: batch.result as Hex }) as readonly { success: boolean; returnData: Hex }[];
        (COMMON_TOKENS[this.#o.chain] ?? []).forEach((t, i) => own.answers.set(`token ${t}`, { value: { result: rows[i]!.returnData }, at }));
      }
      extras.forEach(([q, e], i) => {
        own.answers.set(q, { value: answers[3 + i]!, at });
        e.servedAt = at;
      });
    } catch (e) {
      this.#o.say(`refresh of ${wallet} failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      own.running = false;
      own.due = this.#o.now() + gap(this.#o.clockMeanMs, this.#o.random);
    }
  }

  /** The heartbeat, about once a second. Nothing here looks at what an app did. */
  async tick(): Promise<void> {
    const now = this.#o.now();
    const jobs: Promise<unknown>[] = [];
    if (this.#o.rules.clockOn) {
      if (now >= this.#headDue && !this.#headRequest) {
        this.#headDue = now + gap(TIMETABLE_MEAN_MS, this.#o.random);
        jobs.push(this.#fetchHead().catch((e) => this.#o.say(`timetable: ${e instanceof Error ? e.message : String(e)}`)));
      }
      for (const w of this.#o.rules.declared) {
        if (this.#o.rules.paidInPublic(w)) continue; // `allow-linked` is for questions an app asks, not for these
        const own = this.#wallet(w);
        if (own.due !== null && now >= own.due && !own.running) jobs.push(this.#refresh(w, own));
      }
    }
    const mine = this.#o.rules.yours;
    jobs.push(this.#o.lanes.tend((key) => (key === SHARED || mine.has(key as Hex) ? Infinity : STRANGER_IDLE_MS)));
    await Promise.all(jobs);
  }

  // ── a person's decisions ──

  live(wallet: Hex): string {
    const w = wallet.toLowerCase() as Hex;
    const now = this.#o.now();
    if (!this.#o.rules.declared.has(w)) throw new RpcError(CODES.badParams, `${w} is not one of your declared wallets`);
    if (this.#lastLive && this.#lastLive.wallet !== w && now - this.#lastLive.at < HOUR && !this.#o.rules.allowLinked)
      throw new RpcError(CODES.wouldLink, `${this.#lastLive.wallet} was live within the hour. Two wallets brought forward so close together belong to one person, and the node can see that`);
    this.#showWallet(w, 'farebox live');
    this.#live = { wallet: w, until: now + LIVE_MS };
    this.#lastLive = { wallet: w, at: now };
    return `${w} is live for 10 minutes: its reads leave when an app asks`;
  }
  allowLinked(ms: number): string {
    this.#o.rules.allowLinkedUntil = this.#o.now() + ms;
    return `requests that link your wallets are allowed for ${Math.round(ms / 60_000)} minutes`;
  }

  status() {
    const now = this.#o.now();
    const { books, rules, lanes } = this.#o;
    const left = books.left();
    const recent = books.spentSince(10 * 60_000);
    // On the clock the rate is known in advance; otherwise the last ten minutes have to do.
    const perDay = rules.clockOn ? (rules.declared.size * DAY) / this.#o.clockMeanMs : recent * 144;
    const days = perDay > 0 ? left / perDay : null;
    return {
      mode: rules.mode,
      clock: rules.clockOn ? { meanMinutes: this.#o.clockMeanMs / 60_000, onForMinutes: Math.floor((now - this.startedAt) / 60_000) } : null,
      started: this.#started || Object.values(this.#o.known).some((t) => t <= now),
      tickets: { left, spentLast10Minutes: recent, daysLeft: days === null ? null : Math.round(days * 10) / 10 },
      warnings: [
        ...(left < 10 ? [`only ${left} tickets left`] : []),
        ...(days !== null && days < 1 ? ['less than a day of tickets left. If they run out, all your wallets go silent together, and that links them'] : []),
        ...[...rules.declared].filter((w) => rules.paidInPublic(w)).map((w) => `${w} paid for a book, and that is public. farebox asks nothing about it, so that no ride ties the book to it`),
      ],
      lanes: lanes.list(),
      wallets: [...rules.yours].map((w) => {
        const own = this.#own.get(w);
        const at = own?.answers.get('balance')?.at;
        return { wallet: w, answersAgeMinutes: at === undefined ? null : Math.round((now - at) / 6000) / 10, waitingQuestions: own?.extras.size ?? 0, seenByNode: (this.#o.known[w] ?? Infinity) <= now };
      }),
    };
  }
}
