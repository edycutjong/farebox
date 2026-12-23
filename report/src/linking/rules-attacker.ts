/**
 * A third attacker, written AFTER the freeze and after we had seen the final results, so it is no blind test. It exists because the
 * frozen two do not use what anybody can read in our client's source: with farebox, two wallets of one person never share an exit,
 * and only people with several wallets are on a clock. This one drops every pair that breaks a rule and learns from the rest.
 * Its weights and thresholds come from the tuning logs only.
 */
import { bestThreshold, scoreRatios, scoreRegression, train, type Pair, type Trained } from './attacker.ts';
import type { Guess } from './log.ts';
import type { Hex } from 'viem';

export interface Marked {
  pair: Pair;
  /** Both on a clock, and never on one exit. */
  possible: boolean;
}
type Same = (a: Hex, b: Hex) => boolean;
const OUT = -1e6;

export function trainWithRules(sets: readonly { marked: Marked[]; same: Same }[]): Trained {
  const open = sets.map((s) => ({ pairs: s.marked.filter((m) => m.possible).map((m) => m.pair), same: s.same }));
  const model = train(open);
  // The thresholds have to know the pairs that the rules already threw out, true ones among them, or they are set for another question.
  const all = sets.flatMap((s) => s.marked.map((m) => ({ ...m, y: s.same(m.pair.a, m.pair.b) })));
  const at = (score: (p: Pair) => number) => bestThreshold(all.map((m) => (m.possible ? score(m.pair) : OUT)), all.map((m) => m.y));
  return {
    regression: { ...model.regression, threshold: at((p) => scoreRegression(model.regression, p)) },
    ratios: { ...model.ratios, threshold: at((p) => scoreRatios(model.ratios, p)) },
  };
}
export function guessWithRules(marked: readonly Marked[], m: Trained): { regression: Guess[]; ratios: Guess[] } {
  const verdict = (score: (p: Pair) => number, threshold: number): Guess[] =>
    marked.map(({ pair, possible }) => {
      const s = possible ? score(pair) : OUT;
      return { a: pair.a, b: pair.b, score: s, named: possible && s > threshold };
    });
  return { regression: verdict((p) => scoreRegression(m.regression, p), m.regression.threshold), ratios: verdict((p) => scoreRatios(m.ratios, p), m.ratios.threshold) };
}
