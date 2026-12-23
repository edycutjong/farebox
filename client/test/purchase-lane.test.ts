import { expect, test } from 'vitest';
import { LaneError, type Lane } from '../src/lane.ts';
import { withPurchaseLane } from '../src/purchase-lane.ts';

/** Tunnels that start at the exits given, in this order. `null` is one that never starts. */
function tunnels(exits: (string | null)[]) {
  const closed: number[] = [];
  let n = 0;
  const spawn = () => {
    const i = n++;
    const exit = exits[i] ?? null;
    const ready = exit === null ? Promise.reject(new LaneError('start timed out')) : Promise.resolve({ exitIp: exit });
    ready.catch(() => {});
    return { ready, close: () => closed.push(i) } as unknown as Lane;
  };
  return { spawn, closed, opened: () => n };
}
const options = (t: ReturnType<typeof tunnels>, more: { riding?: string[]; again?: boolean } = {}) => {
  const said: string[] = [];
  const used: string[] = [];
  return { said, used, o: { spawn: t.spawn, riding: async () => more.riding ?? [], using: (ids: string[]) => void used.push(...ids), again: more.again ?? true, say: (s: string) => void said.push(s) } };
};

test('a tunnel that does not start is replaced, and the purchase goes on', async () => {
  const t = tunnels([null, null, '198.51.100.1']);
  const { o, said, used } = options(t);
  expect(await withPurchaseLane(o, async () => 'bought')).toBe('bought');
  expect(used).toEqual(['198.51.100.1']);
  expect(t.closed).toEqual([0, 1, 2]);
  expect(said.filter((s) => s.includes('Trying another way in'))).toHaveLength(2);
});

test('after four tunnels it stops and says what to do', async () => {
  const t = tunnels([null, null, null, null, '198.51.100.1']);
  await expect(withPurchaseLane(options(t).o, async () => 'bought')).rejects.toThrow('no tunnel started in 4 tries');
  expect(t.opened()).toBe(4);
});

test('a purchase never leaves at an exit where a wallet rides', async () => {
  const t = tunnels(['198.51.100.1', '198.51.100.2']);
  const { o, used } = options(t, { riding: ['198.51.100.1'] });
  await withPurchaseLane(o, async () => 'bought');
  expect(used).toEqual(['198.51.100.2']);
  await expect(withPurchaseLane(options(tunnels(Array.from({ length: 5 }, () => '198.51.100.1')), { riding: ['198.51.100.1'] }).o, async () => 'bought')).rejects.toThrow('Nothing was sent');
});

test('a tunnel lost half way starts the work again only where that cannot pay twice', async () => {
  let runs = 0;
  const work = async () => {
    if (++runs === 1) throw new LaneError('lane does not answer');
    return 'bought';
  };
  expect(await withPurchaseLane(options(tunnels(['198.51.100.1', '198.51.100.2'])).o, work)).toBe('bought');
  runs = 0;
  await expect(withPurchaseLane(options(tunnels(['198.51.100.1', '198.51.100.2']), { again: false }).o, work)).rejects.toThrow('lane does not answer');
  expect(runs).toBe(1);
});

test('an answer the client does not accept is no reason to try again', async () => {
  const t = tunnels(['198.51.100.1', '198.51.100.2']);
  await expect(withPurchaseLane(options(t).o, async () => Promise.reject(new Error('two public nodes disagree')))).rejects.toThrow('disagree');
  expect(t.opened()).toBe(1);
});
