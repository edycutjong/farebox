/**
 * npm run attack                                    every mode, both attackers; writes scores.json
 * npm run attack -- --mode tickets-own-clock        one mode, printed
 * npm run attack -- --attacker ./yours.mjs          your own attacker on our raw logs
 * npm run attack -- --freeze                        trains on `tune` and writes freeze.json (done once, before the final runs)
 *
 * Your attacker is a module whose default export takes (rows, tags) and returns [{ a, b, score, named }] over wallet pairs.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { guess, pairs, train, view, type Trained } from './attacker.ts';
import { parseLog, type Attack, type Guess, type LogRow, type Tags } from './log.ts';
import type { Mode } from './plan.ts';
import { guessWithRules, trainWithRules, type Marked } from './rules-attacker.ts';
import { parseTruth, score, type Score } from './score.ts';
import { makeTrace, sha256, truthCsv } from './trace.ts';

const dir = fileURLToPath(new URL('../../../evidence/linking/', import.meta.url));
const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
export const BUSY = ['final-1', 'final-2', 'final-3'];
export const QUIET = ['quiet-1', 'quiet-2', 'quiet-3', 'quiet-4', 'quiet-5', 'quiet-6'];
type RowMode = Mode | 'no-credential';
const ROWS: { mode: RowMode; hour: 'busy' | 'quiet' }[] = [
  { mode: 'key-direct', hour: 'busy' },
  { mode: 'key-mixnet', hour: 'busy' },
  { mode: 'tickets-one-tunnel', hour: 'busy' },
  { mode: 'tickets-own-lanes', hour: 'busy' },
  { mode: 'tickets-own-clock', hour: 'busy' },
  { mode: 'no-credential', hour: 'busy' },
  { mode: 'tickets-own-lanes', hour: 'quiet' },
  { mode: 'tickets-own-clock', hour: 'quiet' },
];
const LABEL = {
  busy: 'In this test 5 exits carried all 48 wallets, and the client never switched off.',
  quiet: 'In this test 5 exits carried all 14 wallets, and the client never switched off.',
};

const QUIET_TUNE = ['quiet-tune-1', 'quiet-tune-2', 'quiet-tune-3'];
/** Labelled logs to learn from. Where little is left to see, one trace teaches mostly noise, so the attacker gets three. */
const tuneOf = (mode: RowMode, hour: 'busy' | 'quiet') => (hour === 'quiet' ? QUIET_TUNE : mode === 'tickets-own-clock' || mode === 'no-credential' ? ['tune', 'tune-2', 'tune-3'] : ['tune']);

