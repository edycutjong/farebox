/**
 * Plays traces through real tunnels against the live gateway and saves what the gateway wrote down.
 * node report/src/linking/run.ts tune:key-mixnet tune:tickets-own-clock …   One after the other, on one warm pool of six tunnels.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { Books } from '@farebox/client/books';
import { Lane, type LaneInit } from '@farebox/client/lane';
import { GATEWAY } from '@farebox/client/pinned';
import { gatewayHead, gatewayRpc, rpcRequest } from '@farebox/client/wire';
import { Store } from '@farebox/gateway/store';
import { exitList } from '@farebox/gateway/env';
import { direct } from './direct.ts';
import type { LogRow } from './log.ts';
import { MODES, plan, TUNNELS, type Leaving, type Mode } from './plan.ts';
import { makeTrace, sha256, traceCsv, truthCsv, WINDOW_MS } from './trace.ts';

const jobs = process.argv.slice(2).map((j) => j.split(':') as [string, Mode]);
if (!jobs.length || jobs.some(([s, m]) => !s || !MODES.includes(m))) throw new Error(`usage: run.ts seed:mode …   modes: ${MODES.join(', ')}`);
const out = fileURLToPath(new URL('../../../evidence/linking/', import.meta.url));
const home = `${homedir()}/.config/farebox/rig`;
const keys = JSON.parse(readFileSync(`${homedir()}/.config/farebox/rig-keys.json`, 'utf8')) as string[];
const books = Array.from({ length: 24 }, (_, i) => new Books(`${home}/buyer-${String(i + 1).padStart(2, '0')}.json`));
const db = new Pool({ connectionString: process.env.DATABASE_URL! });
const store = new Store(db);
const isExit = exitList(Date.now);
isExit('');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const wait = (t: number) => sleep(Math.max(0, t - Date.now()));

// ── six tunnels, six different exits ──
// A tunnel carries one request per host at a time. Real users do not share a tunnel, so they never wait for each other; here they
// would, and the queue would blur the moments the attacker looks for. So the gateway has four names and each customer keeps to one.
const HOSTS = ['', '-2', '-3', '-4'].map((n) => GATEWAY.replace('farebox-bnb', `farebox-bnb${n}`));
interface Tunnel {
  lane: Lane;
  exit: string;
}
const tunnels: Tunnel[] = [];
const queues = new Map<string, Promise<unknown>>();
const starts: { ok: boolean; ms: number; reason?: string }[] = [];
async function open(i: number): Promise<Tunnel> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const t = Date.now();
    const lane = new Lane(45_000);
    try {
      const { exitIp } = await lane.ready;
      if (tunnels.some((x, k) => k !== i && x?.exit === exitIp)) throw new Error('exit already in use');
      await Promise.all(HOSTS.map((h) => lane.fetch(`${h}/api/health`, { method: 'GET' }, 30_000))); // names looked up, not logged
      starts.push({ ok: true, ms: Date.now() - t });
      return (tunnels[i] = { lane, exit: exitIp });
    } catch (e) {
      starts.push({ ok: false, ms: Date.now() - t, reason: e instanceof Error ? e.message : String(e) });
      lane.close();
    }
  }
  throw new Error('no usable tunnel in six tries');
}
const reopening = new Map<number, Promise<Tunnel>>();
const reopen = (i: number, dead: Tunnel) => {
  if (tunnels[i] !== dead) return reopening.get(i) ?? Promise.resolve(tunnels[i]!);
  if (!reopening.has(i)) {
    dead.lane.close();
    reopening.set(i, open(i).finally(() => reopening.delete(i)));
  }
  return reopening.get(i)!;
};

interface Sent {
  leave: number;
  sentAt: number;
  item: number;
  ref: string | null;
  status: number | null;
  error?: string;
}

/** A dying tunnel can hold requests for minutes, which blurs the moments the attacker looks for. Fixed before the freeze. */
const LATE_MS = 30_000;
/** Equal keys stay equal, and nobody can ride with them. */
const pseudonym = (key: string) => `key-${createHash('sha256').update(key).digest('hex').slice(0, 12)}`;

