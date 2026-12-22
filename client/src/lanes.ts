/**
 * The pool of tunnels. One key, one lane, one exit: an exit that served one of your wallets never serves another in this run.
 * A lane opens when it is needed, lives a random 20 to 40 minutes, and is replaced when it goes silent.
 */
import { idleBeforeProbe, laneLife, type Random } from './clock.ts';
import type { BypassResult } from './bypass.ts';
import type { LaneInit, Ready } from './lane.ts';
import { CODES, RpcError } from './rules.ts';

export interface LaneLike {
  readonly ready: Promise<Ready>;
  fetch(url: string, init?: LaneInit, timeoutMs?: number): Promise<{ status: number; body: string; ms: number; ref?: string | null }>;
  probe(): Promise<string>;
  bypass(): Promise<BypassResult>;
  close(): void;
}
export type LaneEvent = { at: number; lane: string; event: 'start' | 'ready' | 'failed' | 'exit in use' | 'suspect' | 'dead' | 'retired' | 'closed'; exit?: string; ms?: number; reason?: string };

interface Slot {
  lane: LaneLike;
  exit: string;
  bornAt: number;
  usedAt: number;
  dieAt: number;
  probeAt: number;
  queue: Promise<unknown>;
  busy: number;
}
const START_TRIES = 4;

export class Lanes {
  readonly #slots = new Map<string, Slot>();
  readonly #starting = new Map<string, Promise<Slot>>();
  readonly #exits = new Map<string, string>();
  readonly #o: { spawn: () => LaneLike; taken: () => readonly string[]; max: number; now: () => number; random: Random; onEvent: (e: LaneEvent) => void };
  readonly bypasses: BypassResult[] = [];
  #closed = false;

  /** @param o.taken exits that no lane may use, by address or Nym name */
  constructor(o: { spawn: () => LaneLike; taken?: () => readonly string[]; max?: number; now?: () => number; random: Random; onEvent?: (e: LaneEvent) => void }) {
    this.#o = { taken: () => [], max: 6, now: Date.now, onEvent: () => {}, ...o };
  }

