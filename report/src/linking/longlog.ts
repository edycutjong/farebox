/**
 * Weeks of log, simulated: the client's own clock and lane rules on a simulated time line, network delays drawn from the ones
 * recorded in the final runs, and the same attacker, trained again for each setting. Labelled "simulated" wherever it is shown.
 * node report/src/linking/longlog.ts    writes longlog.json. Whether the simulation is close enough: predict.ts.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { jitter, laneLife, ticks, TIMETABLE_MEAN_MS } from '@farebox/client/clock';
import type { Hex } from 'viem';
import { guess, pairs, train, type Pair, type View } from './attacker.ts';
import { seeded, shuffle, type Random } from './random.ts';
import { score, type Score, type Truth } from './score.ts';
import { makeTrace, sha256, TOKENS, type Trace } from './trace.ts';

const dir = fileURLToPath(new URL('../../../evidence/linking/', import.meta.url));
const DAY = 86_400_000;
const MIN = 60_000;
export interface Setting {
  days: number;
  client: 'always on' | '45 minutes a day';
  rule: 'own clock' | 'no clock';
}
export const SETTINGS: Setting[] = [1, 10, 30].flatMap((days) => [
  { days, client: 'always on', rule: 'own clock' },
  { days, client: '45 minutes a day', rule: 'own clock' },
  { days, client: 'always on', rule: 'no clock' },
]);
const CLOCK_MEAN = 30 * MIN;
const POPULATIONS = 20;

type Wallets = View['wallets'];
export interface Delays {
  wallet: readonly number[];
  timetable: readonly number[];
}

/** What the node would have after so many days. Built as the attacker's view directly: a log of millions of rows says the same. */
function simulate(trace: Trace, s: Setting, delays: Delays, random: Random): View {
  const end = s.days * DAY;
  const late = (from: readonly number[] = delays.wallet) => from[Math.floor(random() * from.length)]!;
  const wallets: Wallets = [];
  const lane0 = new Map<string, number[]>();
  let exit = 0;
  trace.customers.forEach((c, customer) => {
    const several = c.wallets.length > 1;
    // When the client runs.
    const on: [number, number][] = s.client === 'always on' ? [[0, end]] : Array.from({ length: s.days }, (_, d): [number, number] => {
      const from = d * DAY + random() * (DAY - 45 * MIN);
      return [from, from + 45 * MIN];
    });
    // The app is opened about twice an hour while the client runs, as often as the clock ticks.
    const opens = on.flatMap(([a, b]) => ticks(CLOCK_MEAN, a, b, random));
    const zero = several ? on.flatMap(([a, b]) => [a, ...ticks(TIMETABLE_MEAN_MS, a, b, random)]) : opens;
    lane0.set(`client ${customer}`, zero.map((t) => t + late(delays.timetable)).sort((x, y) => x - y));
    const orders = opens.map(() => shuffle(c.wallets, random));
    const rare = c.tokens.filter((t) => TOKENS.indexOf(t) >= 4);
    const keeper = new Map(rare.map((t) => [t, c.wallets[Math.floor(random() * c.wallets.length)]!]));
    for (const w of c.wallets) {
      const clocked = several && s.rule === 'own clock';
      const times = clocked
        ? on.flatMap(([a, b]) => ticks(CLOCK_MEAN, a, b, random))
        : opens.map((t, i) => t + jitter(orders[i]!.indexOf(w), random));
      const visits = times.map((t) => t + late()).sort((x, y) => x - y);
      // Lanes open when due and retire after a random life; each wallet has its own exits.
      const exits = new Map<string, number[]>();
      let dies = -1;
      let name = '';
      for (const t of visits) {
        if (t > dies) {
          name = `exit ${exit++}`;
          dies = t + laneLife(random);
          exits.set(name, []);
        }
        exits.get(name)!.push(t);
      }
      if (!visits.length) continue; // the client was off before this wallet's first turn: the node never saw it
      wallets.push({
        address: w,
        visits,
        exits,
        keys: new Set(),
        tokens: new Set(clocked ? [...TOKENS.slice(0, 4), ...rare.filter((t) => keeper.get(t) === w)] : c.tokens),
        habit: clocked ? 'batch' : String(c.habit),
        print: '',
        batched: clocked,
      });
    }
  });
  wallets.sort((x, y) => (x.address < y.address ? -1 : 1));
  const rarity = (pick: (w: Wallets[number]) => Iterable<string>) => {
    const n = new Map<string, number>();
    for (const w of wallets) for (const x of pick(w)) n.set(x, (n.get(x) ?? 0) + 1);
    return new Map([...n].map(([x, k]) => [x, Math.log(wallets.length / k)]));
  };
  return { wallets, lane0, start: 0, span: end, tokenRarity: rarity((w) => w.tokens), exitRarity: rarity((w) => w.exits.keys()) };
}
const truthOf = (t: Trace): Truth => new Map(t.customers.flatMap((c, i) => c.wallets.map((w): [Hex, number] => [w, i + 1])));