/** True when the run counts. */
async function play(seed: string, mode: Mode, seedIndex: number): Promise<boolean> {
  const trace = makeTrace(seed);
  const { leaving, refused } = await plan(trace, mode);
  const start = Date.now() + 1500;
  const sent: Sent[] = [];
  const bookOf = (customer: number) => books[seed.startsWith('quiet') ? (seedIndex * 6 + customer) % 24 : customer]!;
  const credential = (l: Leaving): Record<string, string> => {
    if (mode.startsWith('key')) return { 'x-api-key': keys[l.customer]! };
    const header = bookOf(l.customer).spend();
    if (header === null) throw new Error(`buyer of customer ${l.customer + 1} has no tickets left`);
    return { authorization: header };
  };
  // The slot of a customer in a tunnel: the emptiest one when the customer first shows up there.
  const slots = new Map<string, number>();
  const used = new Map<string, number>();
  for (const l of leaving) {
    const k = `${l.tunnel} ${l.customer}`;
    if (slots.has(k)) continue;
    const n = HOSTS.map((_, h) => used.get(`${l.tunnel} ${h}`) ?? 0);
    const h = n.indexOf(Math.min(...n));
    slots.set(k, h);
    used.set(`${l.tunnel} ${h}`, n[h]! + 1);
  }
  const once = async (l: Leaving, item: number): Promise<boolean> => {
    const s: Sent = { leave: start + l.t, sentAt: Date.now(), item, ref: null, status: null };
    sent.push(s);
    const door = l.tunnel < 0 ? GATEWAY : HOSTS[slots.get(`${l.tunnel} ${l.customer}`)!]!;
    const [url, init]: [string, LaneInit] = l.calls.length ? [gatewayRpc(door, 97), rpcRequest(l.calls, credential(l)).init] : [gatewayHead(door, 97), { method: 'GET' }];
    const tunnel = tunnels[l.tunnel];
    try {
      const r = l.tunnel < 0 ? await direct(url, init) : await tunnel!.lane.fetch(url, init, 20_000);
      Object.assign(s, { ref: r.ref, status: r.status });
      return r.status === 200;
    } catch (e) {
      s.error = e instanceof Error ? e.message : String(e);
      if (tunnel) await reopen(l.tunnel, tunnel);
      return false;
    }
  };
  let unanswered = 0;
  await Promise.all(
    leaving.map(async (l, item) => {
      await wait(start + l.t);
      const work = async () => {
        for (let a = 0; a < 4; a++) if (await once(l, item)) return;
        unanswered++;
      };
      if (l.tunnel < 0) return work();
      // One request at a time per slot, in the order in which they were due.
      const slot = `${l.tunnel} ${slots.get(`${l.tunnel} ${l.customer}`)!}`;
      const turn = (queues.get(slot) ?? Promise.resolve()).then(work);
      queues.set(slot, turn.catch(() => {}));
      return turn;
    }),
  );
  await sleep(1500);
  const inWindow = (await store.rows(start - 3000, Date.now() + 3000)).filter((r) => r.method !== 'issue' && r.chain === 97);

  // ── what the attacker gets for free: which client's lane 0 each nameless request came from ──
  const label = (customer: number) => createHash('sha256').update(`${seed} ${mode} ${customer} ${keys[0]}`).digest('hex').slice(0, 8);
  const byRef = new Map(sent.filter((s) => s.ref).map((s) => [s.ref!, s]));
  const tags: { ref: string; client: string }[] = [];
  const lost = sent.filter((s) => s.ref === null && leaving[s.item]!.calls.length === 0);
  for (const r of inWindow) {
    if (r.method !== 'head') continue;
    const s = byRef.get(r.ref) ?? lost.filter((x) => x.sentAt <= r.t_ms + 500 && r.t_ms - x.sentAt < 25_000)[0];
    if (s) tags.push({ ref: r.ref, client: label(leaving[s.item]!.customer) });
  }
  // The gateway is public. Rows of anyone else who used it in these minutes are not ours to publish.
  const trafficOfOurs = new Set(tags.map((x) => x.ref));
  const wallets = trace.customers.flatMap((c) => c.wallets.map((w) => w.slice(2).toLowerCase()));
  const rows = inWindow.filter((r) => byRef.has(r.ref) || trafficOfOurs.has(r.ref) || (r.calls.length > 0 && wallets.some((w) => JSON.stringify(r.calls).toLowerCase().includes(w))));
  // The direct baseline leaves from one machine, so its address, place and network are replaced: one address per customer.
  // The second to fourth name of the gateway are the rig's own doing and would tell customers apart: all rows show the first.
  const clean = rows.map((raw): LogRow => {
    const r = { ...raw, api_key: raw.api_key && pseudonym(raw.api_key), headers: { ...raw.headers, host: new URL(GATEWAY).host } };
    if (mode !== 'key-direct') return { ...r, is_exit: isExit(r.src_ip) };
    return { ...r, src_ip: `203.0.113.${keys.indexOf(raw.api_key ?? '') + 100}`, is_exit: false, country: null, as_number: null };
  });
  const answered = new Set(sent.filter((s) => s.status === 200).map((s) => s.item));
  const planned = leaving.filter((l) => l.wallet !== null).length;
  const answeredPlanned = leaving.filter((l, i) => l.wallet !== null && answered.has(i)).length;
  const t = new Map(rows.map((r) => [r.ref, r.t_ms]));
  const late = (which: (l: Leaving) => boolean) => sent.filter((s) => s.ref && t.has(s.ref) && which(leaving[s.item]!)).map((s) => Math.round(t.get(s.ref!)! - s.leave));
  const ordered = late((l) => l.wallet !== null).sort((a, b) => a - b);
  const p95 = ordered[Math.floor(ordered.length * 0.95)] ?? Infinity;
  const meta = {
    seed,
    mode,
    at: new Date(start).toISOString(),
    windowMs: WINDOW_MS,
    truthSha256: sha256(truthCsv(trace)),
    plannedAboutWallets: planned,
    answeredAboutWallets: answeredPlanned,
    withoutWallet: leaving.length - planned,
    complete: answeredPlanned === planned && unanswered === 0,
    p95DelayMs: p95,
    late: p95 > LATE_MS,
    retries: sent.length - leaving.length,
    retryReasons: Object.entries(Object.groupBy(sent.filter((s) => s.status !== 200), (s) => s.error ?? `status ${s.status}`)).map(([reason, l]) => ({ reason, times: l!.length })),
    rowsInLog: rows.length,
    rowsOfOthersLeftOut: inWindow.length - rows.length,
    questionsRefusedByTheClient: refused,
    exits: mode === 'key-direct' ? [] : tunnels.map((x) => x.exit),
    note:
      mode === 'key-direct'
        ? 'All requests left from one machine. Source addresses are replaced with one documentation address per simulated customer; place and network are removed.'
        : 'The gateway was reached under four host names so that customers who share a tunnel do not wait for each other; every row shows the first name, because the others would tell customers apart.',
    /** From the moment a request should leave to the moment the gateway saw it, ms. Feeds the long log. */
    delaysMs: late((l) => l.wallet !== null),
    timetableDelaysMs: late((l) => l.wallet === null),
  };
  let dir = `${out}${seed}/`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}trace.csv`, traceCsv(trace));
  writeFileSync(`${dir}truth.csv`, truthCsv(trace));
  if (!meta.complete || meta.late || existsSync(`${dir}run-${mode}.json`)) {
    // Kept and scored too, so nobody has to believe we did not pick the cleaner run.
    dir += `${!meta.complete ? 'incomplete' : meta.late ? 'late' : 'again'}-${meta.at.replace(/\W/g, '')}/`;
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(`${dir}node-log-${mode}.jsonl`, clean.map((r) => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(`${dir}lane0-tags-${mode}.jsonl`, tags.map((x) => JSON.stringify(x)).join('\n') + '\n');
  writeFileSync(`${dir}run-${mode}.json`, JSON.stringify(meta, null, 1) + '\n');
  console.log(JSON.stringify({ seed, mode, complete: meta.complete, answered: `${answeredPlanned}/${planned}`, retries: meta.retries, why: meta.retryReasons, rows: rows.length, tags: tags.length, refused, late: meta.late, medianDelay: ordered[ordered.length >> 1], p95, timetable: [...meta.timetableDelaysMs].sort((a, b) => a - b)[meta.timetableDelaysMs.length >> 1], tookS: Math.round((Date.now() - start) / 1000) }));
  return meta.complete && !meta.late;
}

const seeds = [...new Set(jobs.map(([s]) => s))];
if (jobs.some(([, m]) => m !== 'key-direct')) await Promise.all(Array.from({ length: TUNNELS }, (_, i) => open(i)));
console.log('tunnels', tunnels.map((t) => t.exit).join(' '), 'starts', JSON.stringify(starts.map((s) => (s.ok ? s.ms : s.reason))));
for (const [seed, mode] of jobs) {
  const index = Number(/\d+$/.exec(seed)?.[0] ?? seeds.indexOf(seed));
  // A run that does not count is kept in a folder of its own and repeated, at most twice.
  for (let i = 0; i < 3; i++) if (await play(seed, mode, index).catch((e) => void console.log(JSON.stringify({ seed, mode, failed: e instanceof Error ? e.message : String(e) })))) break;
}
tunnels.forEach((t) => t.lane.close());
await db.end();
process.exit(0);
