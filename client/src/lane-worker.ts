/** One lane: one process, one Nym tunnel, one exit. The only file of the client that may reach the network. */
import { BypassCheck } from './bypass.ts';
import type { FromWorker, ToWorker } from './lane.ts';

const check = new BypassCheck();
process.on('disconnect', () => process.exit(0)); // first, so that a parent that dies early leaves no tunnel behind
const send = (m: FromWorker) => new Promise<void>((done) => process.send!(m, undefined, undefined, () => done()));

// The package prints its own trace to the console. The exit's Nym address appears only there.
let exitAddress: string | null = null;
console.log = console.info = console.debug = console.warn = (...parts: unknown[]) => {
  exitAddress = /IPR connected: (\S+)/.exec(parts.join(' '))?.[1] ?? exitAddress;
};

const { setupMixTunnel, mixFetch, getTunnelState } = await import('@nymproject/mix-fetch');
const ECHO = ['https://api.ipify.org', 'https://icanhazip.com'];

const started = performance.now();
const since = () => Math.round(performance.now() - started);
try {
  // Cover traffic and Poisson timing stay at their default, on.
  await setupMixTunnel({ debug: true, dohEndpoints: ['https://9.9.9.9/dns-query', 'https://1.1.1.1/dns-query'] });
} catch (error) {
  await send({ type: 'failed', reason: String(error instanceof Error ? error.message : error), ms: since() });
  process.exit(1);
}
const setupMs = since();
check.phase = 'app';

// About one tunnel in twenty comes up and then forwards nothing, so a lane counts as ready only after an answer.
const exitIp = await Promise.any(
  ECHO.map(async (url) => {
    const res = await mixFetch(url, { signal: AbortSignal.timeout(25_000) });
    const ip = (await res.text()).trim();
    if (!res.ok || !/^[0-9a-f.:]{7,45}$/i.test(ip)) throw new Error('no address');
    return ip;
  }),
).catch(() => null);
if (exitIp === null) {
  await send({ type: 'failed', reason: 'exit forwards nothing', ms: since() });
  process.exit(1);
}
await send({ type: 'ready', exitIp, exitAddress, setupMs, readyMs: since() });

process.on('message', (message: ToWorker) => void handle(message));

async function handle(m: ToWorker): Promise<void> {
  if (m.type === 'bypass') return send({ type: 'bypass', id: m.id, result: check.result() });
  const t = performance.now();
  const ms = () => Math.round(performance.now() - t);
  try {
    // An abort rejects here, but the request may still reach its destination.
    const res = await mixFetch(m.url, { ...m.init, signal: AbortSignal.timeout(m.timeoutMs) });
    await send({ type: 'response', id: m.id, status: res.status, body: await res.text(), ms: ms() });
  } catch (error) {
    const state = (await getTunnelState()).state;
    await send({ type: 'error', id: m.id, reason: String(error instanceof Error ? error.message : error), state, ms: ms() });
  }
}
