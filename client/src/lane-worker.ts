/** One lane: one process, one Nym tunnel, one exit. The only file of the client that may reach the network. */
import { BypassCheck } from './bypass.ts';
import type { FromWorker, ToWorker } from './lane.ts';

const PROBE_MS = 20_000; // as in lane.ts, which this file may not load: it would fork again

const check = new BypassCheck();
process.on('disconnect', () => process.exit(0)); // first, so that a parent that dies early leaves no tunnel behind
const send = (m: FromWorker) => new Promise<void>((done) => process.send!(m, undefined, undefined, () => done()));

// The package prints its own trace to the console. The exit's Nym address appears only there.
let exitAddress: string | null = null;
const tunnelled = new Set<string>();
console.log = console.info = console.debug = console.warn = (...parts: unknown[]) => {
  const line = parts.join(' ');
  exitAddress = /IPR connected: (\S+)/.exec(line)?.[1] ?? exitAddress;
  const host = /origin lock for (\S+?)\.{3}/.exec(line)?.[1];
  if (host) tunnelled.add(host);
};

const { setupMixTunnel, mixFetch, getTunnelState } = await import('@nymproject/mix-fetch');
const ECHO = ['https://api.ipify.org', 'https://icanhazip.com'];

// Cover traffic and Poisson timing are stated, not left to a default that could change.
const options = {
  debug: true, // the exit's address appears only in the trace
  disableCoverTraffic: false,
  disablePoissonTraffic: false,
  dohEndpoints: ['https://9.9.9.9/dns-query', 'https://1.1.1.1/dns-query'],
  // One pinned entry gateway, for the firewall test and for people whose network allows only one.
  ...(process.env.FAREBOX_ENTRY ? { preferredGateway: process.env.FAREBOX_ENTRY } : {}),
};
const started = performance.now();
const since = () => Math.round(performance.now() - started);
try {
  await setupMixTunnel(options);
} catch (error) {
  await send({ type: 'failed', reason: String(error instanceof Error ? error.message : error), ms: since() });
  process.exit(1);
}
const setupMs = since();
check.phase = 'app';

async function echo(timeoutMs: number): Promise<string> {
  return Promise.any(
    ECHO.map(async (url) => {
      const res = await mixFetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      const ip = (await res.text()).trim();
      if (!res.ok || !/^[0-9a-f.:]{7,45}$/i.test(ip)) throw new Error('no address');
      return ip;
    }),
  );
}
// About one tunnel in twenty comes up and then forwards nothing, so a lane counts as ready only after an answer.
const exitIp = await echo(25_000).catch(() => null);
if (exitIp === null) {
  await send({ type: 'failed', reason: 'exit forwards nothing', ms: since() });
  process.exit(1);
}
await send({ type: 'ready', exitIp, exitAddress, setupMs, readyMs: since(), options });

process.on('message', (message: ToWorker) => void handle(message));

async function handle(m: ToWorker): Promise<void> {
  if (m.type === 'bypass') return send({ type: 'bypass', id: m.id, result: { ...check.result(), tunnelled: [...tunnelled] } });
  const t = performance.now();
  const ms = () => Math.round(performance.now() - t);
  try {
    if (m.type === 'probe') return await send({ type: 'probe', id: m.id, exitIp: await echo(PROBE_MS) });
    // An abort rejects here, but the request may still reach its destination.
    const res = await mixFetch(m.url, { ...m.init, signal: AbortSignal.timeout(m.timeoutMs) });
    await send({ type: 'response', id: m.id, status: res.status, body: await res.text(), ms: ms(), ref: res.headers.get('x-request-id') });
  } catch (error) {
    const state = (await getTunnelState()).state;
    await send({ type: 'error', id: m.id, reason: String(error instanceof Error ? error.message : error), state, ms: ms() });
  }
}
