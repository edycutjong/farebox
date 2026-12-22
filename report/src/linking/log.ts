/** The node's log as the attackers get it: one row per HTTP request, exactly as the gateway stored it. */
import type { Hex } from 'viem';
import type { LogRow } from '@farebox/gateway/log-row';

export type { LogRow } from '@farebox/gateway/log-row';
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
