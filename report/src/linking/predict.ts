/**
 * Is the simulation behind the long log close to the real thing? It is fitted on the busy runs only (their recorded delays) and says
 * what the quiet runs will show BEFORE they are run. Afterwards the two are put side by side.
 * node report/src/linking/predict.ts --write     prediction.json, before the quiet runs
 * node report/src/linking/predict.ts             prediction-check.json, after them
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { guess, pairs, view, type Trained, type View } from './attacker.ts';
import { parseLog, type LogRow, type Tags } from './log.ts';
import { recordedDelays, type Delays } from './longlog.ts';
import { plan, type Mode } from './plan.ts';
import { seeded } from './random.ts';
import { parseTruth, score, type Truth } from './score.ts';
import { makeTrace, sha256 } from './trace.ts';

const dir = fileURLToPath(new URL('../../../evidence/linking/', import.meta.url));
const read = (f: string) => readFileSync(dir + f, 'utf8');
export const QUIET_MODES = ['tickets-own-lanes', 'tickets-own-clock'] as const satisfies readonly Mode[];
const RUNS = 6;
const REPEATS = 20;
const model = (mode: Mode) => (JSON.parse(read('freeze.json')) as { models: Record<string, Trained> }).models[`${mode} quiet`]!;

/** How long after a visit of one wallet its sibling is seen: over all true pairs and visits, the nearest visit of the other. */
function gaps(v: View, truth: Truth): number[] {
  const out: number[] = [];
  for (const a of v.wallets)
    for (const b of v.wallets) if (a !== b && truth.get(a.address) === truth.get(b.address)) out.push(...a.visits.map((t) => Math.min(...b.visits.map((u) => Math.abs(t - u)))));
  return out;
}
const median = (l: number[]) => [...l].sort((x, y) => x - y)[l.length >> 1]!;
const round = (x: number) => Math.round(x * 1000) / 1000;

/** The log a quiet run would leave: the client's own plan for it, each request late by one of the recorded delays. */
async function imagine(seed: string, mode: Mode, delays: Delays): Promise<{ v: View; truth: Truth }> {
  const trace = makeTrace(seed);
  const random = seeded(`predict ${seed} ${mode}`);
  const tags: Tags = {};
  const { leaving } = await plan(trace, mode);
  const rows = leaving.map((l, i): LogRow => {
    const ref = `r${i}`;
    const from = l.calls.length ? delays.wallet : delays.timetable;
    if (!l.calls.length) tags[ref] = `client ${l.customer}`;
    return {
      ref,
      t_ms: l.t + from[Math.floor(random() * from.length)]!,
      src_ip: `exit ${l.tunnel}`,
      is_exit: true,
      country: null,
      as_number: null,
      ja4: null,
      headers: {},
      body_bytes: 0,
      chain: 97,
      method: l.calls.map((c) => c.method).join() || 'head',
      calls: l.calls.map((c) => ({ id: 0, method: c.method, params: [...(c.params as unknown[])] })),
      auth: l.calls.length ? 'ticket' : 'none',
      api_key: null,
      ticket_epoch: null,
      ticket_serial: null,
      ticket_sig: null,
      status: 200,
      upstream_ms: null,
    };
  });
  const truth: Truth = new Map(trace.customers.flatMap((c, i) => c.wallets.map((w) => [w, i + 1] as const)));
  return { v: view(rows, tags), truth };
}

function judge(sets: { v: View; truth: Truth }[], mode: Mode) {
  const g = sets.map((s) => ({ g: guess(pairs(s.v), model(mode)), truth: s.truth }));
  const both = {
    regression: score(g.map((x) => ({ guesses: x.g.regression, truth: x.truth }))),
    ratios: score(g.map((x) => ({ guesses: x.g.ratios, truth: x.truth }))),
  };
  const of = (s: (typeof both)['ratios']) => ({ f1: round(s.f1), f1Interval: s.f1Interval.map(round), auc: round(s.auc), aucInterval: s.aucInterval.map(round) });
  return { regression: of(both.regression), ratios: of(both.ratios), medianGapMs: median(sets.flatMap((s) => gaps(s.v, s.truth))) };
}

if (process.argv.includes('--write')) {
  if (existsSync(`${dir}quiet-1/run-tickets-own-clock.json`)) throw new Error('the quiet runs exist already: a prediction now would be none');
  const delays = recordedDelays(true);
  const modes: Record<string, unknown> = {};
  for (const mode of QUIET_MODES) {
    const sets = await Promise.all(Array.from({ length: RUNS * REPEATS }, (_, i) => imagine(`quiet-imagined-${i + 1}`, mode, delays)));
    modes[mode] = judge(sets, mode);
  }
  const out = {
    what: 'Written before the quiet runs. Simulated: the client code, delays of the busy final runs, the frozen attacker.',
    at: new Date().toISOString(),
    fittedOn: ['final-1', 'final-2', 'final-3'],
    delays: { count: delays.wallet.length, sha256: sha256(JSON.stringify(delays)) },
    simulatedRuns: RUNS * REPEATS,
    modes,
  };
  writeFileSync(`${dir}prediction.json`, JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify(modes, null, 1));
} else {
  const said = JSON.parse(read('prediction.json')) as { modes: Record<string, ReturnType<typeof judge>> };
  const result = Object.fromEntries(
    QUIET_MODES.map((mode) => {
      const sets = Array.from({ length: RUNS }, (_, i) => {
        const at = `quiet-${i + 1}/`;
        const tags = Object.fromEntries(read(`${at}lane0-tags-${mode}.jsonl`).split('\n').filter(Boolean).map((l) => JSON.parse(l) as { ref: string; client: string }).map((t) => [t.ref, t.client])); // prettier-ignore
        return { v: view(parseLog(read(`${at}node-log-${mode}.jsonl`)), tags), truth: parseTruth(read(`${at}truth.csv`)) };
      });
      const measured = judge(sets, mode);
      const predicted = said.modes[mode]!;
      const inside = (x: number, [lo, hi]: number[]) => x >= lo! && x <= hi!;
      const checks = {
        f1: (['regression', 'ratios'] as const).every((k) => inside(predicted[k].f1, measured[k].f1Interval)),
        auc: (['regression', 'ratios'] as const).every((k) => inside(predicted[k].auc, measured[k].aucInterval)),
        medianGap: Math.abs(predicted.medianGapMs / measured.medianGapMs - 1) < 0.2,
      };
      return [mode, { predicted, measured, checks, closeEnough: Object.values(checks).every(Boolean) }];
    }),
  );
  const closeEnough = Object.values(result).every((r) => (r as { closeEnough: boolean }).closeEnough);
  writeFileSync(`${dir}prediction-check.json`, JSON.stringify({ closeEnough, sentence: closeEnough ? null : 'this simulation missed our own check', modes: result }, null, 1) + '\n');
  console.log(JSON.stringify({ closeEnough, result }, null, 1));
}