function load(seed: string, mode: RowMode, sub = ''): { rows: LogRow[]; tags: Tags } {
  // What a keyless public node would have seen from the same client: the same log without its ticket fields.
  const file = mode === 'no-credential' ? 'tickets-own-clock' : mode;
  let rows = parseLog(readFileSync(`${dir}${seed}/${sub}node-log-${file}.jsonl`, 'utf8'));
  if (mode === 'no-credential') rows = rows.map((r) => ({ ...r, auth: 'none', ticket_epoch: null, ticket_serial: null, ticket_sig: null }));
  const tags = Object.fromEntries(
    readFileSync(`${dir}${seed}/${sub}lane0-tags-${file}.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { ref: string; client: string }).map((t) => [t.ref, t.client]),
  ); // prettier-ignore
  return { rows, tags };
}
const truth = (seed: string) => parseTruth(readFileSync(`${dir}${seed}/truth.csv`, 'utf8'));
const has = (seed: string, mode: RowMode) => existsSync(`${dir}${seed}/node-log-${mode === 'no-credential' ? 'tickets-own-clock' : mode}.jsonl`);
const see = (seed: string, mode: RowMode, sub = '') => {
  const { rows, tags } = load(seed, mode, sub);
  return pairs(view(rows, tags));
};

/** No time, no tokens, no training: names every pair of wallets that are both on a clock and never shared an exit. Not part of the verdict. */
function rulesOnly(seeds: string[], mode: RowMode) {
  let [named, right, all] = [0, 0, 0];
  for (const seed of seeds) {
    const { rows, tags } = load(seed, mode);
    const t = truth(seed);
    const w = view(rows, tags).wallets;
    w.forEach((a, i) =>
      w.slice(i + 1).forEach((b) => {
        const same = t.get(a.address) === t.get(b.address);
        all += Number(same);
        if (!a.batched || !b.batched || [...a.exits.keys()].some((e) => b.exits.has(e))) return;
        named++;
        right += Number(same);
      }),
    );
  }
  return { named, right, f1: (2 * right) / (named + all) };
}

const mark = (seed: string, mode: RowMode): Marked[] => {
  const { rows, tags } = load(seed, mode);
  const v = view(rows, tags);
  const by = new Map(v.wallets.map((w) => [w.address, w]));
  return pairs(v).map((pair) => {
    const [a, b] = [by.get(pair.a)!, by.get(pair.b)!];
    return { pair, possible: a.batched && b.batched && ![...a.exits.keys()].some((e) => b.exits.has(e)) };
  });
};
/** The attacker added after the freeze, on farebox's own mode. Trained on the tuning logs, scored on the final ones. */
function afterTheFreeze(seed: string) {
  return (['busy', 'quiet'] as const).map((hour) => {
    const mode = 'tickets-own-clock';
    const model = trainWithRules(tuneOf(mode, hour).map((s) => ({ marked: mark(s, mode), same: ((t) => (a, b) => t.get(a) === t.get(b))(truth(s)) })));
    const g = (hour === 'busy' ? BUSY : QUIET).map((s) => ({ g: guessWithRules(mark(s, mode), model), truth: truth(s) }));
    const of = (which: 'regression' | 'ratios') => score(g.map((x) => ({ guesses: x.g[which], truth: x.truth })), seed);
    const [regression, ratios] = [of('regression'), of('ratios')];
    return { mode, hour, strongest: ratios.f1 > regression.f1 || (ratios.f1 === regression.f1 && ratios.auc > regression.auc) ? ('ratios' as const) : ('regression' as const), regression, ratios };
  });
}

export interface Freeze {
  frozen: string;
  attackerSha256: string;
  bootstrapSeed: string;
  truthSha256: Record<string, string>;
  models: Record<string, Trained>;
}
const CODE = ['attacker.ts', 'score.ts', 'random.ts'];
const codeHash = () => sha256(CODE.map(src).join('\n'));

function trainRow(mode: RowMode, hour: 'busy' | 'quiet'): Trained {
  return train(
    tuneOf(mode, hour).map((seed) => {
      const t = truth(seed);
      return { pairs: see(seed, mode), same: (a, b) => t.get(a) === t.get(b) };
    }),
  );
}

const { values } = parseArgs({ options: { mode: { type: 'string' }, attacker: { type: 'string' }, freeze: { type: 'boolean', default: false }, tune: { type: 'boolean', default: false } } });
const table = (name: string, s: Score) =>
  console.log(
    `${name.padEnd(38)} named ${String(s.named).padStart(4)}, right ${String(s.right).padStart(3)} of ${s.truePairs}  F1 ${s.f1.toFixed(2)} [${s.f1Interval.map((x) => x.toFixed(2)).join(', ')}]  AUC ${s.auc.toFixed(2)} [${s.aucInterval.map((x) => x.toFixed(2)).join(', ')}]  sure ${s.surePairs}  whole customers ${s.wholeCustomers}/${s.customersWithSeveral}  (naming every pair: F1 ${s.f1NamingEveryPair.toFixed(2)})`,
  );

if (values.freeze) {
  const models = Object.fromEntries(ROWS.map(({ mode, hour }) => [`${mode} ${hour}`, trainRow(mode, hour)]));
  const seeds = ['tune', 'tune-2', 'tune-3', ...QUIET_TUNE, ...BUSY, ...QUIET];
  const freeze: Freeze = {
    frozen: 'Attacker code, weights, thresholds and truth hashes, written before any final run.',
    attackerSha256: codeHash(),
    bootstrapSeed: 'farebox bootstrap',
    truthSha256: Object.fromEntries(seeds.map((s) => [s, sha256(truthCsv(makeTrace(s)))])),
    models,
  };
  writeFileSync(`${dir}freeze.json`, JSON.stringify(freeze, null, 1) + '\n');
  console.log('frozen', freeze.attackerSha256);
} else if (values.tune) {
  // Training score, optimistic by construction. For looking at the client on `tune`, never quoted.
  for (const { mode, hour } of ROWS) {
    const seeds = tuneOf(mode, hour);
    if (!seeds.every((s) => has(s, mode))) continue;
    const m = trainRow(mode, hour);
    const g = seeds.map((s) => ({ g: guess(see(s, mode), m), truth: truth(s) }));
    for (const which of ['regression', 'ratios'] as const) table(`${mode} ${hour} ${which}`, score(g.map((x) => ({ guesses: x.g[which], truth: x.truth }))));
  }
} else {
  const rows = ROWS.filter((r) => !values.mode || r.mode === values.mode);
  if (!rows.length) throw new Error(`no such mode: ${values.mode}`);
  if (values.attacker) {
    const attack = ((await import(pathToFileURL(resolve(process.env.INIT_CWD ?? '.', values.attacker)).href)) as { default: Attack }).default;
    for (const { mode, hour } of rows) {
      const sets: { guesses: Guess[]; truth: ReturnType<typeof truth> }[] = [];
      for (const seed of hour === 'busy' ? BUSY : QUIET) {
        const { rows: log, tags } = load(seed, mode);
        sets.push({ guesses: await attack(log, tags), truth: truth(seed) });
      }
      table(`${mode} (${hour}), yours`, score(sets));
    }
  } else {
    const freeze = JSON.parse(readFileSync(`${dir}freeze.json`, 'utf8')) as Freeze;
    if (freeze.attackerSha256 !== codeHash()) throw new Error('the attacker is not the frozen one');
    const results = rows.map(({ mode, hour }) => {
      const seeds = hour === 'busy' ? BUSY : QUIET;
      const model = freeze.models[`${mode} ${hour}`]!;
      const of = (list: [string, string][]) => {
        const g = list.map(([seed, sub]) => {
          if (sha256(readFileSync(`${dir}${seed}/truth.csv`, 'utf8')) !== freeze.truthSha256[seed]) throw new Error(`the truth of ${seed} is not the hashed one`);
          return { g: guess(see(seed, mode, sub), model), truth: truth(seed) };
        });
        const s = { regression: score(g.map((x) => ({ guesses: x.g.regression, truth: x.truth })), freeze.bootstrapSeed), ratios: score(g.map((x) => ({ guesses: x.g.ratios, truth: x.truth })), freeze.bootstrapSeed) };
        // The stronger attacker is the one with the higher F1; at a tie, the one that ranks better.
        const strongest = s.ratios.f1 > s.regression.f1 || (s.ratios.f1 === s.regression.f1 && s.ratios.auc > s.regression.auc) ? 'ratios' : 'regression';
        return { strongest, ...s };
      };
      const file = mode === 'no-credential' ? 'tickets-own-clock' : mode;
      const otherRuns = seeds.flatMap((seed) =>
        readdirSync(`${dir}${seed}`)
          .filter((d) => /^(again|incomplete|late)-/.test(d) && existsSync(`${dir}${seed}/${d}/node-log-${file}.jsonl`))
          .map((d) => ({ run: `${seed}/${d}`, ...of([[seed, `${d}/`]]) })),
      );
      const clocked = mode === 'tickets-own-clock' || mode === 'no-credential';
      const delays = seeds.flatMap((seed) => (JSON.parse(readFileSync(`${dir}${seed}/run-${file}.json`, 'utf8')) as { delaysMs: number[] }).delaysMs).sort((a, b) => a - b);
      return { mode, hour, delays: { medianMs: delays[delays.length >> 1], p95Ms: delays[Math.floor(delays.length * 0.95)] }, label: clocked ? LABEL[hour] : null, runs: seeds, ...(mode === 'tickets-own-clock' ? { rulesOnly: rulesOnly(seeds, mode) } : {}), ...of(seeds.map((s) => [s, ''])), otherRuns };
    });
    for (const r of results) for (const which of ['regression', 'ratios'] as const) table(`${r.mode} ${r.hour} ${which}${r.strongest === which ? ' *' : ''}`, r[which]);
    if (!values.mode) writeFileSync(`${dir}scores.json`, JSON.stringify({ attackerSha256: freeze.attackerSha256, bootstrapSeed: freeze.bootstrapSeed, command: 'npm run attack', results }, null, 1) + '\n');
    if (!values.mode) {
      const added = afterTheFreeze(freeze.bootstrapSeed);
      for (const r of added) for (const which of ['regression', 'ratios'] as const) table(`added later: ${r.hour} ${which}${r.strongest === which ? ' *' : ''}`, r[which]);
      writeFileSync(`${dir}rules-attacker.json`, JSON.stringify({ what: 'An attacker added after the freeze: the two rules of our client that anybody can read, plus times, tokens and habits. Trained on the tuning logs only, scored on the final logs. Written with the final results known.', command: 'npm run attack', results: added }, null, 1) + '\n');
    }
  }
}
