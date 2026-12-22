/**
 * From what the apps ask to what leaves the client, for each mode. Uses the client's own clock, refresh and address rules,
 * so the test attacks the product and not a sketch of it. Pure: the same seed gives the same plan.
 */
import type { Hex } from 'viem';
import { jitter, ticks, TIMETABLE_MEAN_MS } from '@farebox/client/clock';
import type { Call } from '@farebox/client/names';
import { Rules } from '@farebox/client/rules';
import { balanceOfCall, isCommon, refreshCalls } from '@farebox/client/tokens';
import { seeded, shuffle } from './random.ts';
import { PER_WALLET, WINDOW_MS, type Planned, type Trace } from './trace.ts';

export const MODES = ['key-direct', 'key-mixnet', 'tickets-one-tunnel', 'tickets-own-lanes', 'tickets-own-clock'] as const;
export type Mode = (typeof MODES)[number];
export const TUNNELS = 6;
export interface Leaving {
  t: number;
  customer: number;
  wallet: Hex | null;
  /** Which of the six tunnels carries it; -1 is the direct path. */
  tunnel: number;
  /** Empty for the free timetable. */
  calls: Call[];
}

const ask = (p: Planned): Call => (p.wallet === null ? { method: 'eth_blockNumber', params: [] } : p.ask === 'token' ? balanceOfCall(p.token!, p.wallet) : refreshCalls(97, p.wallet)[p.ask === 'balance' ? 0 : 1]!);

export async function plan(trace: Trace, mode: Mode): Promise<{ leaving: Leaving[]; refused: number }> {
  const random = seeded(`farebox client ${trace.seed} ${mode}`);
  const out: Leaving[] = [];
  let refused = 0;
  const own = mode === 'tickets-own-lanes' || mode === 'tickets-own-clock';

  // Five tunnels carry the wallets, never two of one customer on the same one, about equally many on each.
  const tunnelOf = new Map<Hex, number>();
  const load = [0, 0, 0, 0, 0];
  for (const c of [...trace.customers].sort((x, y) => y.wallets.length - x.wallets.length)) {
    const order = shuffle([0, 1, 2, 3, 4], random).sort((x, y) => load[x]! - load[y]!);
    c.wallets.forEach((w, i) => {
      load[order[i]!]!++;
      tunnelOf.set(w, order[i]! + 1);
    });
  }

  for (const [customer, c] of trace.customers.entries()) {
    const mine = trace.plan.filter((p) => p.customer === customer);
    const several = c.wallets.length > 1;
    if (!own) {
      const tunnel = mode === 'key-direct' ? -1 : customer % TUNNELS;
      for (const p of mine) out.push({ t: p.t, customer, wallet: p.wallet, tunnel, calls: p.wallet === null && mode === 'tickets-one-tunnel' ? [] : [ask(p)] });
      continue;
    }
    // The timetable: on its own clock with several wallets, when asked for with one.
    const head = several ? [0, ...ticks(TIMETABLE_MEAN_MS, 0, WINDOW_MS, random)] : mine.filter((p) => p.wallet === null).map((p) => p.t);
    for (const t of head) out.push({ t, customer, wallet: null, tunnel: 0, calls: [] });

    if (mode === 'tickets-own-lanes' || !several) {
      const wait = new Map<string, number>();
      for (const p of mine) {
        if (p.wallet === null) continue;
        const k = `${p.wallet} ${p.opening}`;
        if (!wait.has(k)) wait.set(k, jitter(p.place, random));
        out.push({ t: p.t + wait.get(k)!, customer, wallet: p.wallet, tunnel: tunnelOf.get(p.wallet)!, calls: [ask(p)] });
      }
      continue;
    }
    // The own clock, at a mean of a fifth of the window, drawn until each wallet ticks exactly five times.
    const rules = new Rules({ declared: c.wallets, chain: 97, now: () => 0, recover: async () => '0x' });
    const extras = new Map<Hex, { t: number; call: Call }[]>();
    for (const p of mine) {
      if (p.wallet === null) continue;
      try {
        await rules.route(ask(p));
        if (p.token && !isCommon(97, p.token)) extras.set(p.wallet, [...(extras.get(p.wallet) ?? []), { t: p.t, call: ask(p) }]);
      } catch {
        refused++; // a rare token that another wallet of this customer already asks about
      }
    }
    for (const w of c.wallets) {
      let when: number[] = [];
      while (when.length !== PER_WALLET) when = ticks(WINDOW_MS / PER_WALLET, 0, WINDOW_MS, random);
      for (const t of when) {
        const more = (extras.get(w) ?? []).filter((e, i, all) => e.t <= t && all.findIndex((x) => JSON.stringify(x.call) === JSON.stringify(e.call)) === i).slice(0, 2);
        out.push({ t, customer, wallet: w, tunnel: tunnelOf.get(w)!, calls: [...refreshCalls(97, w), ...more.map((e) => e.call)] });
      }
    }
  }
  return { leaving: out.sort((x, y) => x.t - y.t), refused };
}
