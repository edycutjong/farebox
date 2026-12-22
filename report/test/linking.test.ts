import { expect, test } from 'vitest';
import type { Hex } from 'viem';
import { gap, ticks } from '@farebox/client/clock';
import { balanceOfCall, COMMON_TOKENS, refreshCalls } from '@farebox/client/tokens';
import { bestThreshold, guess, nearest, pairs, train, view } from '../src/linking/attacker.ts';
import type { Guess, LogRow, Tags } from '../src/linking/log.ts';
import { seeded } from '../src/linking/random.ts';
import { parseTruth, score } from '../src/linking/score.ts';
import { makeTrace, PER_WALLET, TOKENS, traceCsv, truthCsv, WINDOW_MS, type Trace } from '../src/linking/trace.ts';

const count = <T>(xs: T[], f: (x: T) => boolean) => xs.filter(f).length;

test('the trace is the population of the protocol, and the same bytes every time', () => {
  const t = makeTrace('tune');
  expect(traceCsv(t)).toBe(traceCsv(makeTrace('tune')));
  expect(traceCsv(t)).not.toBe(traceCsv(makeTrace('final-1')));
  expect(t.customers.map((c) => c.wallets.length).sort()).toEqual([...Array(12).fill(1), ...Array(6).fill(2), ...Array(6).fill(4)]);
  expect(count(t.plan, (p) => p.wallet !== null)).toBe(240);
  expect(count(t.plan, (p) => p.wallet === null)).toBe(48);
  for (const w of t.customers.flatMap((c) => c.wallets)) expect(count(t.plan, (p) => p.wallet === w)).toBe(PER_WALLET);
  expect(Math.max(...t.plan.map((p) => p.t))).toBeLessThan(WINDOW_MS);
  expect(TOKENS.slice(0, 4)).toEqual(COMMON_TOKENS[97]);
  const q = makeTrace('quiet-1');
  expect(q.customers.length).toBe(6);
  expect(q.customers.flatMap((c) => c.wallets).length).toBe(14);
});

