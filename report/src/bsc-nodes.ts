/** How BSC testnet nodes answer the same contract read at different blocks. Direct calls, no wallet involved. Writes evidence/bsc-nodes.json. */
import { writeFileSync } from 'node:fs';

const NODES = ['https://bsc-testnet-dataseed.bnbchain.org', 'https://data-seed-prebsc-1-s1.bnbchain.org:8545', 'https://data-seed-prebsc-2-s1.bnbchain.org:8545', 'https://bsc-testnet-rpc.publicnode.com', 'https://bsc-testnet.drpc.org'];
const ROUNDS = 4;
const READ = { to: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd', data: '0x313ce567' }; // decimals() of the testnet USDT
const rpc = async (node: string, method: string, params: unknown[]): Promise<{ result?: unknown; error?: { message: string } }> => {
  try {
    const r = await fetch(node, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(10_000) });
    return (await r.json()) as { result?: unknown; error?: { message: string } };
  } catch (e) {
    return { error: { message: e instanceof Error ? e.name : String(e) } };
  }
};
const results = await Promise.all(
  NODES.map(async (node) => {
    const seen: Record<string, Record<string, number>> = {};
    const note = (at: string, a: { result?: unknown; error?: { message: string } }) => {
      const said = a.error ? a.error.message.replace(/ [0-9a-f]{64}.*/, '').slice(0, 60) : 'answered';
      (seen[at] ??= {})[said] = (seen[at][said] ?? 0) + 1;
    };
    for (let round = 0; round < ROUNDS; round++) {
      for (const tag of ['latest', 'safe', 'finalized']) note(tag, await rpc(node, 'eth_call', [READ, tag]));
      const head = await rpc(node, 'eth_getBlockByNumber', ['finalized', false]);
      const final = Number((head.result as { number?: string } | undefined)?.number ?? NaN);
      for (const back of [0, 50, 100, 200]) note(`finalized block by number, ${back} back`, await rpc(node, 'eth_call', [READ, `0x${(final - back).toString(16)}`]));
    }
    return { node: new URL(node).host, seen };
  }),
);
writeFileSync(new URL('../../evidence/bsc-nodes.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), call: 'decimals() of one token', rounds: ROUNDS, results }, null, 1) + '\n');
for (const r of results) console.log(r.node, JSON.stringify(r.seen));
