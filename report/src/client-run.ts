/**
 * The client as shipped, four wallets, live tunnels, about three minutes. Shows that (1) reads leave on each wallet's clock and
 * not when an app opens, (2) a killed tunnel is replaced with a fresh ticket, (3) without a mixnet nothing leaves at all.
 * Writes evidence/clock.json, lanes.jsonl, pool.jsonl, fail-closed.json, tunnel-config.json.
 */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bytesToHex, type Hex } from 'viem';
import { Books } from '@farebox/client/books';
import { BypassCheck } from '@farebox/client/bypass';
import { systemRandom } from '@farebox/client/clock';
import { Farebox } from '@farebox/client/farebox';
import { Lane } from '@farebox/client/lane';
import { Lanes, type LaneEvent } from '@farebox/client/lanes';
import { GATEWAY, PUBLIC_NODES } from '@farebox/client/pinned';
import { Rules } from '@farebox/client/rules';
import { balanceOfCall, COMMON_TOKENS } from '@farebox/client/tokens';

const bookFile = process.argv[2];
if (!bookFile) throw new Error('usage: client-run.ts BOOKFILE');
const save = (name: string, body: unknown) => writeFileSync(fileURLToPath(new URL(`../../evidence/${name}`, import.meta.url)), typeof body === 'string' ? body : JSON.stringify(body, null, 1) + '\n');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const main = new BypassCheck('app');
const wallets = Array.from({ length: 4 }, () => bytesToHex(randomBytes(20)));
const names = new Map<string, string>(wallets.map((w, i) => [w, `wallet ${i + 1}`]));
const name = (lane: string) => names.get(lane) ?? lane;

const events: LaneEvent[] = [];
const leaves: { at: number; lane: string; wallet: Hex | null; calls: string[]; why: string }[] = [];
const alive: { lane: Lane; exit: string }[] = [];
let broken = false;
let options: unknown;
const lanes = new Lanes({
  spawn: () => {
    // Broken: the tunnel can never come up, as on a network that blocks Nym.
    const lane = broken ? new Lane(6000, new URL('./no-mixnet-worker.ts', import.meta.url)) : new Lane();
    void lane.ready.then((r) => {
      options ??= r.options;
      alive.push({ lane, exit: r.exitIp });
    }, () => {});
    return lane;
  },
  random: systemRandom,
  onEvent: (e) => events.push(e),
});
const rules = new Rules({ declared: wallets, chain: 97, now: Date.now, recover: async () => '0x' });
const books = new Books(bookFile);
const MEAN = 20_000;
const farebox = new Farebox({
  chain: 97,
  gateway: GATEWAY,
  publicNode: PUBLIC_NODES[0],
  rules,
  lanes,
  books,
  now: Date.now,
  random: systemRandom,
  clockMeanMs: MEAN,
  known: Object.fromEntries(wallets.map((w) => [w, 1])),
  onLeave: (e) => leaves.push(e),
});
let beating = true;
const heart = setInterval(() => beating && void farebox.tick(), 250);

