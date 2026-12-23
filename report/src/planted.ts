/** Proof that the bypass check works: direct requests planted on purpose, each of which has to be caught. Writes evidence/planted.json. */
import { resolve4 } from 'node:dns/promises';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPublicClient, custom, encodeErrorResult, parseAbi } from 'viem';
import { BypassCheck } from '@farebox/client/bypass';
import { Lane } from '@farebox/client/lane';

const check = new BypassCheck('app');
const caught = () => [...new Set(check.connections.map((c) => `${c.host}:${c.port}`))];
const results: { where: string; planted: string; caught: string[]; verdict: string }[] = [];
const verdict = (list: string[]) => (list.length ? `FAIL, direct connections to ${list.join(', ')}` : 'PASS');

// 1. In the main process, which opens nothing in normal use.
await fetch('https://bsc-testnet-rpc.publicnode.com', { method: 'POST' }).catch(() => {});
results.push({ where: 'main process', planted: 'fetch() to bsc-testnet-rpc.publicnode.com', caught: caught(), verdict: verdict(caught()) });

// 2. Only a question to a name server, no connection: it still tells somebody which node you are about to use.
const tcp = check.connections.length;
await resolve4('bsc-testnet-dataseed.bnbchain.org').catch(() => {});
const names = check.result().bypass.filter((b) => b.startsWith('name lookup'));
results.push({ where: 'main process', planted: "dns.resolve4('bsc-testnet-dataseed.bnbchain.org')", caught: names, verdict: names.length ? `FAIL, ${names.join(', ')}` : 'PASS' });
if (check.connections.length !== tcp) throw new Error('the lookup was meant to open no connection');

// 3. In a lane worker, after its tunnel is up.
let worker;
for (let attempt = 0; attempt < 4 && !worker; attempt++) {
  const lane = new Lane(60_000, new URL('./planted-worker.ts', import.meta.url));
  try {
    await lane.ready;
    worker = await lane.bypass();
  } catch {
    // a tunnel that did not start; the next one
  }
  lane.close();
}
if (!worker) throw new Error('no tunnel for the worker test');
results.push({ where: 'lane worker', planted: 'fetch() to bsc-testnet-dataseed.bnbchain.org', caught: worker.bypass, verdict: verdict(worker.bypass) });

// 4. A contract that answers "look it up at this web address" (ERC-3668). viem follows that by itself unless told not to.
const abi = parseAbi(['error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData)', 'function balanceOf(address) view returns (uint256)']);
const to = `0x${'cc'.repeat(20)}` as const;
const revert = encodeErrorResult({ abi, errorName: 'OffchainLookup', args: [to, ['https://icanhazip.com/{sender}/{data}'], '0x', '0x00000000', '0x'] });
const transport = custom({ request: async () => Promise.reject(Object.assign(new Error('execution reverted'), { code: 3, data: revert })) }, { retryCount: 0 });
const lookups = async (ccipRead: false | undefined) => {
  const before = check.connections.length;
  const client = createPublicClient({ transport, ...(ccipRead === false ? { ccipRead } : {}) });
  await client.readContract({ address: to, abi, functionName: 'balanceOf', args: [to] }).catch(() => {});
  return check.connections.slice(before).map((c) => `${c.host}:${c.port}`);
};
const [off, on] = [await lookups(false), await lookups(undefined)];
const out = {
  what: 'Direct requests planted on purpose. FAIL is the right answer in every row of `planted`.',
  at: new Date().toISOString(),
  planted: results,
  contractThatAsksForALookup: { withCcipReadOff: { connections: off, verdict: verdict(off) }, viemDefault: { connections: on, verdict: verdict(on) } },
  allCaught: results.every((r) => r.caught.length > 0) && off.length === 0 && on.length > 0,
};
writeFileSync(fileURLToPath(new URL('../../evidence/planted.json', import.meta.url)), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
process.exit(out.allCaught ? 0 : 1);
