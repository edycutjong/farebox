/** The node's log as the attackers get it: one row per HTTP request, exactly as the gateway stored it. */
import type { Hex } from 'viem';

export interface LogRow {
  ref: string;
  t_ms: number;
  src_ip: string;
  is_exit: boolean | null;
  country: string | null;
  as_number: number | null;
  ja4: string | null;
  headers: Record<string, string>;
  body_bytes: number;
  chain: number;
  /** Method names of the calls in the request, or `head` for the free timetable. */
  method: string;
  calls: { id: unknown; method: string; params: unknown[] }[];
  auth: 'ticket' | 'key' | 'none';
  api_key: string | null;
  ticket_epoch: number | null;
  ticket_serial: string | null;
  ticket_sig: string | null;
  status: number;
  upstream_ms: number | null;
}
/** Given to the attacker for free: which client's lane 0 a request without a wallet came from. The label says nothing else. */
export type Tags = Record<string, string>;

/** An attacker names wallet pairs. `named` is its verdict, `score` its ranking. */
export interface Guess {
  a: Hex;
  b: Hex;
  score: number;
  named: boolean;
}
export type Attack = (rows: LogRow[], tags: Tags) => Guess[] | Promise<Guess[]>;

export const parseLog = (jsonl: string): LogRow[] =>
  jsonl
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LogRow);
