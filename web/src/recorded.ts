/** The recorded runs: real logs of the node from the linking test, and the frozen attacker, run again in this tab. */
import { guess, pairs, view } from '../../report/src/linking/attacker.ts';
import { parseLog, type Tags } from '../../report/src/linking/log.ts';
import freeze from '../../evidence/linking/freeze.json' with { type: 'json' };
import scores from '../../evidence/linking/scores.json' with { type: 'json' };

export const STOPS = ['key-direct', 'key-mixnet', 'tickets-one-tunnel', 'tickets-own-clock'] as const;
export type Stop = (typeof STOPS)[number];
export { scores };

const files = import.meta.glob(['../../evidence/linking/final-1/node-log-*.jsonl', '../../evidence/linking/final-1/lane0-tags-*.jsonl', '../../evidence/linking/final-1/truth.csv'], { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
const file = (name: string) => files[`../../evidence/linking/final-1/${name}`]!();

export async function log(stop: Stop) {
  const rows = parseLog(await file(`node-log-${stop}.jsonl`));
  const tags: Tags = Object.fromEntries((await file(`lane0-tags-${stop}.jsonl`)).split('\n').filter(Boolean).map((l) => JSON.parse(l) as { ref: string; client: string }).map((t) => [t.ref, t.client]));
  return { rows, tags };
}
export async function truth(): Promise<Map<string, number>> {
  return new Map((await file('truth.csv')).split('\n').slice(1).filter(Boolean).map((l) => l.split(',')).map(([w, c]) => [w!, Number(c)]));
}

export interface Named {
  wallets: string[];
  pairs: { a: string; b: string; right: boolean }[];
  truePairs: number;
  right: number;
}
/** The attacker quoted for this stop, on trace 1 of 3, with the weights frozen before the run. */
export async function attack(stop: Stop): Promise<Named> {
  const { rows, tags } = await log(stop);
  const t = await truth();
  const seen = view(rows, tags);
  const strongest = scores.results.find((r) => r.mode === stop && r.hour === 'busy')!.strongest as 'regression' | 'ratios';
  const models = freeze.models as unknown as Record<string, Parameters<typeof guess>[1]>;
  const named = guess(pairs(seen), models[`${stop} busy`]!)[strongest]
    .filter((g) => g.named)
    .map((g) => ({ a: g.a, b: g.b, right: t.get(g.a) === t.get(g.b) }));
  const wallets = seen.wallets.map((w) => w.address as string).sort();
  let truePairs = 0;
  wallets.forEach((a, i) => wallets.slice(i + 1).forEach((b) => (truePairs += Number(t.get(a) === t.get(b)))));
  return { wallets, pairs: named, truePairs, right: named.filter((p) => p.right).length };
}
