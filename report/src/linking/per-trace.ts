/**
 * node report/src/linking/per-trace.ts
 * The final runs one trace at a time, scored by the frozen attacker. Writes evidence/linking/per-trace.json.
 * The front page and docs/broll.gif show trace 1 only, so this file says how trace 1 compares with the others.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { guess, pairs, view, type Trained } from './attacker.ts';
import { parseLog, type Tags } from './log.ts';
import { parseTruth } from './score.ts';

const dir = fileURLToPath(new URL('../../../evidence/linking/', import.meta.url));
const read = (name: string) => readFileSync(dir + name, 'utf8');
type Counts = { named: number; right: number; truePairs: number };
const scores = JSON.parse(read('scores.json')) as { results: { mode: string; hour: string; runs: string[]; strongest: 'regression' | 'ratios'; regression: Counts; ratios: Counts }[] };
const models = (JSON.parse(read('freeze.json')) as { models: Record<string, Trained> }).models;

const modes = scores.results
  .filter((r) => r.mode !== 'no-credential')
  .map((r) => {
    const traces = r.runs.map((seed) => {
      const tags = Object.fromEntries(read(`${seed}/lane0-tags-${r.mode}.jsonl`).split('\n').filter(Boolean).map((l) => JSON.parse(l) as { ref: string; client: string }).map((t) => [t.ref, t.client])) as Tags; // prettier-ignore
      const truth = parseTruth(read(`${seed}/truth.csv`));
      const all = pairs(view(parseLog(read(`${seed}/node-log-${r.mode}.jsonl`)), tags));
      const same = (p: { a: string; b: string }) => truth.get(p.a as never) === truth.get(p.b as never);
      const named = guess(all, models[`${r.mode} ${r.hour}`]!)[r.strongest].filter((g) => g.named);
      return { trace: seed, named: named.length, right: named.filter(same).length, truePairs: all.filter(same).length };
    });
    const total = r[r.strongest];
    for (const k of ['named', 'right', 'truePairs'] as const) if (traces.reduce((n, t) => n + t[k], 0) !== total[k]) throw new Error(`${r.mode} ${r.hour}: the traces do not add up to scores.json (${k})`);
    return { mode: r.mode, hour: r.hour, attacker: r.strongest, traces };
  });
writeFileSync(`${dir}per-trace.json`, JSON.stringify({ note: 'Each final run alone, frozen attacker, same strongest attacker as in scores.json. The sums are checked against scores.json.', modes }, null, 1) + '\n');
for (const m of modes) console.log(m.mode, m.hour, m.traces.map((t) => `${t.named} named, ${t.right} right of ${t.truePairs}`).join(' | '));
