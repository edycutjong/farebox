/**
 * From purchase to first ride, simulated: the client's own waiting rule on a market, against an operator that knows every
 * purchase, every issue, every first ride and the rule. Writes first-ride.json. Method as in our pre-build study: score each
 * (buyer, ride) pair by its likelihood, sample whole matchings, name the most frequent partner.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crowdToWaitFor, firstRefresh, gap, waitAfterIssue } from '@farebox/client/clock';
import { bestThreshold } from './attacker.ts';
import { seeded, type Random } from './random.ts';

const HOUR = 3_600_000;
type Rule = 'new buyers' | 'books' | '10 to 60 minutes';
type Issuer = 'at once' | 'bursts of 50 minutes' | 'target first, all others held back';
interface Case {
  purchasesPerHour: number;
  rule: Rule;
  issuer: Issuer;
  booksPerPurchase: number;
  returning: number;
}

function matched(c: Case, random: Random, n = 420, sweeps = 260): [number, number] {
  let t = 0;
  let rows = Array.from({ length: n }, (_, i) => {
    t += gap(HOUR / c.purchasesPerHour, random);
    const known = random() < c.returning;
    const target = c.issuer.startsWith('target') && !known && i % 25 === 0 && i > n / 10 && i < (n * 5) / 6;
    const hold = 50 * 60_000;
    return { issued: c.issuer === 'at once' || target ? t : (Math.floor(t / hold) + 1) * hold, known, target };
  });
  rows = rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.issued - b.r.issued || a.i - b.i).map(({ r }) => r);
  // The moments at which the K-th unit after each purchase was served.
  const units = c.rule === 'books' ? rows.flatMap((_, i) => Array<number>(c.booksPerPurchase).fill(i)) : rows.flatMap((r, i) => (r.known ? [] : [i]));
  const served = (i: number, k: number) => {
    const first = units.findIndex((u) => u > i);
    const u = first === -1 ? undefined : units[first + k - 1];
    return u === undefined ? Infinity : rows[u]!.issued;
  };
  const T = rows.map((r, i) => (c.rule === '10 to 60 minutes' ? Array<number>(21).fill(r.issued) : Array.from({ length: 21 }, (_, k) => served(i, 20 + k))));
  const who = rows.flatMap((r, i) => (!r.known && T[i]!.every(Number.isFinite) ? [i] : []));
  // What the shipped rule does with this book.
  const ride = who.map((i) => T[i]![crowdToWaitFor(random) - 20]! + waitAfterIssue(random));
  const m = who.length;
  const L = who.map((i) => ride.map((x) => Math.log(T[i]!.filter((s) => x - s >= HOUR / 6 && x - s <= HOUR).length / 21)));
  const by = ride.map((_, i) => i).sort((a, b) => ride[a]! - ride[b]!);
  const partner = ride.map((_, i) => i);
  const span = Math.max(4, Math.floor(L.flat().filter(Number.isFinite).length / m / 2));
  const seen = ride.map(() => new Int32Array(m));
  for (let s = 0; s < sweeps; s++) {
    for (let k = 0; k < m; k++) {
      const a = Math.floor(random() * m);
      const b = a + 1 + Math.floor(random() * span);
      if (b >= m) continue;
      const [ra, rb] = [by[a]!, by[b]!];
      const [x, y] = [partner[ra]!, partner[rb]!];
      const next = L[y]![ra]! + L[x]![rb]!;
      if (Number.isFinite(next) && Math.log(random() + 1e-300) < next - L[x]![ra]! - L[y]![rb]!) [partner[ra], partner[rb]] = [y, x];
    }
    if (s >= sweeps / 4) partner.forEach((p, r) => seen[r]![p]!++);
  }
  const middle = by.slice(Math.floor(m / 10), m - Math.floor(m / 10)).filter((r) => !c.issuer.startsWith('target') || rows[who[r]!]!.target);
  return [middle.filter((r) => seen[r]!.indexOf(Math.max(...seen[r]!)) === r).length, middle.length];
}

/** Two new wallets matched to each other by the days on which they first show up. F1 at the best threshold on other worlds. */
function firstSeen(customersPerDay: number, shipped: boolean, random: Random): number {
  const world = () => {
    const days = Math.max(60, 400 / customersPerDay);
    const list: { t: number; c: number }[] = [];
    for (let t = 0, c = 0; t < days * 24 * HOUR; t += gap((24 * HOUR) / customersPerDay, random), c++) {
      const wallets = [4, 2, 1, 1][Math.floor(random() * 4)]!;
      for (let k = 0; k < wallets; k++) list.push({ c, t: t + (k === 0 || !shipped ? gap(HOUR / 2, random) : firstRefresh(random)) });
    }
    list.sort((a, b) => a.t - b.t);
    const near: { s: number; same: boolean }[] = [];
    list.forEach((a, i) => {
      for (let j = i + 1; j < list.length && list[j]!.t - a.t < 8 * 24 * HOUR; j++) near.push({ s: a.t - list[j]!.t, same: a.c === list[j]!.c });
    });
    return near;
  };
  const tune = world();
  const th = bestThreshold(tune.map((p) => p.s), tune.map((p) => p.same)); // prettier-ignore
  const test = world();
  const named = test.filter((p) => p.s > th);
  return (2 * named.filter((p) => p.same).length) / (named.length + test.filter((p) => p.same).length);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = { booksPerPurchase: 4, returning: 0.8, issuer: 'at once' as Issuer };
  const rates = [0.2, 1, 5, 20];
  const cases: Case[] = [
    ...(['new buyers', 'books', '10 to 60 minutes'] as const).flatMap((rule) => rates.map((purchasesPerHour) => ({ ...base, rule, purchasesPerHour }))),
    ...(['bursts of 50 minutes', 'target first, all others held back'] as const).flatMap((issuer) => rates.map((purchasesPerHour) => ({ ...base, rule: 'new buyers' as const, issuer, purchasesPerHour }))),
    ...rates.map((purchasesPerHour) => ({ ...base, rule: 'new buyers' as const, booksPerPurchase: 1, returning: 0, purchasesPerHour })),
  ];
  const rides = cases.map((c) => {
    const random = seeded(`first ride ${JSON.stringify(c)}`);
    let [hit, of] = [0, 0];
    // Traps give few targets per world, returning buyers few new ones, so those get more worlds.
    for (let k = 0; k < (c.issuer.startsWith('target') ? 12 : c.returning > 0 ? 5 : 2); k++) {
      const [h, n] = matched(c, random, c.returning > 0 ? 900 : 420);
      [hit, of] = [hit + h, of + n];
    }
    return { ...c, matched: Math.round((hit / of) * 1000) / 1000, rides: of };
  });
  const newWallets = [1, 5, 24].map((customersPerDay) => {
    const r2 = (x: number) => Math.round(x * 100) / 100;
    return { newCustomersPerDay: customersPerDay, f1ShippedRule: r2(firstSeen(customersPerDay, true, seeded(`seen ${customersPerDay}`))), f1AllStartWithTheClock: r2(firstSeen(customersPerDay, false, seeded(`seen all ${customersPerDay}`))) };
  });
  const out = { what: 'Simulated. How often time alone matches a first ride to the purchase of its book, and new wallets of one person to each other.', command: 'npm run first-ride', firstRides: rides, newWallets };
  writeFileSync(fileURLToPath(new URL('../../../evidence/linking/first-ride.json', import.meta.url)), JSON.stringify(out, null, 1) + '\n');
  rides.forEach((r) => console.log(JSON.stringify(r)));
  newWallets.forEach((r) => console.log(JSON.stringify(r)));
}
