/** Runs inside ci/firewall.sh. Exit code 0: flows passed and the direct call was stopped. 1: they did not. 3: no tunnel through this gateway. */
import { BypassCheck } from '@farebox/client/bypass';
import { Lane } from '@farebox/client/lane';
import { Chain } from '@farebox/client/chain';
import { readRecord } from '@farebox/client/record';
import { AGENT_ID, BOOKS, CHAIN_ID, GATEWAY, PUBLIC_NODES } from '@farebox/client/pinned';
import { gatewayHead, rpcRequest } from '@farebox/client/wire';

const main = new BypassCheck('app');
/** A direct call, as a careless library would make it. */
const direct = () =>
  fetch(PUBLIC_NODES[0], { ...rpcRequest([{ method: 'eth_blockNumber', params: [] }]).init, signal: AbortSignal.timeout(8000) }).then(
    (r) => `REACHED the node, status ${r.status}`,
    (e: Error & { cause?: { code?: string } }) => `stopped (${e.cause?.code ?? e.name})`,
  );
const lane = new Lane(60_000);
let exit = '';
try {
  exit = (await lane.ready).exitIp;
} catch (e) {
  console.log('tunnel:', e instanceof Error ? e.message : e);
  process.exit(3);
}
let pass = true;
const flow = async (name: string, url: string, init: Parameters<Lane['fetch']>[1], good: (body: string) => boolean) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await lane.fetch(url, init, 30_000);
      const ok = r.status === 200 && good(r.body);
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${new URL(url).host}  ${r.status}  ${r.ms} ms`);
      pass &&= ok;
      return;
    } catch (e) {
      console.log(`again ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  pass = false;
  console.log(`FAIL  ${name}: no answer`);
};
await flow('gateway health', `${GATEWAY}/api/health`, { method: 'GET' }, (b) => b.includes('"epoch"'));
await flow('free timetable', gatewayHead(GATEWAY, CHAIN_ID), { method: 'GET' }, (b) => b.length > 20);
for (const n of PUBLIC_NODES) await flow('contract chain, block number', n, rpcRequest([{ method: 'eth_blockNumber', params: [] }]).init, (b) => b.includes('"result":"0x'));
for (const n of PUBLIC_NODES) {
  const record = await readRecord(new Chain(lane, [n], BOOKS), AGENT_ID).then((r) => r.name, (e: Error) => `error: ${e.message}`);
  const ok = !record.startsWith('error');
  pass &&= ok;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ERC-8004 record of the gateway  ${new URL(n).host}  ${record}`);
}
await flow('echo', 'https://api.ipify.org', { method: 'GET' }, (b) => b.trim() === exit);

const worker = await lane.bypass();
const allowed = ['validator.nymtech.net', process.env.ENTRY_HOST];
const others = worker.connections.map((c) => c.host).filter((h) => !allowed.includes(h));
console.log(`${worker.bypass.length || others.length ? 'FAIL' : 'PASS'}  the lane opened connections to ${[...new Set(worker.connections.map((c) => `${c.host}:${c.port}`))].join(', ')} and nothing else`);
pass &&= worker.bypass.length === 0 && others.length === 0 && main.connections.length === 0;
console.log(`${main.connections.length ? 'FAIL' : 'PASS'}  the main process opened ${main.connections.length} connections`);

console.log('--- planted: a direct call to a BSC node, which has to fail');
const outcome = await direct();
const seen = [...new Set(main.connections.map((c) => `${c.host}:${c.port}`))];
const stopped = outcome.startsWith('stopped');
console.log(`${stopped ? 'PASS' : 'FAIL'}  firewall: ${outcome}`);
console.log(`${seen.length ? 'PASS' : 'FAIL'}  bypass check printed: FAIL, direct connections to ${seen.join(', ')}`);
pass &&= stopped && seen.length > 0;
console.log(pass ? 'RESULT PASS' : 'RESULT FAIL');
process.exit(pass ? 0 : 1);
