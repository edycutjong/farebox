/**
 * Does the gateway's own log tell a browser from a local client, or one machine from another? `node report/src/fingerprint.ts`
 * Needs the gateway's database (DATABASE_URL), so only its operator can run it. Read-only. Writes evidence/fingerprint.json, with no address of a caller.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const at = (name: string) => fileURLToPath(new URL(`../../evidence/${name}`, import.meta.url));
const read = <T>(name: string): T => JSON.parse(readFileSync(at(name), 'utf8')) as T;
const visits = read<{ date: string; runs: { counterExit: string; rideExit: string }[] }>('clean-browser.json');
const report = read<{ at: string; rows: { exit: string }[] }>('routing-report.json');
const db = new Pool({ connectionString: process.env.DATABASE_URL!, max: 1, options: '-c default_transaction_read_only=on' });

/** The request a program makes: its TLS fingerprint, its user-agent, and the names of its headers without the two that only a body has. */
const COUNT = `select ja4, headers->>'user-agent' as agent,
  (select string_agg(k, ', ' order by k) from jsonb_object_keys(headers) k where k not in ('content-length', 'content-type')) as headers,
  count(*)::int as requests, count(distinct src_ip)::int as addresses from log where`;
const looks = async (where: string, values: unknown[] = []) =>
  (await db.query(`${COUNT} ${where} group by 1, 2, 3 order by 4 desc`, values)).rows as { ja4: string; agent: string; headers: string; requests: number; addresses: number }[];
const near = (iso: string, before: number, after: number) => [Date.parse(iso) - before * 60_000, Date.parse(iso) + after * 60_000];

const through = await looks('is_exit');
const direct = await looks('is_exit = false');
const ofPage = await looks('is_exit and src_ip = any($1) and t_ms between $2 and $3', [visits.runs.flatMap((r) => [r.counterExit, r.rideExit]), ...near(visits.date, 25, 1)]);
const ofClient = await looks('is_exit and src_ip = any($1) and t_ms between $2 and $3', [[...new Set(report.rows.map((r) => r.exit))], ...near(report.at, 12, 12)]);
const span = (await db.query('select min(t_ms)::float8 as a, max(t_ms)::float8 as b from log where is_exit')).rows[0] as { a: number; b: number };
await db.end();

const total = (rows: { requests: number }[]) => rows.reduce((n, r) => n + r.requests, 0);
const out = {
  what: 'what the programs that called our gateway look like to it: TLS fingerprint (JA4), user-agent and header names',
  where: "the gateway's own log on the live site; we know of no caller but ourselves",
  from: new Date(span.a).toISOString(),
  to: new Date(span.b).toISOString(),
  throughTheMixnet: { requests: total(through), looks: through },
  ofThose: { theFiveBrowserVisits: { requests: total(ofPage), looks: ofPage }, theReportRunOfTheLocalClient: { requests: total(ofClient), looks: ofClient } },
  direct: { requests: total(direct), looks: direct.map(({ ja4, agent, headers, requests }) => ({ ja4, agent, headers, requests })) },
};
writeFileSync(at('fingerprint.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
