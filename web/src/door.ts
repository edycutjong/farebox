/** The page's only way out: one Nym tunnel for as long as the page lives. No tunnel, no request. */
import type { LaneInit } from '@farebox/client/lane';
import { ask, firstOrSecond, MixnetDown, within } from './ask.ts';
import { LOCAL_TEST, nodes } from './config.ts';
import { untouched } from './guard.ts';
import { describe, keep } from './ledger.ts';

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

const ECHO = ['https://api.ipify.org', 'https://icanhazip.com'] as const;
/** The tunnel sets up its connections one after the other, so the second service is asked only when the first is slow or fails. */
const ECHO_WAIT_MS = 10_000;
const SLOW_MS = 30_000;

/** Every request of a page passes here, so the visit's own list of connections is complete. */
function kept(exit: string, send: (url: string, init: LaneInit) => Promise<Response>): Tunnel['fetch'] {
  return async (url, init = {}, timeoutMs = 30_000) => {
    const [at, t] = [Date.now(), performance.now()];
    const note = (status: number | null) =>
      keep({ page: location.pathname.slice(1), at, host: new URL(url).host, what: describe(url, typeof init.body === 'string' ? init.body : undefined), exit, status, ms: Math.round(performance.now() - t) });
    try {
      const answer = await ask(() => send(url, init), timeoutMs);
      note(answer.status);
      return answer;
    } catch (e) {
      note(null);
      throw e;
    }
  };
}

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
  const look = async (url: string) => {
    const [at, t] = [Date.now(), performance.now()];
    const row = { page: location.pathname.slice(1), at, host: new URL(url).host, what: describe(url) };
    try {
      const { status, body, ms } = await ask(() => mixFetch(url), 25_000);
      const ip = body.trim();
      const good = status === 200 && /^[0-9a-f.:]{7,45}$/i.test(ip);
      keep({ ...row, exit: good ? ip : '', status, ms });
      if (!good) throw new Error('no address');
      return { ip, url };
    } catch (e) {
      if (e instanceof MixnetDown) keep({ ...row, exit: '', status: null, ms: Math.round(performance.now() - t) });
      throw e;
    }
  };
  const { ip: exitIp, url: echo } = await firstOrSecond(() => look(ECHO[0]), () => look(ECHO[1]), ECHO_WAIT_MS).catch(() => {
    throw new MixnetDown('the exit forwards nothing');
  });
  onStep('call', 'done', seconds());
  return {
    exitIp,
    echo,
    setupMs,
    readyMs: Math.round(performance.now() - started),
    fetch: kept(exitIp, (url, init) => mixFetch(url, init)),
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
  const exitIp = sessionStorage.getItem('test-exit') ?? '198.51.100.7';
  return {
    exitIp,
    echo: 'none, local test build',
    setupMs: 0,
    readyMs: 0,
    fetch: kept(exitIp, async (url, init) => {
      if (left-- > 0) return untouched.fetch(url, init);
      sessionStorage.removeItem('test-mixnet');
      // In the package's own words, as seen on the live site: a plain Error.
      throw new Error('operation timed out');
    }),
  };
}