// ── 1. ten openings of an app that asks about all four wallets at once ──
const started = Date.now();
await sleep(20_000); // every wallet has had time for a first tunnel
const from = Date.now();
const LENGTH = 100_000;
const openings = Array.from({ length: 10 }, () => Math.random() * LENGTH).sort((a, b) => a - b);
let [answered, notYet] = [0, 0];
for (const o of openings) {
  await sleep(Math.max(0, from + o - Date.now()));
  const before = leaves.length;
  const calls = wallets.flatMap((w) => [
    { method: 'eth_getBalance', params: [w, 'latest'] },
    { method: 'eth_getTransactionCount', params: [w, 'latest'] },
    ...COMMON_TOKENS[97]!.map((t) => balanceOfCall(t, w)),
  ]);
  const t = Date.now();
  const out = await farebox.answer(calls.map((c, id) => ({ id, ...c })));
  answered += out.filter((a) => !a.error).length;
  notYet += out.filter((a) => a.error?.code === -32052).length;
  if (Date.now() - t > 200) throw new Error(`an opening waited for the network (${Date.now() - t} ms, ${leaves.length - before} requests)`);
}
await sleep(Math.max(0, from + LENGTH - Date.now()));
const inWindow = leaves.filter((l) => l.wallet !== null && l.at >= from && l.at < from + LENGTH).map((l) => l.at - from);
/** Requests about a wallet that left within 3 s after an opening. */
const near = (shift: number) => inWindow.filter((t) => openings.some((o) => (((t - o - shift) % LENGTH) + LENGTH) % LENGTH < 3000)).length;
const shifted = Array.from({ length: 2000 }, (_, i) => near(((i + 1) * LENGTH) / 2001));
const observed = near(0);
const lanesNow = lanes.list();
save('clock.json', {
  what: 'Four declared wallets on their own clocks, live tunnels. An app opened ten times and asked about all four at once.',
  clock: `mean ${MEAN / 1000} s, so that there is something to see in 100 s; the product uses 30 minutes`,
  at: new Date(started).toISOString(),
  openingsMs: openings.map(Math.round),
  leavesMs: leaves.filter((l) => l.wallet !== null).map((l) => ({ t: l.at - from, wallet: name(l.wallet!), calls: l.calls.length, why: l.why })),
  readsThatLeftBecauseAnAppAsked: leaves.filter((l) => l.wallet !== null && l.why !== 'clock').length,
  answersFromTheLastRefresh: answered,
  answersNotYetThere: notYet,
  requestsWithin3sAfterAnOpening: observed,
  expectedIfUnrelated: Math.round((shifted.reduce((s, x) => s + x, 0) / shifted.length) * 10) / 10,
  shareOfRandomShiftsWithAtLeastAsMany: Math.round((shifted.filter((x) => x >= observed).length / shifted.length) * 1000) / 1000,
});
const exits = lanesNow.map((l) => l.exit);

// ── 2. a tunnel dies with a request inside ──
beating = false;
await sleep(3000);
const target = wallets[0]!;
farebox.live(target);
const ask = (method = 'eth_getBalance') => farebox.answer([{ id: 1, method, params: [target, 'latest'] }]);
await ask();
const left = books.left();
const exit = lanes.list().find((l) => l.lane === target)!.exit;
const t0 = Date.now();
const pending = ask('eth_getTransactionCount');
await sleep(60);
alive.find((a) => a.exit === exit)!.lane.close();
const [afterKill] = await pending;
const replaced = { killedExit: exit, newExit: lanes.list().find((l) => l.lane === target)?.exit, msUntilAnswer: Date.now() - t0, ticketsUsed: left - books.left(), answered: afterKill?.error === undefined, answer: afterKill?.error?.message };

// ── 3. no mixnet at all ──
broken = true;
const ticketsBefore = books.left();
for (const a of alive) a.lane.close();
const t1 = Date.now();
const asked = Promise.all([farebox.answer([{ id: 1, method: 'eth_getStorageAt', params: [target, '0x1', 'latest'] }]), farebox.answer([{ id: 2, method: 'eth_getCode', params: [`0x${'12'.repeat(20)}`, 'latest'] }])]);
const refusals = (await asked).flat().map((a) => a.error);
clearInterval(heart);
save('fail-closed.json', {
  what: 'Every tunnel was killed while the client ran, and no new one could start. The endpoint answered with an error and this process opened no connection.',
  answers: refusals,
  secondsUntilAnswer: Math.round((Date.now() - t1) / 1000),
  ticketsSpentOnRequestsThatFoundTheirTunnelDead: ticketsBefore - books.left(),
  connectionsOfTheMainProcess: main.connections,
  pass: refusals.every((e) => e?.code === -32050) && main.connections.length === 0,
});
const line = (e: object) => JSON.stringify(e);
const seen = events.map((e) => ({ ...e, at: e.at - started, lane: name(e.lane) }));
save('lanes.jsonl', [{ what: 'one line per lane that carried requests: which wallet, which exit', exitsAllDifferent: new Set(exits).size === exits.length }, ...lanesNow.map((l) => ({ lane: name(l.lane), exit: l.exit }))].map(line).join('\n') + '\n');
save('pool.jsonl', [{ what: 'life of the tunnels in this run, ms since start', replaced }, ...seen].map(line).join('\n') + '\n');
save('tunnel-config.json', { what: 'options given to setupMixTunnel by every lane, as the lane reported them', options });
console.log(JSON.stringify({ observed, expected: shifted.reduce((s, x) => s + x, 0) / shifted.length, wallets: inWindow.length, answered, notYet, exits, replaced, refusals, mainSockets: main.connections.length }, null, 1));
lanes.closeAll();
process.exit(0);
