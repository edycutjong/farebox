/**
 * The node operator, trying to say which wallets belong to one customer.
 *
 * It gets the whole log, knows the client's rules, has labelled training data, and is told which client each request without
 * a wallet came from. The last two are more than a real operator has. It never sees the truth of the log it attacks:
 * nothing in this file opens a file.
 *
 * (a) logistic regression on every feature; (b) sums of log-likelihood ratios, visit by visit. The higher F1 is quoted.
 */
import { decodeFunctionData, parseAbi, type Hex } from 'viem';
import type { Guess, LogRow, Tags } from './log.ts';

const ABI = parseAbi([
  'function balanceOf(address)',
  'function aggregate3((address target, bool allowFailure, bytes callData)[])',
]);

// ── what the log says about each wallet ──

export interface Wallet {
  address: Hex;
  /** Moments of activity; requests less than 3 s apart are one visit. */
  visits: number[];
  exits: Map<string, number[]>;
  keys: Set<string>;
  tokens: Set<string>;
  habit: string;
  print: string;
  batched: boolean;
}
export interface View {
  wallets: Wallet[];
  lane0: Map<string, number[]>;
  start: number;
  span: number;
  tokenRarity: Map<string, number>;
  exitRarity: Map<string, number>;
}

export function view(rows: LogRow[], tags: Tags): View {
  const wallets = new Map<Hex, Wallet & { times: number[]; first: string[] }>();
  const lane0 = new Map<string, number[]>();
  const sorted = [...rows].sort((x, y) => x.t_ms - y.t_ms || (x.ref < y.ref ? -1 : 1));
  for (const row of sorted) {
    let who: Hex | null = null;
    const tokens: string[] = [];
    const readData = (to: string, data: Hex) => {
      const d = decodeFunctionData({ abi: ABI, data });
      if (d.functionName === 'balanceOf') {
        who = d.args[0].toLowerCase() as Hex;
        tokens.push(to.toLowerCase());
      } else for (const c of d.args[0]) readData(c.target, c.callData);
    };
    for (const c of row.calls) {
      const p = c.params[0];
      if (c.method === 'eth_getBalance' || c.method === 'eth_getTransactionCount') who = (p as string).toLowerCase() as Hex;
      if (c.method === 'eth_call') readData((p as { to: string }).to, (p as { data: Hex }).data);
    }
    if (who === null) {
      const tag = tags[row.ref] ?? (row.api_key !== null ? `key ${row.api_key}` : `exit ${row.src_ip}`);
      lane0.set(tag, [...(lane0.get(tag) ?? []), row.t_ms]);
      continue;
    }
    let w = wallets.get(who);
    if (!w) {
      const empty = { visits: [], exits: new Map(), keys: new Set<string>(), tokens: new Set<string>(), habit: '', print: '', batched: false };
      wallets.set(who, (w = { address: who, times: [], first: [], ...empty }));
    }
    w.times.push(row.t_ms);
    w.exits.set(row.src_ip, [...(w.exits.get(row.src_ip) ?? []), row.t_ms]);
    if (row.api_key !== null) w.keys.add(row.api_key);
    tokens.forEach((t) => w.tokens.add(t));
    w.first.push(row.calls.length > 1 ? 'batch' : row.calls[0]!.method);
    w.batched ||= row.calls.length > 1;
    w.print = [row.ja4, row.headers['user-agent'], Object.keys(row.headers).sort().join()].join('|');
  }
  const list = [...wallets.values()].sort((x, y) => (x.address < y.address ? -1 : 1));
  for (const w of list) {
    let last = -Infinity;
    for (const t of w.times) {
      if (t - last > 3000) w.visits.push(t);
      last = t;
    }
    w.habit = w.first.slice(0, 3).join();
  }
  const rarity = (pick: (w: Wallet) => Iterable<string>) => {
    const n = new Map<string, number>();
    for (const w of list) for (const x of pick(w)) n.set(x, (n.get(x) ?? 0) + 1);
    return new Map([...n].map(([x, k]) => [x, Math.log(list.length / k)]));
  };
  const start = sorted[0]?.t_ms ?? 0;
  return {
    wallets: list,
    lane0,
    start,
    span: Math.max(1, (sorted.at(-1)?.t_ms ?? 0) - start),
    tokenRarity: rarity((w) => w.tokens),
    exitRarity: rarity((w) => w.exits.keys()),
  };
}

// ── evidence about a pair ──

/** For each time in `a`, the distance to the nearest time in `b`. Both sorted. */
export function nearest(a: readonly number[], b: readonly number[]): number[] {
  let j = 0;
  return a.map((t) => {
    while (j + 1 < b.length && Math.abs(b[j + 1]! - t) <= Math.abs(b[j]! - t)) j++;
    return b.length ? Math.abs(b[j]! - t) : Infinity;
  });
}
/** Meetings within `w` ms, against the number expected if the two had nothing to do with each other. */
function excess(gaps: readonly number[], w: number, others: number, span: number): number {
  const p = 1 - Math.exp((-2 * w * others) / span);
  const expected = gaps.length * p;
  return (gaps.filter((g) => g <= w).length - expected) / Math.sqrt(expected * (1 - p) + 0.5);
}