test('no wallet repeats a question inside one opening', () => {
  for (const seed of ['tune', 'final-1', 'final-2', 'final-3']) {
    const seen = new Set<string>();
    for (const p of makeTrace(seed).plan.filter((x) => x.wallet)) {
      const k = [p.wallet, p.opening, p.ask, p.token].join();
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  }
});

/** A log as the node would store it, without a network. `leak` picks what gives the customer away. */
function fakeLog(t: Trace, leak: 'key' | 'burst' | 'nothing' | 'tokens' | 'lane0') {
  const random = seeded(`fake ${t.seed} ${leak}`);
  const rows: LogRow[] = [];
  const tags: Tags = {};
  const row = (at: number, ip: string, calls: LogRow['calls'], key: string | null) => {
    const ref = `r${rows.length}`;
    const headers = { 'user-agent': 'x' };
    rows.push({
      ref, t_ms: at + 700 + 1500 * random(), src_ip: ip, is_exit: true, country: null, as_number: null, ja4: 'j', headers, body_bytes: 1, chain: 97,
      method: calls.map((c) => c.method).join('+') || 'head', calls, auth: key ? 'key' : 'ticket', api_key: key,
      ticket_epoch: null, ticket_serial: null, ticket_sig: null, status: 200, upstream_ms: 1,
    }); // prettier-ignore
    return ref;
  };
  t.customers.forEach((c, i) => {
    const visits = [random() * WINDOW_MS, random() * WINDOW_MS];
    if (leak === 'lane0') visits.forEach((v) => (tags[row(v, 'x0', [], null)] = `client ${i}`));
    c.wallets.forEach((w, k) => {
      const ip = leak === 'key' ? `10.0.0.${i}` : `10.0.1.${(i + k) % 5}`;
      for (let n = 0; n < 5; n++) {
        const at = leak === 'burst' ? visits[n % 2]! + 1000 * random() : leak === 'lane0' && n < 2 ? visits[n]! : random() * WINDOW_MS;
        const token = leak === 'tokens' ? c.tokens[n % 2]! : null;
        row(at, ip, token ? [{ id: 1, ...balanceOfCall(token, w) }] : refreshCalls(97, w).map((x) => ({ id: 1, ...x })), leak === 'key' ? `k${i}` : null);
      }
    });
  });
  return { rows, tags };
}
const seeds = ['a', 'b', 'c'];
const truth = (seed: string) => parseTruth(truthCsv(makeTrace(seed)));
function run(leak: Parameters<typeof fakeLog>[1]) {
  const see = (seed: string) => {
    const { rows, tags } = fakeLog(makeTrace(seed), leak);
    return pairs(view(rows, tags));
  };
  const t = truth('tune');
  const model = train([{ pairs: see('tune'), same: (a, b) => t.get(a) === t.get(b) }]);
  const guesses = seeds.map((s) => guess(see(s), model));
  const of = (which: 'regression' | 'ratios') => score(seeds.map((s, i) => ({ guesses: guesses[i]![which], truth: truth(s) })));
  return { regression: of('regression'), ratios: of('ratios') };
}

test('both attackers find every pair behind an API key', () => {
  const r = run('key');
  expect(r.regression.f1).toBe(1);
  expect(r.ratios.f1).toBe(1);
  expect(r.ratios.wholeCustomers).toBe(36);
  expect(r.ratios.surePairs).toBe(126);
});

test('the attackers are awake: bursts, shared rare tokens and a shared lane 0 are each found alone', () => {
  for (const leak of ['burst', 'tokens', 'lane0'] as const) {
    const r = run(leak);
    expect(Math.max(r.regression.auc, r.ratios.auc), leak).toBeGreaterThan(0.75);
  }
  const burst = run('burst');
  expect(Math.max(burst.regression.f1, burst.ratios.f1)).toBeGreaterThan(0.35);
});

test('with nothing to find they are at chance', () => {
  const r = run('nothing');
  for (const s of [r.regression, r.ratios]) {
    expect(s.auc).toBeGreaterThan(0.35);
    expect(s.auc).toBeLessThan(0.65);
    expect(s.f1).toBeLessThan(0.2);
  }
});

test('the scorer: perfect, silent and all-naming attackers', () => {
  const t = truth('a');
  const ws = [...t.keys()];
  const make = (f: (same: boolean) => Pick<Guess, 'score' | 'named'>) =>
    ws.flatMap((a, i) => ws.slice(i + 1).map((b) => ({ a, b, ...f(t.get(a) === t.get(b)) })));
  const perfect = score([{ guesses: make((s) => ({ score: Number(s), named: s })), truth: t }]);
  expect(perfect).toMatchObject({ f1: 1, precision: 1, recall: 1, auc: 1, siblingHit: 1, wholeCustomers: 12, f1Interval: [1, 1], truePairs: 42, pairs: 1128 });
  const silent = score([{ guesses: make(() => ({ score: 0, named: false })), truth: t }]);
  expect(silent).toMatchObject({ precision: 'no pairs named', recall: 0, f1: 0, auc: 0.5, surePairs: 0 });
  expect(silent.siblingHit).toBeCloseTo(silent.siblingChance, 3);
  expect(silent.siblingChance).toBeCloseTo(0.05, 2);
  const all = score([{ guesses: make(() => ({ score: 0, named: true })), truth: t }]);
  expect(all.f1).toBe(all.f1NamingEveryPair);
  expect(all.precision).toBe(all.baseRate);
  expect(all.baseRate).toBeCloseTo(0.0372, 4);
  expect(() => score([{ guesses: [{ a: '0x1' as Hex, b: '0x2' as Hex, score: 1, named: true }], truth: t }])).toThrow('not in the test');
});

test('helpers', () => {
  expect(nearest([1, 10, 20], [2, 18])).toEqual([1, 8, 2]);
  expect(bestThreshold([3, 2, 1], [true, false, false])).toBe(2.5);
  const r = seeded('gap');
  const xs = Array.from({ length: 20000 }, () => gap(100, r));
  expect(xs.reduce((s, x) => s + x, 0) / xs.length).toBeCloseTo(100, -1);
  expect(ticks(10, 0, 1000, r).every((t, i, all) => t < 1000 && (i === 0 || t > all[i - 1]!))).toBe(true);
});
