/** The page's only way out: one Nym tunnel for as long as the page lives. No tunnel, no request. */
import type { LaneInit } from '@farebox/client/lane';
import { LOCAL_TEST, nodes } from './config.ts';
import { untouched } from './guard.ts';

export interface Tunnel {
  exitIp: string;
  /** The echo service that told us so: the first of two to answer. */
  echo: string;
  /** Milliseconds from the start until the tunnel was up, and until its exit had forwarded a first request. */
  setupMs: number;
  readyMs: number;
  fetch(url: string, init?: LaneInit, timeoutMs?: number): Promise<{ status: number; body: string; ms: number }>;
}
export type StepName = 'gateway' | 'exit' | 'call';
export type OnStep = (step: StepName, state: 'run' | 'done', seconds?: number) => void;

const ECHO = ['https://api.ipify.org', 'https://icanhazip.com'];
const SLOW_MS = 30_000;

export class MixnetDown extends Error {
  override name = 'MixnetDown';
}

const within = <T>(work: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new MixnetDown(what)), ms))]);

/** A new page must be a new Nym client: the package keeps its keys between loads, so the old ones go first. */
async function forgetOldClient(): Promise<void> {
  const dbs = (await indexedDB.databases?.()) ?? [];
  await Promise.all(
    dbs
      .filter((d) => d.name?.startsWith('wasm-client-storage'))
      .map(
        (d) =>
          new Promise<void>((done) => {
            const r = indexedDB.deleteDatabase(d.name!);
            r.onsuccess = r.onerror = r.onblocked = () => done();
          }),
      ),
  );
}

export async function openTunnel(onStep: OnStep): Promise<Tunnel> {
  const started = performance.now();
  const seconds = () => (performance.now() - started) / 1000;
  if (LOCAL_TEST) return directDoor(onStep, seconds);

  const { setupMixTunnel, mixFetch } = await import('@nymproject/mix-fetch');
  await forgetOldClient();
  onStep('gateway', 'run');
  try {
    await within(
      setupMixTunnel({
        clientId: crypto.randomUUID(),
        disableCoverTraffic: false,
        disablePoissonTraffic: false,
        dohEndpoints: ['https://9.9.9.9/dns-query', 'https://1.1.1.1/dns-query'],
      }),
      SLOW_MS,
      'no tunnel',
    );
  } catch (e) {
    throw new MixnetDown(e instanceof Error ? e.message : String(e));
  }
  const setupMs = Math.round(performance.now() - started);
  onStep('gateway', 'done', seconds());
  onStep('exit', 'done', seconds());
  onStep('call', 'run');
  const { ip: exitIp, url: echo } = await Promise.any(
    ECHO.map(async (url) => {
      const res = await within(mixFetch(url), 25_000, 'the exit forwards nothing');
      const ip = (await res.text()).trim();
      if (!res.ok || !/^[0-9a-f.:]{7,45}$/i.test(ip)) throw new Error('no address');
      return { ip, url };
    }),
  ).catch(() => {
    throw new MixnetDown('the exit forwards nothing');
  });
  onStep('call', 'done', seconds());
  return {
    exitIp,
    echo,
    setupMs,
    readyMs: Math.round(performance.now() - started),
    async fetch(url, init = {}, timeoutMs = 30_000) {
      const t = performance.now();
      // A time-out rejects here, but the request may still arrive: its ticket counts as spent.
      const res = await within(mixFetch(url, init), timeoutMs, 'the exit stopped answering');
      return { status: res.status, body: await res.text(), ms: Math.round(performance.now() - t) };
    },
  };
}

/**
 * The local test build: no mixnet, a local fork. It says so on every page. The browser test makes the states a real mixnet
 * gives now and then by setting `test-mixnet`: "down", "slow", or "die:N" (the exit stops answering after N requests, once).
 */
async function directDoor(onStep: OnStep, seconds: () => number): Promise<Tunnel> {
  document.body.dataset.localTest = `local fork, no mixnet: ${nodes[0]}`;
  const test = sessionStorage.getItem('test-mixnet') ?? '';
  onStep('gateway', 'run');
  if (test === 'down') throw new MixnetDown('no tunnel');
  if (test === 'slow') await new Promise((r) => setTimeout(r, 16_000));
  onStep('gateway', 'done', seconds());
  onStep('exit', 'done', seconds());
  onStep('call', 'done', seconds());
  let left = test.startsWith('die:') ? Number(test.slice(4)) : Infinity;
  return {
    exitIp: sessionStorage.getItem('test-exit') ?? '198.51.100.7',
    echo: 'none, local test build',
    setupMs: 0,
    readyMs: 0,
    async fetch(url, init = {}) {
      if (left-- <= 0) {
        sessionStorage.removeItem('test-mixnet');
        throw new MixnetDown('the exit stopped answering');
      }
      const t = performance.now();
      const res = await untouched.fetch(url, init);
      return { status: res.status, body: await res.text(), ms: Math.round(performance.now() - t) };
    },
  };
}
