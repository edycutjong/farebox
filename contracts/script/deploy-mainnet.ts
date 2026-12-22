/**
 * FareboxBooks on BSC mainnet, paid in USDT. Without `--send` this is a rehearsal on a local fork of mainnet with a key made on
 * the spot: nothing leaves this machine and nothing costs anything. With `--send` it spends real BNB, once, and is a
 * person's decision.
 *
 *   node contracts/script/deploy-mainnet.ts --price 1                       rehearsal
 *   MAINNET_KEY=… MAINNET_EPOCH_SK_0=… MAINNET_EPOCH_SK_1=… node contracts/script/deploy-mainnet.ts --price 1 --send
 *
 * `--price` is what one book of 50 requests costs, in USDT. The signing keys must be new ones: never the testnet pair.
 * Testnet software, not audited.
 */
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { createPublicClient, createTestClient, createWalletClient, formatEther, http, parseEther, toHex, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bsc } from 'viem/chains';
import { encodeG2 } from '../../client/src/tickets.ts';
import { artifact } from './deploy.ts';

/** Binance-Peg BSC-USD, 18 decimals. */
const USDT: Hex = '0x55d398326f99059fF775485246999027B3197955';
const MAINNET = 'https://bsc-dataseed.bnbchain.org';
const root = fileURLToPath(new URL('..', import.meta.url));

const { values: v } = parseArgs({ options: { price: { type: 'string' }, send: { type: 'boolean', default: false }, rpc: { type: 'string', default: MAINNET } } });
if (!v.price || !/^\d+(\.\d+)?$/.test(v.price) || Number(v.price) <= 0) throw new Error('--price is needed: USDT for one book of 50 requests');

execFileSync('forge', ['build', '--skip', 'test'], { cwd: root, stdio: 'ignore' });
const need = (name: string): Hex => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value as Hex;
};

const local = 'http://127.0.0.1:8598';
const anvil = v.send ? null : spawn('anvil', ['--port', '8598', '--fork-url', v.rpc, '--hardfork', 'prague', '--silent'], { stdio: 'ignore' });
try {
  const transport = http(v.send ? v.rpc : local, { retryCount: 20, retryDelay: 300, timeout: 60_000 });
  const chain = createPublicClient({ chain: bsc, transport });
  if ((await chain.getChainId()) !== bsc.id) throw new Error(`${v.send ? v.rpc : local} is not BSC mainnet`);
  const account = privateKeyToAccount(v.send ? need('MAINNET_KEY') : generatePrivateKey());
  if (!v.send) await createTestClient({ chain: bsc, transport, mode: 'anvil' }).setBalance({ address: account.address, value: parseEther('1') });

  // A rehearsal signs nothing anybody will use, so it takes keys made on the spot.
  const secret = (e: number) => (v.send ? BigInt(need(`MAINNET_EPOCH_SK_${e}`)) : BigInt(toHex(bls12_381.utils.randomSecretKey())));
  // Anybody who saw a testnet key must not be able to sign mainnet tickets.
  const testnet = [process.env.EPOCH_SK_0, process.env.EPOCH_SK_1].filter(Boolean).map((k) => BigInt(k!));
  if (v.send && [0, 1].some((e) => testnet.includes(secret(e)))) throw new Error('a mainnet signing key equals a testnet one: make new keys');
  const keys = [0, 1].map((e) => toHex(encodeG2(bls12_381.G2.Point.BASE.multiply(secret(e)))));
  const genesis = (await chain.getBlock()).timestamp - 60n;
  const gasPrice = await chain.getGasPrice();

  const wallet = createWalletClient({ chain: bsc, transport, account });
  const hash = await wallet.deployContract({ ...artifact('FareboxBooks'), args: [USDT, parseEther(v.price), account.address, genesis, keys[0], keys[1]] });
  const receipt = await chain.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error(`the deployment failed: ${hash}`);
  console.log(
    JSON.stringify(
      {
        where: v.send ? 'BSC mainnet' : 'rehearsal on a local fork of BSC mainnet: nothing was sent',
        contract: receipt.contractAddress,
        transaction: hash,
        operator: account.address,
        payToken: USDT,
        priceUsdt: v.price,
        genesis: String(genesis),
        gas: Number(receipt.gasUsed),
        gasPriceGwei: Number(gasPrice) / 1e9,
        costBnbAtThatPrice: formatEther(receipt.gasUsed * gasPrice),
      },
      null,
      2,
    ),
  );
} finally {
  anvil?.kill();
}
