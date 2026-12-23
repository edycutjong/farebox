/**
 * One real transaction on the live BSC testnet that left through the mixnet, before our contract has any gas: a throwaway wallet registers itself
 * in the ERC-8004 registry, MegaFuel pays. It is NOT a ticket purchase. It shows that a signed transaction gets from a lane into a block.
 * node report/src/live-write.ts      writes evidence/live-write.json
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encodeFunctionData, parseAbi, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { BypassCheck } from '@farebox/client/bypass';
import { Lane } from '@farebox/client/lane';
import { CHAIN_ID, PUBLIC_NODES, REGISTRY } from '@farebox/client/pinned';
import { rpcRequest } from '@farebox/client/wire';

const MEGAFUEL = 'https://bsc-megafuel-testnet.nodereal.io/';
const main = new BypassCheck('app');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Used for this one transaction and forgotten: the key is never written anywhere.
const wallet = privateKeyToAccount(generatePrivateKey());
const data = encodeFunctionData({ abi: parseAbi(['function register(string)']), functionName: 'register', args: ['data:application/json,{"name":"farebox routing test","description":"A throwaway wallet. Sent through the Nym mixnet, gas paid by MegaFuel."}'] });

let lane!: Lane;
let exit = '';
for (let attempt = 0; attempt < 4 && !exit; attempt++) {
  lane = new Lane(60_000);
  exit = await lane.ready.then((r) => r.exitIp, () => '');
  if (!exit) lane.close();
}
if (!exit) throw new Error('no tunnel');
const calls: { host: string; method: string; ms: number }[] = [];
const ask = async <T>(url: string, method: string, params: unknown[]): Promise<T> => {
  const { init, read } = rpcRequest([{ method, params }]);
  // MegaFuel takes one call, not a list.
  const single = JSON.stringify((JSON.parse(init.body as string) as object[])[0]);
  const r = await lane.fetch(url, url === MEGAFUEL ? { ...init, body: single } : init, 40_000);
  calls.push({ host: new URL(url).host, method, ms: r.ms });
  const a = url === MEGAFUEL ? (JSON.parse(r.body) as { result?: unknown; error?: { message: string } }) : read(r.body)[0]!;
  if (a.error) throw new Error(`${method}: ${a.error.message}`);
  return a.result as T;
};
const gas = 1_000_000n;
const offer = await ask<{ sponsorable: boolean; sponsorName?: string }>(MEGAFUEL, 'pm_isSponsorable', [{ from: wallet.address, to: REGISTRY, value: '0x0', data, gas: `0x${gas.toString(16)}` }]);
if (!offer.sponsorable) throw new Error('MegaFuel does not sponsor this call today');
const raw = await wallet.signTransaction({ to: REGISTRY as Hex, data, gas, gasPrice: 0n, nonce: 0, chainId: CHAIN_ID, type: 'legacy' });
const hash = await ask<Hex>(MEGAFUEL, 'eth_sendRawTransaction', [raw]);
interface Receipt { status: Hex; blockNumber: Hex; gasUsed: Hex }
const wait = async (): Promise<Receipt | null> => {
  for (let i = 0; i < 20; i++) {
    await sleep(1500);
    const r = await ask<Receipt | null>(PUBLIC_NODES[0], 'eth_getTransactionReceipt', [hash]).catch(() => null);
    if (r) return r;
  }
  return null;
};
const receipt = await wait();
const worker = await lane.bypass();
lane.close();
const pass = receipt?.status === '0x1' && main.connections.length === 0 && worker.bypass.length === 0;
const out = {
  what: 'Sponsored, not a ticket purchase: a throwaway wallet registered itself in the ERC-8004 registry on the live BSC testnet. Signed here, sent and confirmed through one Nym tunnel, gas paid by MegaFuel.',
  at: new Date().toISOString(),
  transaction: hash,
  explorer: `https://testnet.bscscan.com/tx/${hash}`,
  from: wallet.address,
  to: REGISTRY,
  status: receipt?.status ?? 'no receipt',
  block: receipt ? Number(receipt.blockNumber) : null,
  gasUsed: receipt ? Number(receipt.gasUsed) : null,
  exit,
  calls,
  directConnections: { mainProcess: main.connections.length, lane: worker.bypass },
  pass,
};
writeFileSync(fileURLToPath(new URL('../../evidence/live-write.json', import.meta.url)), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
process.exit(pass ? 0 : 1);
