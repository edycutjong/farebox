/**
 * Everything that puts books on sale on BSC testnet, once the deployer holds test BNB: `npm run go-live`.
 * Deploys the two contracts at their pinned addresses, gives the relay its share, and opens the ERC-8004 record.
 * The gateway notices the contract by itself within a minute. Safe to run again: finished steps are skipped.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, formatEther, http, parseEther, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { BOOKS, AGENT_ID } from '../../client/src/pinned.ts';
import { deploy } from './deploy.ts';

const RPC = 'https://bsc-testnet-rpc.publicnode.com';
const SHARE = parseEther('0.15');
const deployer = privateKeyToAccount(process.env.DEPLOYER_KEY as Hex);
const relay = privateKeyToAccount(process.env.RELAY_KEY as Hex);
const chain = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const wallet = createWalletClient({ chain: bscTestnet, transport: http(RPC), account: deployer });

const code = await chain.getCode({ address: BOOKS });
if (!code || code === '0x') {
  const have = await chain.getBalance({ address: deployer.address });
  if (have < SHARE + parseEther('0.01')) throw new Error(`the deployer ${deployer.address} holds ${formatEther(have)} tBNB; send it 0.3 test BNB first`);
  console.log(await deploy(RPC));
} else console.log('contract already on the chain');
if ((await chain.getBalance({ address: relay.address })) < SHARE / 3n) {
  const hash = await wallet.sendTransaction({ to: relay.address, value: SHARE });
  await chain.waitForTransactionReceipt({ hash });
  console.log('relay funded', hash);
}
execFileSync('node', [fileURLToPath(new URL('../../gateway/script/register.ts', import.meta.url)), '--id', String(AGENT_ID), '--open'], { stdio: 'inherit' });
console.log('on sale. Check https://farebox-bnb.vercel.app/api/health, then run: node report/src/web-live.ts 5');
