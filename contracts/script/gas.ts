/**
 * Whole-transaction gas of `buy` and `issue` for books of 10, 50 and 100 tickets, on a local fork of BSC testnet.
 * Needs Foundry. Compiles copies of the contract that differ only in TICKETS. Writes evidence/gas.json.
 */
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { createTestClient, http, parseEther, publicActions, toHex, walletActions, type Abi, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import * as t from '../../client/src/tickets.ts';

// A node that keeps recent state: the BNB Chain ones drop it within a minute or two, and the fork breaks.
const FORK = process.env.FORK_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const PORT = 8597;
const root = fileURLToPath(new URL('../..', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'farebox-gas-'));
symlinkSync(join(root, 'node_modules'), join(tmp, 'node_modules'));

function compile(n: number) {
  const dir = join(tmp, String(n));
  cpSync(join(root, 'contracts/src'), join(dir, 'src'), { recursive: true });
  cpSync(join(root, 'contracts/foundry.toml'), join(dir, 'foundry.toml'));
  const file = join(dir, 'src/FareboxBooks.sol');
  const source = readFileSync(file, 'utf8');
  if (!source.includes('TICKETS = 50;')) throw new Error('TICKETS not found');
  writeFileSync(file, source.replace('TICKETS = 50;', `TICKETS = ${n};`));
  execFileSync('forge', ['build'], { cwd: dir, stdio: 'ignore' });
  return (name: string) => {
    const a = JSON.parse(readFileSync(join(dir, `out/${name}.sol/${name}.json`), 'utf8'));
    return { abi: a.abi as Abi, bytecode: a.bytecode.object as Hex };
  };
}

const anvil = spawn('anvil', ['--port', String(PORT), '--fork-url', FORK, '--hardfork', 'prague', '--silent'], { stdio: 'ignore' });
try {
  const client = createTestClient({
    mode: 'anvil',
    chain: bscTestnet,
    account: privateKeyToAccount(generatePrivateKey()),
    transport: http(`http://127.0.0.1:${PORT}`, { timeout: 60_000, retryCount: 10, retryDelay: 500 }),
  })
    .extend(publicActions)
    .extend(walletActions);
  await client.setBalance({ address: client.account.address, value: parseEther('10') });
  const mined = async (hash: Hex) => {
    const r = await client.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`reverted: ${hash}`);
    return r;
  };
  const sk = t.randomScalar();
  const key = (k: bigint) => toHex(t.encodeG2(bls12_381.G2.Point.BASE.multiply(k)));
  const domain = { chainId: 97, contract: `0x${'fb'.repeat(20)}`, epoch: 0 } as const;
  const runs = [];
  for (const n of [10, 50, 100]) {
    const artifact = compile(n);
    const token = { ...artifact('TestDollar') };
    const tokenAddress = (await mined(await client.deployContract({ ...token, args: [] }))).contractAddress!;
    const books = artifact('FareboxBooks');
    const { timestamp } = await client.getBlock();
    const args = [tokenAddress, parseEther('1'), `0x${'be'.repeat(20)}`, timestamp, key(sk), key(sk + 1n)];
    const deployed = await mined(await client.deployContract({ ...books, args }));
    const address = deployed.contractAddress!;
    const call = async (to: Hex, abi: Abi, functionName: string, args: unknown[]) =>
      Number((await mined(await client.writeContract({ address: to, abi, functionName, args }))).gasUsed);
    await call(tokenAddress, token.abi, 'mint', [client.account.address, parseEther('100')]);
    await call(tokenAddress, token.abi, 'approve', [address, parseEther('100')]);
    const run = async (id: bigint) => {
      const points = Array.from({ length: n }, () => t.sealTicket(domain).blinded);
      const hex = (ps: t.G1Point[]) => `0x${ps.map((p) => toHex(t.encodeG1(p)).slice(2)).join('')}`;
      const blinded = hex(points);
      const buy = await call(address, books.abi, 'buy', [0, blinded]);
      return { buy, issue: await call(address, books.abi, 'issue', [id, blinded, hex(points.map((p) => t.blindSign(p, sk)))]) };
    };
    runs.push({ tickets: n, deploy: Number(deployed.gasUsed), firstBook: await run(1n), laterBook: await run(2n) });
  }
  const out = {
    what: 'gas used by whole transactions of FareboxBooks, compiled with three book sizes; the product uses 50',
    where: 'local fork of BSC testnet (anvil, hardfork prague), not the live testnet',
    command: 'npm run gas',
    date: new Date().toISOString().slice(0, 10),
    runs,
  };
  writeFileSync(join(root, 'evidence/gas.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(runs, null, 2));
} finally {
  anvil.kill();
  rmSync(tmp, { recursive: true, force: true });
}
