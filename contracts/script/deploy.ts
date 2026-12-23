/**
 * Deploys the test token and FareboxBooks. `node contracts/script/deploy.ts --rpc URL`
 * The two addresses follow from the deployer's first two transactions, so a local fork and the live testnet get the same ones.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { createPublicClient, createWalletClient, http, parseEther, toHex, type Abi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { encodeG2 } from '../../client/src/tickets.ts';
import { BOOKS, TOKEN } from '../../client/src/pinned.ts';

export const GENESIS = 1_797_897_600n; // 22 December 2026, 00:00 UTC
const root = fileURLToPath(new URL('..', import.meta.url));
export function artifact(name: string): { abi: Abi; bytecode: Hex } {
  const a = JSON.parse(readFileSync(`${root}out/${name}.sol/${name}.json`, 'utf8')) as { abi: Abi; bytecode: { object: Hex } };
  return { abi: a.abi, bytecode: a.bytecode.object };
}
const env = (name: string): Hex => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v as Hex;
};

export async function deploy(rpc: string) {
  execFileSync('forge', ['build', '--skip', 'test'], { cwd: root, stdio: 'ignore' });
  const account = privateKeyToAccount(env('DEPLOYER_KEY'));
  const chain = createPublicClient({ chain: bscTestnet, transport: http(rpc) });
  const wallet = createWalletClient({ chain: bscTestnet, transport: http(rpc), account });
  // A fork of BSC testnet made since 23 December 2026 has both contracts already.
  const there = await Promise.all(([TOKEN, BOOKS] as Hex[]).map(async (address) => ((await chain.getCode({ address })) ?? '0x') !== '0x'));
  if (there.every(Boolean)) return { operator: account.address, token: { address: TOKEN }, books: { address: BOOKS } };
  const nonce = await chain.getTransactionCount({ address: account.address });
  if (nonce !== 0) throw new Error(`the deployer has sent ${nonce} transactions; the pinned addresses need its first two`);
  const key = (e: number) => toHex(encodeG2(bls12_381.G2.Point.BASE.multiply(BigInt(env(`EPOCH_SK_${e}`)))));
  const put = async (name: string, args: unknown[], expected: Hex) => {
    const hash = await wallet.deployContract({ ...artifact(name), args });
    const r = await chain.waitForTransactionReceipt({ hash });
    if (r.status !== 'success' || r.contractAddress?.toLowerCase() !== expected) throw new Error(`${name} did not land at ${expected}`);
    return { hash, gas: Number(r.gasUsed), address: expected };
  };
  const token = await put('TestDollar', [], TOKEN);
  const books = await put('FareboxBooks', [TOKEN, parseEther('1'), account.address, GENESIS, key(0), key(1)], BOOKS);
  return { operator: account.address, token, books };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { rpc: { type: 'string' } } });
  if (!values.rpc) throw new Error('--rpc is needed');
  console.log(JSON.stringify(await deploy(values.rpc), null, 2));
}
