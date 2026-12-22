import { afterEach, expect, test } from 'vitest';
import { BypassCheck } from '../src/bypass.ts';
import { Lane, LaneError } from '../src/lane.ts';

const worker = new URL('./fake-worker.mjs', import.meta.url);
const lanes: Lane[] = [];
function lane(mode: string, timeout = 5000) {
  process.env.FAKE_LANE = mode;
  const l = new Lane(timeout, worker);
  lanes.push(l);
  return l;
}
afterEach(() => lanes.splice(0).forEach((l) => l.close()));

test('answers reach the request they belong to', async () => {
  const l = lane('ok');
  expect((await l.ready).exitIp).toBe('198.51.100.24');
  const got = await Promise.all(['a', 'b', 'c'].map((u) => l.fetch(u)));
  expect(got.map((r) => r.body)).toEqual(['a', 'b', 'c']);
});

test('a request made before the tunnel is up waits for it, and fails with it', async () => {
  expect((await lane('ok').fetch('a')).body).toBe('a');
  await expect(lane('failed').fetch('a')).rejects.toThrow('exit forwards nothing');
});

test('a tunnel error rejects only its own request', async () => {
  const l = lane('ok');
  await l.ready;
  await expect(l.fetch('error')).rejects.toThrow('timeout (tunnel ready)');
  expect((await l.fetch('a')).status).toBe(200);
});

test('a worker that never answers is closed after the deadline', async () => {
  const l = lane('ok');
  await l.ready;
  await expect(l.fetch('hang', {}, 50)).rejects.toThrow('lane does not answer');
  await expect(l.fetch('a')).rejects.toThrow(LaneError);
});

test('a silent exit is a failed start, and so is a start that takes too long', async () => {
  await expect(lane('failed').ready).rejects.toThrow('exit forwards nothing');
  await expect(lane('silent', 100).ready).rejects.toThrow('start timed out');
});

test('fails closed: a dead lane rejects waiting and new requests, and this process opens no socket', async () => {
  const check = new BypassCheck('app');
  const l = lane('ok');
  await l.ready;
  const waiting = expect(l.fetch('hang')).rejects.toThrow('lane died');
  await expect(l.fetch('die')).rejects.toThrow('lane died');
  await waiting;
  await expect(l.fetch('https://example.com')).rejects.toThrow('lane died');
  expect(check.connections).toEqual([]);
  check.stop();
});
