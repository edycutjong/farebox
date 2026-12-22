/** The BNB Chain nodes behind the gateway. They see the question and our address, never the ticket or the exit. */
import type { Call } from '@farebox/client/names';

export const NODES: Record<number, string> = {
  97: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
  5611: 'https://opbnb-testnet-rpc.bnbchain.org',
  56: 'https://bsc-dataseed.bnbchain.org',
  204: 'https://opbnb-mainnet-rpc.bnbchain.org',
};
/** Mainnets are served for reading only. */
export const READ_ONLY = new Set([56, 204]);

export interface RpcAnswer {
  jsonrpc: '2.0';
  id: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}
export type Forward = (chain: number, calls: (Call & { id: unknown })[]) => Promise<RpcAnswer[]>;

const once: Forward = async (chain, calls) => {
  // Ids of our own, so the node behind us sees nothing the client chose except the question.
  const body = JSON.stringify(calls.map((c, i) => ({ jsonrpc: '2.0', id: i + 1, method: c.method, params: c.params })));
  const res = await fetch(NODES[chain]!, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(12_000) });
  const answers = (await res.json()) as RpcAnswer[] | RpcAnswer;
  if (!Array.isArray(answers)) throw new Error('the node refused the batch');
  return calls.map((c, i) => {
    const a = answers.find((x) => x.id === i + 1);
    if (!a) throw new Error('the node left a call out');
    return { jsonrpc: '2.0', id: c.id, ...(a.error ? { error: a.error } : { result: a.result ?? null }) };
  });
};

/** Now and then a node behind the public name does not have the newest state yet. */
const NOT_THERE_YET = /missing trie node|header not found|unknown block/i;

/** The ticket is spent by now, so an answer that only came too early is asked for once more. */
export const forward: Forward = async (chain, calls) => {
  const answers = await once(chain, calls);
  const again = calls.flatMap((c, i) => (c.method !== 'eth_sendRawTransaction' && NOT_THERE_YET.test(answers[i]!.error?.message ?? '') ? [i] : []));
  if (!again.length) return answers;
  await new Promise((r) => setTimeout(r, 300));
  const second = await once(chain, again.map((i) => calls[i]!)).catch(() => null);
  second?.forEach((a, k) => (answers[again[k]!] = a));
  return answers;
};

export async function ask<T>(chain: number, method: string, params: unknown[], via: Forward = forward): Promise<T> {
  const [a] = await via(chain, [{ id: 1, method, params }]);
  if (a!.error) throw new Error(a!.error.message);
  return a!.result as T;
}