/** A month has millions of gaps in a few dozen kinds. One object for each kind keeps them in memory; the attacker sees the same. */
const kinds = new Map<string, Pair['bins'][number]>();
function compact(list: Pair[]): Pair[] {
  for (const p of list)
    p.bins = p.bins.map((b) => {
      const k = `${b[0]} ${b[1]}`;
      if (!kinds.has(k)) kinds.set(k, b);
      return kinds.get(k)!;
    });
  return list;
}

function runSetting(s: Setting, delays: Delays) {
  const name = `${s.days} ${s.client} ${s.rule}`;
  let unseen = 0;
  const see = (seed: string): { p: Pair[]; truth: Truth } => {
    const t = makeTrace(seed);
    const view = simulate(t, s, delays, seeded(`long ${name} ${seed}`));
    // Only wallets the node saw count, so a client that is mostly off gets no credit for silence.
    const seen = new Set(view.wallets.map((w) => w.address));
    const truth: Truth = new Map([...truthOf(t)].filter(([w]) => seen.has(w)));
    unseen += t.customers.reduce((n, c) => n + c.wallets.length, 0) - seen.size;
    return { p: compact(pairs(view)), truth };
  };
  const tune = Array.from({ length: 4 }, (_, i) => see(`tune-long-${i}`));
  unseen = 0;
  const model = train(tune.map(({ p, truth }) => ({ pairs: p, same: (a, b) => truth.get(a) === truth.get(b) })));
  // One population at a time: only the verdicts are kept.
  const g = Array.from({ length: POPULATIONS }, (_, i) => {
    const t = see(`long-${i}`);
    const verdicts = guess(t.p, model);
    if ([...verdicts.regression, ...verdicts.ratios].some((v) => !Number.isFinite(v.score))) throw new Error(`${name}: a verdict without a number`);
    return { g: verdicts, truth: t.truth };
  });
  const both = {
    regression: score(g.map((x) => ({ guesses: x.g.regression, truth: x.truth }))),
    ratios: score(g.map((x) => ({ guesses: x.g.ratios, truth: x.truth }))),
  };
  const strongest = both.ratios.f1 > both.regression.f1 ? 'ratios' : 'regression';
  return { ...s, strongest, walletsNeverSeen: `${unseen} of ${unseen + g.reduce((n, x) => n + x.truth.size, 0)}`, ...pick(both[strongest]) };
}
const pick = (x: Score) => ({ f1: x.f1, f1Interval: x.f1Interval, auc: x.auc, aucInterval: x.aucInterval, surePairsShare: x.surePairsShare, wholeCustomers: `${x.wholeCustomers} of ${x.customersWithSeveral}`, f1NamingEveryPair: x.f1NamingEveryPair });

/** Delays of the busy final runs, in order, so the result is the same on every machine. Before they exist: those of `tune`. */
function recordedDelays(finalsOnly = false): Delays {
  const of = (seeds: string[]) => seeds.map((s) => `${dir}${s}/run-tickets-own-clock.json`);
  const finals = of(['final-1', 'final-2', 'final-3']);
  const files = finals.every(existsSync) ? finals : finalsOnly ? [] : of(['tune']);
  const runs = files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as { delaysMs: number[]; timetableDelaysMs: number[] });
  const list = { wallet: runs.flatMap((r) => r.delaysMs), timetable: runs.flatMap((r) => r.timetableDelaysMs) };
  if (!list.wallet.length || !list.timetable.length) throw new Error('no recorded delays yet');
  return list;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv.indexOf('--setting');
  if (only > 0) {
    console.log(JSON.stringify(runSetting(SETTINGS[Number(process.argv[only + 1])]!, recordedDelays())));
  } else {
    const results: unknown[] = [];
    const queue = SETTINGS.map((_, i) => i).reverse(); // the long ones first
    const workers = Math.max(1, Math.min(6, availableParallelism() - 3));
    await Promise.all(
      Array.from({ length: workers }, async () => {
        for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
          const text = await new Promise<string>((resolve, reject) => {
            const child = fork(fileURLToPath(import.meta.url), ['--setting', String(i)], { silent: true, execArgv: [...process.execArgv, '--max-old-space-size=6000'] });
            let [o, e] = ['', ''];
            child.stdout!.on('data', (d) => (o += String(d)));
            child.stderr!.on('data', (d) => (e += String(d)));
            child.on('exit', (code) => (code === 0 ? resolve(o) : reject(new Error(e))));
          });
          results[i] = JSON.parse(text);
        }
      }),
    );
    const out = {
      what: 'Simulated from recorded delays. No network. The client code for clocks and lanes, the attacker of the measured test, trained again per setting.',
      populations: POPULATIONS,
      clockMeanMinutes: CLOCK_MEAN / MIN,
      delays: { count: recordedDelays().wallet.length, sha256: sha256(JSON.stringify(recordedDelays())) },
      settings: results,
    };
    writeFileSync(`${dir}longlog.json`, JSON.stringify(out, null, 1) + '\n');
    for (const r of results) console.log(JSON.stringify(r));
  }
}
export { simulate, truthOf, recordedDelays };
