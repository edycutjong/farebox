/** Runs inside ci/firewall.sh. Exit code 0: flows passed and the direct call was stopped. 1: they did not. 3: no tunnel through this gateway. */
import { BypassCheck } from '@farebox/client/bypass';
import { Lane } from '@farebox/client/lane';
import { Chain } from '@farebox/client/chain';
import { readRecord } from '@farebox/client/record';
import { AGENT_ID, BOOKS, CHAIN_ID, GATEWAY, PUBLIC_NODES } from '@farebox/client/pinned';
import { gatewayHead, gatewayRpc, rpcRequest } from '@farebox/client/wire';
import { payer, signedTransfer, WALLET } from './calls.ts';

const main = new BypassCheck('app');
/** A direct call, as a careless library would make it. */
const direct = () =>
  fetch(PUBLIC_NODES[0], { ...rpcRequest([{ method: 'eth_blockNumber', params: [] }]).init, signal: AbortSignal.timeout(8000) }).then(
    (r) => `REACHED the node, status ${r.status}`,
    (e: Error & { cause?: { code?: string } }) => `stopped (${e.cause?.code ?? e.name})`,
  );
/**
 * Tickets for the paid flows, from a secret of the repository: `{ "firstRun": n, "headers": [...] }`, bought with our own keys.
 * A ticket works once and CI keeps nothing between runs, so each run takes the slot of its own number. No slot left, or no secret: NOT RUN, never PASS.
 */
const SLOT = 6;
const secret = process.env.FAREBOX_CI_TICKETS ? (JSON.parse(process.env.FAREBOX_CI_TICKETS) as { firstRun: number; headers: string[] }) : null;
const slot = secret ? Number(process.env.CI_RUN_NUMBER) - secret.firstRun : -1;
const tickets = secret && slot >= 0 && process.env.CI_RUN_ATTEMPT === '1' ? secret.headers.slice(slot * SLOT, (slot + 1) * SLOT) : [];
const why = !secret ? 'this run has no access to the secret with test tickets' : process.env.CI_RUN_ATTEMPT !== '1' ? 'a repeated run would use its tickets twice' : 'the test tickets are used up';

let lane = new Lane(60_000);
let exit = '';
try {
  exit = (await lane.ready).exitIp;
} catch (e) {
  console.log('tunnel:', e instanceof Error ? e.message : e);
  process.exit(3);
}
let pass = true;
type Init = Parameters<Lane['fetch']>[1];
const flow = async (name: string, url: string, init: Init | (() => Init), good: (body: string) => boolean, status = 200) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await lane.fetch(url, typeof init === 'function' ? init() : init, 30_000);
      const ok = r.status === status && good(r.body);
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

// The purchase route: a wallet without funds, so the node refuses the transaction. That it answers is the point here.
const tx = await payer.signTransaction({ to: BOOKS, value: 0n, gas: 80_000n, gasPrice: 100_000_000n, nonce: 0, chainId: CHAIN_ID, type: 'legacy' });
await flow('purchase broadcast, refused for lack of funds', PUBLIC_NODES[0], rpcRequest([{ method: 'eth_sendRawTransaction', params: [tx] }]).init, (b) => b.includes('insufficient funds'));
await flow('request to issue a book (book 1 is issued, so it answers with that transaction)', `${GATEWAY}/api/issue/1`, { method: 'POST' }, (b) => b.includes('"tx":"0x'));

const workers = [await lane.bypass()];
if (tickets.length < SLOT) {
  console.log(`NOT RUN  ticketed rides: ${why}`);
  // On GitHub this line becomes a yellow note on the run's own page, so a green tick cannot hide it.
  if (process.env.CI_RUN_NUMBER) console.log(`::warning title=Ticketed rides not run::${why}`);
} else {
  // A purchase never shares its tunnel with a ride, so the rides get a new one through the same entry gateway.
  lane.close();
  for (let attempt = 0; ; attempt++) {
    lane = new Lane(60_000);
    const up = await lane.ready.then(() => true, () => false);
    if (up) break;
    lane.close();
    if (attempt === 2) {
      console.log('FAIL  no second tunnel for the rides');
      process.exit(1);
    }
  }
  const paid = (method: string, params: unknown[]) => () => {
    const authorization = tickets.shift();
    if (!authorization) throw new Error('no tickets left for this run');
    return rpcRequest([{ method, params }], { authorization }).init;
  };
  const rpc = gatewayRpc(GATEWAY, CHAIN_ID);
  await flow('ticketed read', rpc, paid('eth_getBalance', [WALLET, 'latest']), (b) => b.includes('"result":"0x'));
  await flow('ticketed transaction broadcast, refused for lack of funds', rpc, paid('eth_sendRawTransaction', [await signedTransfer(0)]), (b) => b.includes('insufficient funds'));
  workers.push(await lane.bypass());
}

const connections = workers.flatMap((w) => w.connections);
const around = workers.flatMap((w) => w.bypass);
const allowed = ['validator.nymtech.net', process.env.ENTRY_HOST];
const others = connections.map((c) => c.host).filter((h) => !allowed.includes(h));
console.log(`${around.length || others.length ? 'FAIL' : 'PASS'}  ${workers.length === 1 ? 'the lane' : 'both lanes'} opened connections to ${[...new Set(connections.map((c) => `${c.host}:${c.port}`))].join(', ')} and nothing else`);
pass &&= around.length === 0 && others.length === 0 && main.connections.length === 0;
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