  #event(lane: string, event: LaneEvent['event'], more: Partial<LaneEvent> = {}): void {
    this.#o.onEvent({ at: this.#o.now(), lane, event, ...more });
  }
  get size(): number {
    return new Set([...this.#slots.keys(), ...this.#starting.keys()]).size;
  }
  has = (key: string): boolean => this.#slots.has(key) || this.#starting.has(key);
  list(): { lane: string; exit: string; ageMs: number }[] {
    return [...this.#slots].map(([lane, s]) => ({ lane, exit: s.exit, ageMs: this.#o.now() - s.bornAt }));
  }

  /** Every exit used so far, by address and Nym name. */
  exits = (): string[] => [...this.#exits.keys()];

  async #open(key: string): Promise<Slot> {
    const have = this.#slots.get(key);
    if (have) return have;
    let start = this.#starting.get(key);
    if (!start) {
      if (this.#closed) throw new RpcError(CODES.noMixnet, 'farebox is stopping');
      if (this.size >= this.#o.max)
        throw new RpcError(CODES.noMixnet, `all ${this.#o.max} tunnels are in use, and wallets never share one. Raise it with --max-tunnels, or ask about fewer wallets`);
      start = this.#start(key).finally(() => this.#starting.delete(key));
      this.#starting.set(key, start);
    }
    return start;
  }

  async #start(key: string): Promise<Slot> {
    let last = '';
    for (let attempt = 0; attempt < START_TRIES && !this.#closed; attempt++) {
      this.#event(key, 'start');
      const lane = this.#o.spawn();
      try {
        const info = await lane.ready;
        // By address and by Nym name: an echo service may answer with IPv6 for one lane and IPv4 for another.
        const ids = [info.exitIp, ...(info.exitAddress ? [info.exitAddress] : [])];
        const owner = ids.map((id) => this.#exits.get(id)).find((o) => o !== undefined && o !== key);
        if (owner !== undefined || ids.some((id) => this.#o.taken().includes(id))) {
          this.#event(key, 'exit in use', { exit: info.exitIp });
          last = 'the exit already serves another of your wallets, or a purchase left through it';
          lane.close();
          continue;
        }
        for (const id of ids) this.#exits.set(id, key);
        const now = this.#o.now();
        const slot: Slot = { lane, exit: info.exitIp, bornAt: now, usedAt: now, dieAt: now + laneLife(this.#o.random), probeAt: now + idleBeforeProbe(this.#o.random), queue: Promise.resolve(), busy: 0 };
        if (this.#closed) break;
        this.#slots.set(key, slot);
        this.#event(key, 'ready', { exit: info.exitIp, ms: info.readyMs });
        return slot;
      } catch (e) {
        last = e instanceof Error ? e.message : String(e);
        this.#event(key, 'failed', { reason: last });
        lane.close();
      }
    }
    // There is no other way out of this machine, on purpose.
    throw new RpcError(CODES.noMixnet, `mixnet unavailable, nothing was sent (${last})`);
  }

  /** Sends on the lane of this key and no other. One at a time: a tunnel serves one request per host anyway. */
  async fetch(key: string, url: string, init: LaneInit | (() => LaneInit), timeoutMs = 30_000): Promise<{ status: number; body: string; ms: number; ref?: string | null }> {
    const slot = await this.#open(key);
    slot.busy++;
    const turn = slot.queue.then(async () => {
      if (this.#slots.get(key) !== slot) throw new RpcError(CODES.noMixnet, 'the tunnel died before this request left');
      try {
        return await slot.lane.fetch(url, typeof init === 'function' ? init() : init, timeoutMs);
      } catch (e) {
        this.#drop(key, slot, 'dead', e instanceof Error ? e.message : String(e));
        throw e;
      }
    });
    slot.queue = turn.catch(() => {});
    try {
      return await turn;
    } finally {
      slot.busy--;
      slot.usedAt = this.#o.now();
      slot.probeAt = slot.usedAt + idleBeforeProbe(this.#o.random);
    }
  }

  #drop(key: string, slot: Slot, event: 'dead' | 'retired' | 'closed', reason?: string): void {
    if (this.#slots.get(key) !== slot) return;
    this.#slots.delete(key);
    this.#event(key, event, { exit: slot.exit, ...(reason ? { reason } : {}) });
    if (event === 'dead') slot.lane.close();
    else void slot.lane.bypass().then((b) => this.bypasses.push(b), () => {}).finally(() => slot.lane.close());
  }

  /** Called every second or so: retires old lanes, probes idle ones, closes strangers' lanes. */
  async tend(idleLimit: (key: string) => number = () => Infinity): Promise<void> {
    const now = this.#o.now();
    await Promise.all(
      [...this.#slots].map(async ([key, slot]) => {
        if (slot.busy > 0) return;
        if (now >= slot.dieAt) return this.#drop(key, slot, 'retired');
        if (now - slot.usedAt >= idleLimit(key)) return this.#drop(key, slot, 'closed');
        if (now < slot.probeAt) return;
        // An echo service, never the gateway: lanes that ping it in step would link themselves.
        slot.probeAt = Infinity;
        for (const event of ['suspect', 'dead'] as const) {
          try {
            await slot.lane.probe();
            slot.probeAt = this.#o.now() + idleBeforeProbe(this.#o.random);
            return;
          } catch (e) {
            if (event === 'dead') this.#drop(key, slot, 'dead', e instanceof Error ? e.message : String(e));
            else this.#event(key, 'suspect', { exit: slot.exit });
          }
        }
      }),
    );
  }

  close(key: string): void {
    const slot = this.#slots.get(key);
    if (slot) this.#drop(key, slot, 'closed');
  }
  async bypassNow(): Promise<BypassResult[]> {
    const live = await Promise.all([...this.#slots.values()].map((s) => s.lane.bypass().catch(() => null)));
    return [...this.bypasses, ...live.filter((b) => b !== null)];
  }
  closeAll(): void {
    this.#closed = true;
    for (const s of this.#slots.values()) s.lane.close();
    this.#slots.clear();
  }
}
