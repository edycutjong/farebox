/** Compares an attacker's guesses with the truth. The only part of the test that knows the truth. */
import type { Hex } from 'viem';
import type { Guess } from './log.ts';
import { seeded } from './random.ts';

export type Truth = ReadonlyMap<Hex, number>;
export const parseTruth = (csv: string): Truth =>
  new Map(csv.trim().split('\n').slice(1).map((l) => [l.split(',')[0] as Hex, Number(l.split(',')[1])])); // prettier-ignore

const DRAWS = 2000;
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const interval = (xs: number[]): [number, number] => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? [r4(s[Math.floor(0.025 * (s.length - 1))]!), r4(s[Math.ceil(0.975 * (s.length - 1))]!)] : [NaN, NaN];
};

interface P {
  ca: number;
  cb: number;
  same: boolean;
  clocked: boolean;
  score: number;
  named: boolean;
}
export interface Score {
  pairs: number;
  truePairs: number;
  named: number;
  right: number;
  precision: number | 'no pairs named';
  recall: number;
  f1: number;
  f1Interval: [number, number];
  surePairs: number;
  surePairsShare: number;
  wholeCustomers: number;
  customersWithSeveral: number;
  auc: number;
  aucInterval: [number, number];
  averagePrecision: number;
  aucAllPairs: number;
  siblingHit: number;
  siblingChance: number;
  baseRate: number;
  f1NamingEveryPair: number;
}

/** Weighted AUC over pairs already sorted by score, highest first. */
function auc(sorted: readonly P[], weight: (p: P) => number): number {
  let [area, pos, neg] = [0, 0, 0];
  for (let i = 0; i < sorted.length; ) {
    let [p, n] = [0, 0];
    const s = sorted[i]!.score;
    for (; i < sorted.length && sorted[i]!.score === s; i++) {
      const w = weight(sorted[i]!);
      if (sorted[i]!.same) p += w;
      else n += w;
    }
    area += n * (pos + p / 2);
    pos += p;
    neg += n;
  }
  return area / (pos * neg);
}

export function score(traces: readonly { guesses: readonly Guess[]; truth: Truth }[], seed = 'farebox bootstrap'): Score {
  const sizes = traces.map(({ truth }) => {
    const n = new Map<number, number>();
    for (const c of truth.values()) n.set(c, (n.get(c) ?? 0) + 1);
    return n;
  });
  const all: P[][] = traces.map(({ guesses, truth }, t) =>
    guesses
      .map((g) => {
        const [ca, cb] = [truth.get(g.a), truth.get(g.b)];
        if (ca === undefined || cb === undefined) throw new Error('a guess about a wallet that is not in the test');
        return { ca, cb, same: ca === cb, clocked: sizes[t]!.get(ca)! > 1 && sizes[t]!.get(cb)! > 1, score: g.score, named: g.named };
      })
      .sort((x, y) => y.score - x.score),
  );
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const count = (f: (p: P) => boolean) => all.reduce((s, t) => s + t.filter(f).length, 0);
  // Pairs the log never showed still count as true pairs the node did not find.
  const truePairs = sizes.reduce((s, n) => s + [...n.values()].reduce((q, k) => q + (k * (k - 1)) / 2, 0), 0);
  const pairs = traces.reduce((s, t) => s + (t.truth.size * (t.truth.size - 1)) / 2, 0);
  const named = count((p) => p.named);
  const right = count((p) => p.named && p.same);
  const f1 = (2 * right) / (named + truePairs);

  // Sure pairs: the longest top of the ranking in which nine of ten names are right.
  const pooled = all.flat().sort((x, y) => y.score - x.score);
  let [tp, sure] = [0, 0];
  pooled.forEach((p, i) => {
    if (p.same) tp++;
    if (pooled[i + 1]?.score !== p.score && tp / (i + 1) >= 0.9) sure = tp;
  });

  let whole = 0;
  let several = 0;
  traces.forEach((_, t) => {
    for (const [c, k] of sizes[t]!) {
      if (k < 2) continue;
      several++;
      if (all[t]!.filter((p) => p.same && p.ca === c && p.named).length === (k * (k - 1)) / 2) whole++;
    }
  });

  // Sibling hit: the best guess for each wallet that has a sibling; ties share the credit.
  const hits: number[] = [];
  const chance: number[] = [];
  traces.forEach(({ guesses, truth }) => {
    const best = new Map<Hex, { s: number; hit: number; n: number }>();
    for (const g of guesses)
      for (const [me, other] of [[g.a, g.b], [g.b, g.a]] as const) {
        const b = best.get(me);
        const hit = Number(truth.get(me) === truth.get(other));
        if (!b || g.score > b.s) best.set(me, { s: g.score, hit, n: 1 });
        else if (g.score === b.s) Object.assign(b, { hit: b.hit + hit, n: b.n + 1 });
      }
    for (const [w, c] of truth) {
      const siblings = [...truth.values()].filter((x) => x === c).length - 1;
      if (siblings === 0) continue;
      const b = best.get(w);
      hits.push(b ? b.hit / b.n : 0);
      chance.push(siblings / (truth.size - 1));
    }
  });

  const clocked = all.map((t) => t.filter((p) => p.clocked));
  const averagePrecision = mean(
    clocked.map((t) => {
      let [hit, sum] = [0, 0];
      t.forEach((p, i) => {
        if (p.same) sum += ++hit / (i + 1);
      });
      return sum / hit;
    }),
  );

  // Bootstrap over customers inside each trace: pairs of one customer are not independent.
  const random = seeded(seed);
  const f1s: number[] = [];
  const aucs: number[] = [];
  for (let d = 0; d < DRAWS; d++) {
    let [n, r, truths] = [0, 0, 0];
    const perTrace: number[] = [];
    traces.forEach((_, t) => {
      const ids = [...sizes[t]!.keys()].sort((x, y) => x - y);
      const w = new Map<number, number>();
      ids.forEach(() => {
        const c = ids[Math.floor(random() * ids.length)]!;
        w.set(c, (w.get(c) ?? 0) + 1);
      });
      const weight = (p: P) => (p.same ? (w.get(p.ca) ?? 0) : (w.get(p.ca) ?? 0) * (w.get(p.cb) ?? 0));
      for (const p of all[t]!) {
        if (!p.named) continue;
        n += weight(p);
        if (p.same) r += weight(p);
      }
      for (const [c, k] of sizes[t]!) truths += ((w.get(c) ?? 0) * k * (k - 1)) / 2;
      const a = auc(clocked[t]!, weight);
      if (Number.isFinite(a)) perTrace.push(a);
    });
    if (n + truths > 0) f1s.push((2 * r) / (n + truths));
    if (perTrace.length) aucs.push(mean(perTrace));
  }

  return {
    pairs,
    truePairs,
    named,
    right,
    precision: named === 0 ? 'no pairs named' : r4(right / named),
    recall: r4(right / truePairs),
    f1: r4(f1),
    f1Interval: interval(f1s),
    surePairs: sure,
    surePairsShare: r4(sure / truePairs),
    wholeCustomers: whole,
    customersWithSeveral: several,
    auc: r4(mean(clocked.map((t) => auc(t, () => 1)))),
    aucInterval: interval(aucs),
    averagePrecision: r4(averagePrecision),
    aucAllPairs: r4(mean(all.map((t) => auc(t, () => 1)))),
    siblingHit: r4(mean(hits)),
    siblingChance: r4(mean(chance)),
    baseRate: r4(truePairs / pairs),
    f1NamingEveryPair: r4((2 * truePairs) / (pairs + truePairs)),
  };
}
