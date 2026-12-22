/** Spent tickets, the log and the issue list, in Postgres. */
import { createHash } from 'node:crypto';
import type { LogRow } from './log-row.ts';

export interface Db {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null; affectedRows?: number }>;
}
export type NewRow = Omit<LogRow, 'ticket_serial' | 'ticket_sig'> & { ticket_serial: Uint8Array | null; ticket_sig: Uint8Array | null };

const ticketHash = (epoch: number, serial: Uint8Array) => {
  const e = Buffer.alloc(4);
  e.writeUInt32BE(epoch);
  return createHash('sha256').update(e).update(serial).digest();
};
const hex = (b: unknown) => (b === null || b === undefined ? null : Buffer.from(b as Uint8Array).toString('hex'));

export class Store {
  readonly #db: Db;
  constructor(db: Db) {
    this.#db = db;
  }

  /** True for exactly one caller per ticket, however many ask at once. */
  async burn(epoch: number, serial: Uint8Array): Promise<boolean> {
    const sql = 'insert into spent (ticket_hash, epoch) values ($1, $2) on conflict do nothing returning epoch';
    return (await this.#db.query(sql, [ticketHash(epoch, serial), epoch])).rows.length === 1;
  }
  async isSpent(epoch: number, serial: Uint8Array): Promise<boolean> {
    return (await this.#db.query('select 1 from spent where ticket_hash = $1', [ticketHash(epoch, serial)])).rows.length === 1;
  }

  async log(r: NewRow): Promise<void> {
    await this.#db.query(
      `insert into log (ref, t_ms, src_ip, is_exit, country, as_number, ja4, headers, body_bytes, chain, method, calls,
         auth, api_key, ticket_epoch, ticket_serial, ticket_sig, status, upstream_ms)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [r.ref, r.t_ms, r.src_ip, r.is_exit, r.country, r.as_number, r.ja4, JSON.stringify(r.headers), r.body_bytes, r.chain, r.method,
        JSON.stringify(r.calls), r.auth, r.api_key, r.ticket_epoch, r.ticket_serial, r.ticket_sig, r.status, r.upstream_ms],
    ); // prettier-ignore
  }
  /** The whole row of a ride, for whoever shows its ticket. */
  async rowOf(serial: Uint8Array): Promise<LogRow | null> {
    const { rows } = await this.#db.query('select * from log where ticket_serial = $1 and status <> 409 order by id limit 1', [serial]);
    return rows[0] ? toRow(rows[0]) : null;
  }
  async rows(fromMs: number, toMs: number): Promise<LogRow[]> {
    const { rows } = await this.#db.query('select * from log where t_ms between $1 and $2 order by id', [fromMs, toMs]);
    return rows.map(toRow);
  }
  /** What the public may see: minute, chain, method. Sorted by those three, so the order says nothing either. */
  async publicLog(sinceMs: number): Promise<{ minute: string; chain: number; method: string }[]> {
    const { rows } = await this.#db.query(
      `select floor(t_ms / 60000) as m, chain, method from log
       where t_ms >= $1 and status = 200 order by m desc, chain, method limit 500`,
      [sinceMs],
    );
    return rows.map((r) => ({ minute: new Date(Number(r.m) * 60_000).toISOString().slice(0, 16) + 'Z', chain: Number(r.chain), method: String(r.method) }));
  }

  /** Reserves the right to issue a book. A claim without a result frees itself after two minutes. */
  async claimBook(id: bigint, now: number): Promise<{ mine: boolean; tx: string | null; bad: boolean; at: number }> {
    const { rows } = await this.#db.query(
      `insert into issues (book_id, claimed_ms) values ($1, $2)
       on conflict (book_id) do update set claimed_ms = $2 where not issues.bad and issues.tx is null and issues.claimed_ms < $2 - 120000
       returning book_id`,
      [String(id), now],
    );
    if (rows.length) return { mine: true, tx: null, bad: false, at: now };
    const old = (await this.#db.query('select tx, bad, claimed_ms from issues where book_id = $1', [String(id)])).rows[0];
    return { mine: false, tx: (old?.tx as string | null) ?? null, bad: old?.bad === true, at: Number(old?.claimed_ms ?? 0) };
  }
  /** The transaction never got into a block and no node knows it: the book may be issued again. */
  async forgetIssue(id: bigint, tx: string): Promise<void> {
    await this.#db.query('update issues set tx = null, claimed_ms = 0 where book_id = $1 and tx = $2', [String(id), tx]);
  }
  /** Rows older than a week go, the exits' addresses with them. */
  async purge(now: number): Promise<void> {
    await this.#db.query('delete from log where t_ms < $1', [now - 7 * 86_400_000]);
  }
  async releaseBook(id: bigint): Promise<void> {
    await this.#db.query('update issues set claimed_ms = 0 where book_id = $1 and tx is null', [String(id)]);
  }
  async finishBook(id: bigint, result: { tx: string } | { bad: true }): Promise<void> {
    if ('tx' in result) await this.#db.query('update issues set tx = $2 where book_id = $1', [String(id), result.tx]);
    else await this.#db.query('update issues set bad = true where book_id = $1', [String(id)]);
  }

  /** Counts one use of a capped thing. False when the hour or the total is used up. */
  async take(name: string, perHour: number, total: number, now: number): Promise<boolean> {
    const hour = new Date(Math.floor(now / 3_600_000) * 3_600_000).toISOString();
    const { rows } = await this.#db.query(
      `insert into counters (name, hour, n)
         select $1::text, $2::timestamptz, 1 where (select coalesce(sum(n), 0) from counters where name = $1) < $4::int
       on conflict (name, hour) do update set n = counters.n + 1 where counters.n < $3::int
       returning n`,
      [name, hour, perHour, total],
    );
    return rows.length === 1;
  }
  async used(name: string, now: number): Promise<{ hour: number; total: number }> {
    const hour = new Date(Math.floor(now / 3_600_000) * 3_600_000).toISOString();
    const sql = `select coalesce(sum(n), 0) as total, coalesce(sum(n) filter (where hour = $2::timestamptz), 0) as hour from counters where name = $1`;
    const r = (await this.#db.query(sql, [name, hour])).rows[0]!;
    return { hour: Number(r.hour), total: Number(r.total) };
  }
}

function toRow(r: Record<string, unknown>): LogRow {
  const { t_ms, ticket_serial, ticket_sig, ...rest } = r;
  delete rest.id; // a running number would tell a reader how many rides there were
  return { ...rest, t_ms: Number(t_ms), ticket_serial: hex(ticket_serial), ticket_sig: hex(ticket_sig) } as LogRow;
}