export const FEATURES = [
  'same key', 'shared exits, rare ones count more', 'on one exit within 30 s', 'together within 2 s', 'together within 10 s',
  'together within 30 s', 'near one lane 0', 'exits change together', 'shared tokens, rare ones count more', 'both on a clock',
  'one on a clock, one not', 'same hours', 'same habit', 'same fingerprint',
] as const; // prettier-ignore
const GAP_EDGES = [1000, 2000, 4000, 8000, 16_000, 32_000, 120_000, 600_000, 3_600_000];
const bin = (x: number, edges: readonly number[]) => edges.filter((e) => x > e).length;

export interface Pair {
  a: Hex;
  b: Hex;
  x: number[];
  /** Named pieces of evidence for (b), each with a bin; the visit gaps come many at a time. */
  bins: [string, number][];
}

export function pairs(v: View): Pair[] {
  const near0 = v.wallets.map((w) => [...v.lane0.values()].map((times) => excess(nearest(w.visits, times), 2000, times.length, v.span)));
  const hours = Math.ceil(v.span / 3_600_000);
  const active = v.wallets.map((w) => {
    const h = new Float64Array(hours);
    for (const t of w.visits) h[Math.min(hours - 1, Math.floor((t - v.start) / 3_600_000))] = 1;
    return h;
  });
  const changes = v.wallets.map((w) => [...w.exits.values()].flatMap((t) => [t[0]!, t.at(-1)!]).sort((x, y) => x - y));
  const out: Pair[] = [];
  v.wallets.forEach((a, i) =>
    v.wallets.slice(i + 1).forEach((b, k) => {
      const j = i + 1 + k;
      const gapsA = nearest(a.visits, b.visits);
      const gapsB = nearest(b.visits, a.visits);
      const together = (w: number) => (excess(gapsA, w, b.visits.length, v.span) + excess(gapsB, w, a.visits.length, v.span)) / 2;
      const shared = [...a.exits.keys()].filter((e) => b.exits.has(e));
      const sameTime = shared.some((e) => Math.min(...nearestSorted(a.exits.get(e)!, b.exits.get(e)!)) <= 30_000);
      const exits = shared.reduce((s, e) => s + v.exitRarity.get(e)!, 0) / Math.sqrt(a.exits.size * b.exits.size);
      const tokens = [...a.tokens].filter((t) => b.tokens.has(t)).reduce((s, t) => s + v.tokenRarity.get(t)!, 0);
      const lane0 = near0[i]!.reduce((best, z, c) => Math.max(best, Math.min(z, near0[j]![c]!)), -3);
      const moved = v.span > 3_600_000 ? excess(nearest(changes[i]!, changes[j]!), 60_000, changes[j]!.length, v.span) : 0;
      const sameHours = hours >= 6 ? correlation(active[i]!, active[j]!) : 0;
      const key = a.keys.size === 0 || b.keys.size === 0 ? 1 : [...a.keys].some((x) => b.keys.has(x)) ? 2 : 0;
      const clocks = Number(a.batched) + Number(b.batched);
      const sameHabit = Number(a.habit === b.habit);
      out.push({
        a: a.address,
        b: b.address,
        x: [
          Number(key === 2), exits, Number(sameTime), together(2000), together(10_000), together(30_000), lane0, moved, tokens,
          Number(clocks === 2), Number(clocks === 1), sameHours, sameHabit, Number(a.print === b.print),
        ], // prettier-ignore
        bins: [
          ...[...gapsA, ...gapsB].map((g): [string, number] => ['gap', bin(g, GAP_EDGES)]),
          ['key', key],
          ['exits', bin(exits, [0, 0.5, 1, 1.5, 2])],
          ['same exit at once', Number(sameTime)],
          ['lane 0', bin(lane0, [-1, 0, 1, 2, 3, 5])],
          ['exits move', bin(moved, [-1, 0, 1, 2, 4])],
          ['tokens', bin(tokens, [0, 0.5, 1, 1.5, 2, 3])],
          ['clocks', clocks],
          ['hours', bin(sameHours, [-0.05, 0.05, 0.1, 0.2, 0.4])],
          ['habit', sameHabit],
        ],
      });
    }),
  );
  return out;
}
const nearestSorted = (a: number[], b: number[]) => nearest(a, b);
function correlation(a: Float64Array, b: Float64Array): number {
  const n = a.length;
  let [sa, sb, ab] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    sa += a[i]!;
    sb += b[i]!;
    ab += a[i]! * b[i]!;
  }
  const v = sa * (n - sa) * sb * (n - sb);
  return v === 0 ? 0 : (n * ab - sa * sb) / Math.sqrt(v);
}

// ── learning ──

export interface Regression {
  mean: number[];
  sd: number[];
  weights: number[];
  bias: number;
  threshold: number;
}
export interface Ratios {
  table: Record<string, number[]>;
  threshold: number;
}
export interface Trained {
  regression: Regression;
  ratios: Ratios;
}
const round = (x: number) => Number(x.toPrecision(8)); // the same on every machine once written down

