/** The five flows whose time is compared, built the same way for both paths. */
import { encodeFunctionData, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Books } from '@farebox/client/books';
import { ABI } from '@farebox/client/chain';
import type { LaneInit } from '@farebox/client/lane';
import type { Call } from '@farebox/client/names';
import { AGENT_ID, CHAIN_ID, GATEWAY, PUBLIC_NODES, REGISTRY } from '@farebox/client/pinned';
import { balanceOfCall, COMMON_TOKENS } from '@farebox/client/tokens';
import { gatewayRpc, rpcRequest } from '@farebox/client/wire';

export const RUNS = 7;
export const payer = privateKeyToAccount(generatePrivateKey());
export const WALLET = payer.address.toLowerCase() as Hex;

/** A transfer of nothing to itself. The gateway's drip of test gas pays for nine of them. */
export const signedTransfer = (nonce: number) => payer.signTransaction({ to: WALLET, value: 0n, gas: 21_000n, gasPrice: 100_000_000n, nonce, chainId: CHAIN_ID, type: 'legacy' });

export interface Flow {
  name: string;
  host: string;
  request: (run: number) => Promise<{ url: string; init: LaneInit; read: (body: string) => { result?: unknown; error?: { message: string } }[] }>;
}
export const askForGas: Call = { method: 'farebox_drip', params: [WALLET] };
export function flows(books: Books, firstNonce = 0): Flow[] {
  const ticketed = (name: string, call: (run: number) => Promise<Call> | Call): Flow => ({
    name,
    host: new URL(GATEWAY).host,
    async request(run) {
      const ticket = books.spend();
      if (ticket === null) throw new Error('no tickets left');
      return { url: gatewayRpc(GATEWAY, CHAIN_ID), ...rpcRequest([await call(run)], { authorization: ticket }) };
    },
  });
  const record = encodeFunctionData({ abi: ABI, functionName: 'tokenURI', args: [AGENT_ID] });
  return [
    ticketed('eth_blockNumber', () => ({ method: 'eth_blockNumber', params: [] })),
    ticketed('eth_getBalance', () => ({ method: 'eth_getBalance', params: [WALLET, 'latest'] })),
    ticketed('eth_call balanceOf', () => balanceOfCall(COMMON_TOKENS[97]![1]!, WALLET)),
    ticketed('eth_sendRawTransaction', async (run) => ({ method: 'eth_sendRawTransaction', params: [await signedTransfer(firstNonce + run)] })),
    {
      name: 'ERC-8004 record read',
      host: new URL(PUBLIC_NODES[0]).host,
      request: async () => ({ url: PUBLIC_NODES[0], ...rpcRequest([{ method: 'eth_call', params: [{ to: REGISTRY, data: record }, 'latest'] }]) }),
    },
  ];
}
export interface Timed {
  flow: string;
  host: string;
  firstRequestToThisHost: number | null;
  ms: number[];
  answer: string;
}
/** Times every flow one request at a time. The first request to a host sets up the connection, so it is kept apart. */
export async function time(list: Flow[], send: (url: string, init: LaneInit) => Promise<{ status: number; body: string; ms: number }>, retry: () => Promise<void>): Promise<Timed[]> {
  const hosts = new Set<string>();
  const out: Timed[] = [];
  for (const f of list) {
    const t: Timed = { flow: f.name, host: f.host, firstRequestToThisHost: null, ms: [], answer: '' };
    for (let run = 0; t.ms.length < RUNS; run++) {
      if (run > RUNS + 6) throw new Error(`${f.name}: too many failures`);
      const { url, init, read } = await f.request(run);
      try {
        const r = await send(url, init);
        if (r.status !== 200) throw new Error(`status ${r.status}: ${r.body.slice(0, 100)}`);
        const [a] = read(r.body);
        t.answer = a!.error ? `refused by the node: ${a!.error.message.slice(0, 80)}` : 'answered';
        if (hosts.has(f.host)) t.ms.push(r.ms);
        else t.firstRequestToThisHost = r.ms;
        hosts.add(f.host);
      } catch {
        hosts.clear();
        await retry();
      }
    }
    out.push(t);
  }
  return out;
}
