/** How often BSC's nodes report that nobody paid a fee: `eth_feeHistory` of the last 1,000 blocks. Direct, no wallet in it. node report/src/fee-history.ts */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NODES = { 'BSC testnet': 'https://bsc-testnet-dataseed.bnbchain.org', 'BSC mainnet': 'https://bsc-dataseed.bnbchain.org' };
const [WINDOW, PERCENTILE] = [10, 20]; // what Foundry's cast asks for before it sends
const ask = async <T>(url: string, method: string, params: unknown[]): Promise<T> => {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const { result, error } = (await res.json()) as { result: T; error?: { message: string } };
  if (error) throw new Error(`${url} ${method}: ${error.message}`);
  return result;
};
const rows = [];
for (const [chain, url] of Object.entries(NODES)) {
  const top = Number(await ask<string>(url, 'eth_blockNumber', []));
  let rewards: bigint[] = [];
  for (let k = 0; k < 10; k++) rewards = [...(await ask<{ reward: string[][] }>(url, 'eth_feeHistory', ['0x64', `0x${(top - k * 100).toString(16)}`, [PERCENTILE]])).reward.map(([r]) => BigInt(r!)), ...rewards];
  const windows = rewards.length - WINDOW + 1;
  const empty = Array.from({ length: windows }, (_, i) => rewards.slice(i, i + WINDOW).every((r) => r === 0n)).filter(Boolean).length;
  rows.push({ chain, newest: top, blocks: rewards.length, blocksWithRewardZero: rewards.filter((r) => r === 0n).length, windowsOfTen: windows, windowsWithNothingElse: empty, gasPrice: Number(await ask<string>(url, 'eth_gasPrice', [])) });
}
const out = { what: `eth_feeHistory at the ${PERCENTILE}th percentile. When all of its last ${WINDOW} rewards are zero, cast send offers a tip of 1 wei, and BSC's nodes refuse a transaction that pays less than their minimum.`, at: new Date().toISOString(), rows };
writeFileSync(fileURLToPath(new URL('../../evidence/fee-history.json', import.meta.url)), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