/** Newton steps on the logistic loss with an L2 penalty of 1 on standardised features. */
function fitRegression(data: readonly Pair[], y: readonly boolean[]): Omit<Regression, 'threshold'> {
  const d = FEATURES.length;
  const mean = Array.from({ length: d }, (_, k) => data.reduce((s, p) => s + p.x[k]!, 0) / data.length);
  const sd = mean.map((m, k) => Math.sqrt(data.reduce((s, p) => s + (p.x[k]! - m) ** 2, 0) / data.length) || 1);
  const X = data.map((p) => [...p.x.map((v, k) => (v - mean[k]!) / sd[k]!), 1]);
  let w = Array<number>(d + 1).fill(0);
  for (let step = 0; step < 30; step++) {
    const g = w.map((v, k) => (k < d ? v : 0));
    const H = w.map((_, k) => w.map((_, l) => (k === l && k < d ? 1 : k === l ? 1e-6 : 0)));
    X.forEach((row, i) => {
      const p = 1 / (1 + Math.exp(-row.reduce((s, v, k) => s + v * w[k]!, 0)));
      const h = p * (1 - p);
      for (let k = 0; k <= d; k++) {
        g[k]! += row[k]! * (p - Number(y[i]));
        for (let l = 0; l <= d; l++) H[k]![l]! += h * row[k]! * row[l]!;
      }
    });
    const delta = solve(H, g);
    w = w.map((v, k) => v - delta[k]!);
    if (Math.max(...delta.map(Math.abs)) < 1e-9) break;
  }
  return { mean: mean.map(round), sd: sd.map(round), weights: w.slice(0, d).map(round), bias: round(w[d]!) };
}
function solve(A: number[][], b: number[]): number[] {
  const M = A.map((r, i) => [...r, b[i]!]);
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((r, i) => r[n]! / r[i]!);
}

function fitRatios(data: readonly Pair[], y: readonly boolean[]): Omit<Ratios, 'threshold'> {
  const count: Record<string, [number[], number[]]> = {};
  data.forEach((p, i) => {
    for (const [name, b] of p.bins) {
      const c = (count[name] ??= [Array<number>(GAP_EDGES.length + 1).fill(0), Array<number>(GAP_EDGES.length + 1).fill(0)]);
      c[y[i] ? 1 : 0][b]!++;
    }
  });
  const table: Record<string, number[]> = {};
  for (const [name, [no, yes]] of Object.entries(count)) {
    const [n, m] = [no, yes].map((c) => c.reduce((s, v) => s + v, 0)) as [number, number];
    table[name] = yes.map((v, b) => round(Math.log((v + 0.5) / (m + 5) / ((no[b]! + 0.5) / (n + 5)))));
  }
  return { table };
}

export const scoreRegression = (m: Omit<Regression, 'threshold'>, p: Pair) =>
  p.x.reduce((s, v, k) => s + ((v - m.mean[k]!) / m.sd[k]!) * m.weights[k]!, m.bias);
export const scoreRatios = (m: Omit<Ratios, 'threshold'>, p: Pair) => p.bins.reduce((s, [name, b]) => s + (m.table[name]?.[b] ?? 0), 0);

/** The threshold with the best F1 on the training data. Naming every pair is one of the choices. */
export function bestThreshold(scores: readonly number[], y: readonly boolean[]): number {
  const order = scores.map((s, i) => [s, y[i]!] as const).sort((a, b) => b[0] - a[0]);
  const positives = y.filter(Boolean).length;
  let [tp, best, at] = [0, -1, Infinity];
  order.forEach(([s, yes], i) => {
    if (yes) tp++;
    if (i + 1 < order.length && order[i + 1]![0] === s) return;
    const f1 = (2 * tp) / (i + 1 + positives);
    if (f1 > best) [best, at] = [f1, i + 1 < order.length ? (s + order[i + 1]![0]) / 2 : -1e9];
  });
  return round(at);
}

export function train(sets: readonly { pairs: Pair[]; same: (a: Hex, b: Hex) => boolean }[]): Trained {
  const data = sets.flatMap((s) => s.pairs);
  const y = sets.flatMap((s) => s.pairs.map((p) => s.same(p.a, p.b)));
  const r = fitRegression(data, y);
  const l = fitRatios(data, y);
  return {
    regression: { ...r, threshold: bestThreshold(data.map((p) => scoreRegression(r, p)), y) },
    ratios: { ...l, threshold: bestThreshold(data.map((p) => scoreRatios(l, p)), y) },
  };
}

export function guess(ps: readonly Pair[], m: Trained): { regression: Guess[]; ratios: Guess[] } {
  const verdict = (score: (p: Pair) => number, threshold: number) =>
    ps.map((p) => ({ a: p.a, b: p.b, score: score(p), named: score(p) > threshold }));
  return {
    regression: verdict((p) => scoreRegression(m.regression, p), m.regression.threshold),
    ratios: verdict((p) => scoreRatios(m.ratios, p), m.ratios.threshold),
  };
}
