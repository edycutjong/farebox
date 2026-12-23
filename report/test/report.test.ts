import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { render, verdict } from '../src/render.ts';

type Results = Parameters<typeof verdict>[0];
/** Only the fields the wording rule looks at. */
const result = (mode: string, hour: string, s: { f1?: number; f1Top?: number; aucTop?: number; sure?: number; whole?: number }) => {
  const score = { named: 10, right: 5, truePairs: 126, f1: s.f1 ?? 0.05, f1Interval: [0, s.f1Top ?? 0.1], auc: 0.5, aucInterval: [0.4, s.aucTop ?? 0.55], surePairsShare: s.sure ?? 0, wholeCustomers: s.whole ?? 0, customersWithSeveral: 36 };
  return { mode, hour, runs: [], label: null, strongest: 'ratios', ratios: score, regression: score, otherRuns: [] } as unknown as Results[number];
};
const keys = result('key-mixnet', 'busy', { f1: 1 });
const say = (busy: object, quiet: object, long: number | null = 0.1) => verdict([keys, result('tickets-own-clock', 'busy', busy), result('tickets-own-clock', 'quiet', quiet)], long);

test('the wording follows the rule that was fixed before the final runs, and the worse of the two results decides', () => {
  expect(say({}, {}).row).toBe(1);
  expect(say({}, { aucTop: 0.61 }).row).toBe(2);
  expect(say({}, { aucTop: 0.61 }).text).toMatch(/^While the client stays on/);
  expect(say({}, { aucTop: 0.61 }, 0.7).text).toMatch(/^In 90 seconds of traffic/);
  expect(say({ aucTop: 0.7, f1Top: 0.51 }, {}).row).toBe(3);
  expect(say({ aucTop: 0.7, sure: 0.11 }, {}).row).toBe(3);
  expect(say({ f1: 1, f1Top: 1, aucTop: 1 }, {}).row).toBe(4);
});

test('every sentence carries the size of the crowd and the condition, and exposed people are never left out', () => {
  for (const v of [say({}, {}), say({ aucTop: 0.7 }, {}), say({ f1Top: 0.6, aucTop: 0.9 }, { whole: 2 })]) {
    expect(v.text).toContain('48 wallets');
    expect(v.text).toContain('14 wallets');
    expect(v.text).toContain('never switched off');
  }
  expect(say({ f1Top: 0.6, aucTop: 0.9 }, { whole: 2 }).text).toContain('2 of the 72 customers with several wallets had every one of their pairs named');
});

const evidence = fileURLToPath(new URL('../../evidence/', import.meta.url));
test.runIf(existsSync(`${evidence}routing-report.json`))('the committed report is what the committed evidence says', () => {
  const { report, study } = render(evidence);
  expect(readFileSync(new URL('../../docs/ROUTING-REPORT.md', import.meta.url), 'utf8')).toBe(report);
  expect(readFileSync(new URL('../../docs/LINKING-STUDY.md', import.meta.url), 'utf8')).toBe(study);
});
