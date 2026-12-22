/**
 * When a request leaves. The client, the linking test and its long simulation all draw their times here.
 * Pure: the caller passes the random source and the time.
 */
export type Random = () => number;
const MIN = 60_000;

/** A uniform number in [0, 1) from the system generator. The product uses nothing else. */
export function systemRandom(): number {
  const [hi, lo] = crypto.getRandomValues(new Uint32Array(2)) as unknown as [number, number];
  return (hi * 2 ** 21 + (lo >>> 11)) / 2 ** 53;
}

/** A wait without memory: whatever has passed since the last request says nothing about the next one. */
export const gap = (meanMs: number, random: Random): number => -meanMs * Math.log(1 - random());

export const CLOCK_MEAN_MS = 30 * MIN;
export const TIMETABLE_MEAN_MS = 15_000;
/** A further wallet the node has never seen first shows up at a random moment of the next 7 days. */
export const firstRefresh = (random: Random): number => random() * 7 * 24 * 60 * MIN;
/** A fixed life would make lanes that started together change exits together. */
export const laneLife = (random: Random): number => (20 + 20 * random()) * MIN;
export const idleBeforeProbe = (random: Random): number => (20 + 40 * random()) * 1000;
/** Without the clock: the first wallet of an opening goes at once, each further one after up to 8 s. */
export const jitter = (place: number, random: Random): number => (place === 0 ? 0 : 8000 * random());

/** The clock of one wallet as a list of moments, from a start to an end. */
export function ticks(meanMs: number, from: number, to: number, random: Random): number[] {
  const out: number[] = [];
  for (let t = from + gap(meanMs, random); t < to; t += gap(meanMs, random)) out.push(t);
  return out;
}

// ── when a new wallet may ride on a new book ──

/** Twenty other people served after you, plus a secret number of more. Counted in new buyers: books or minutes hide nobody. */
export const MIN_CROWD = 20;
export const crowdToWaitFor = (random: Random, min = MIN_CROWD): number => min + Math.floor(random() * 21);
export const waitAfterIssue = (random: Random): number => (10 + 50 * random()) * MIN;
