/** The shape of a request on its way out. The same for everyone, because a habit of a client would link its requests. */
import type { LaneInit } from './lane.ts';
import type { Call } from './names.ts';

export interface RpcAnswer {
  jsonrpc: '2.0';
  id: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}
/** Random ids: a counter would show which requests come from one program. */
const randomId = () => crypto.getRandomValues(new Uint32Array(1))[0]!;

/** Always a list, always the same key order, always the same headers. */
export function rpcRequest(calls: readonly Call[], credential: Record<string, string> = {}): { init: LaneInit; read: (body: string) => RpcAnswer[] } {
  const sent = calls.map((c) => ({ jsonrpc: '2.0', id: randomId(), method: c.method, params: c.params }));
  return {
    init: { method: 'POST', headers: { 'content-type': 'application/json', ...credential }, body: JSON.stringify(sent) },
    read(body) {
      const got = JSON.parse(body) as RpcAnswer[];
      if (!Array.isArray(got)) throw new Error('expected a list of answers');
      return sent.map((s) => {
        const a = got.find((x) => x.id === s.id);
        if (!a) throw new Error('an answer is missing');
        return a;
      });
    },
  };
}
export const gatewayRpc = (gateway: string, chain: number) => `${gateway}/api/rpc/${chain}`;
export const gatewayHead = (gateway: string, chain: number) => `${gateway}/api/head/${chain}`;
