/**
 * The whole life of a book on a local fork of BSC testnet: deploy, buy, issue with the check on chain, pay, refund.
 * Then our 24 test buyers buy the books of the linking test. Writes evidence/book.json; tickets stay outside the repo.
 */
import { fork, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { cpus, homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { Books } from '@farebox/client/books';
import { ABI, Chain, sealBook } from '@farebox/client/chain';
import { systemRandom } from '@farebox/client/clock';
import { BOOKS, CHAIN_ID, TOKEN } from '@farebox/client/pinned';
import { createGateway } from '@farebox/gateway/app';
import { Issuer } from '@farebox/gateway/issuer';
import { forward } from '@farebox/gateway/nodes';
import { toNode } from '@farebox/gateway/server';
import { Store } from '@farebox/gateway/store';
import { deploy, GENESIS } from '../../contracts/script/deploy.ts';
import { loopback } from './loopback.ts';

const FORK = process.env.FORK_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const [NODE, GATE] = ['http://127.0.0.1:8597', 'http://127.0.0.1:8601'];
const BUYERS = 24;
const PER_BUYER = Number(process.env.BOOKS_PER_BUYER ?? 8);
const home = `${homedir()}/.config/farebox/rig`;
const root = fileURLToPath(new URL('../..', import.meta.url));
mkdirSync(home, { recursive: true, mode: 0o700 });
const env = (n: string) => process.env[n] as Hex;

const keyFile = `${home}/buyers.json`;
if (!existsSync(keyFile)) writeFileSync(keyFile, JSON.stringify(Array.from({ length: BUYERS }, generatePrivateKey)), { mode: 0o600 });
const buyers = JSON.parse(readFileSync(keyFile, 'utf8')) as Hex[];

const anvil = spawn('anvil', ['--port', '8597', '--fork-url', FORK, '--hardfork', 'prague', '--silent'], { stdio: 'ignore' });
let miner: NodeJS.Timeout | undefined;
try {
  const transport = http(NODE, { retryCount: 20, retryDelay: 300, timeout: 60_000 });
  const chain = createPublicClient({ chain: bscTestnet, transport });
  const test = createTestClient({ chain: bscTestnet, transport, mode: 'anvil' });
  const deployer = privateKeyToAccount(env('DEPLOYER_KEY'));
  const relay = privateKeyToAccount(env('RELAY_KEY'));
  const stranger = privateKeyToAccount(generatePrivateKey());
  const forkedAt = Number(await chain.getBlockNumber());
  for (const a of [deployer.address, relay.address, stranger.address, ...buyers.map((k) => privateKeyToAccount(k).address)]) await test.setBalance({ address: a, value: parseEther('10') });
  const deployed = await deploy(NODE);
  await test.mine({ blocks: 70 });

  const db = new PGlite();
  await db.exec(readFileSync(`${root}gateway/schema.sql`, 'utf8'));
  const store = new Store(db);
  const keys = new Map([0, 1].map((e) => [e, BigInt(env(`EPOCH_SK_${e}`))]));
  const issuer = new Issuer({ chain, wallet: createWalletClient({ chain: bscTestnet, transport, account: relay }), account: relay, contract: BOOKS, keys, store, now: Date.now });
  const gateway = createGateway({ store, contract: BOOKS, genesis: Number(GENESIS), keys, forward, apiKeys: new Set(), issuer, isExit: () => null, now: Date.now });
  const server = createServer(toNode(gateway)).listen(8601, '127.0.0.1');
  // A local chain finalizes nothing by itself: 70 blocks put a transaction behind anvil's finalized mark.
  let mining = false;
  miner = setInterval(() => {
    if (mining) return;
    mining = true;
    void test.mine({ blocks: 70 }).finally(() => (mining = false));
  }, 400);

  const token = parseAbi(['function balanceOf(address) view returns (uint256)', 'function mint(address,uint256)', 'function approve(address,uint256)']);
  const balance = (who: Hex) => chain.readContract({ address: TOKEN, abi: token, functionName: 'balanceOf', args: [who] });
  const operatorBefore = await balance(deployer.address);
  const started = Date.now();
  const bought: { buyer: Hex; id: string; buyTx: Hex; issueTx: Hex; epoch: number; goodTickets: number }[] = [];
  const share = Math.max(2, Math.min(6, cpus().length - 3));
  await Promise.all(
    Array.from({ length: share }, (_, k) => {
      const jobs = buyers.map((key, i) => `${key}=${home}/buyer-${String(i + 1).padStart(2, '0')}.json`).filter((_, i) => i % share === k);
      return new Promise<void>((resolve, reject) => {
        const child = fork(new URL('./fork-buyer.ts', import.meta.url), [NODE, GATE, String(PER_BUYER), ...jobs], { silent: true });
        let errors = '';
        child.stdout!.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => bought.push(JSON.parse(l) as (typeof bought)[number])));
        child.stderr!.on('data', (d) => (errors += String(d)));
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(errors.slice(0, 1500)))));
      });
    }),
  );
  const seconds = Math.round((Date.now() - started) / 1000);
  const operatorAfter = await balance(deployer.address);

  // A book that nobody issues: the payer takes the money back after the hour.
  const wallet = createWalletClient({ chain: bscTestnet, transport, account: stranger });
  const mined = async (hash: Hex) => {
    const r = await chain.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`failed: ${hash}`);
    return { hash, gas: Number(r.gasUsed), block: Number(r.blockNumber) };
  };
  const { blinded } = sealBook({ chainId: CHAIN_ID, contract: BOOKS, epoch: 0 }, stranger.address, new Books(null), systemRandom);
  await mined(await wallet.writeContract({ address: TOKEN, abi: token, functionName: 'mint', args: [stranger.address, parseEther('1')] }));
  await mined(await wallet.writeContract({ address: TOKEN, abi: token, functionName: 'approve', args: [BOOKS, parseEther('1')] }));
  const lost = await mined(await wallet.sendTransaction({ to: BOOKS, data: encodeFunctionData({ abi: ABI, functionName: 'buy', args: [0, blinded] }) }));
  const lostId = await chain.readContract({ address: BOOKS, abi: parseAbi(['function lastBookId() view returns (uint256)']), functionName: 'lastBookId' });
  await test.increaseTime({ seconds: 3601 });
  await test.mine({ blocks: 1 });
  const refund = await mined(await wallet.writeContract({ address: BOOKS, abi: ABI, functionName: 'refund', args: [lostId] }));
  if ((await balance(stranger.address)) !== parseEther('1')) throw new Error('the refund did not arrive');

  const reader = new Chain(loopback, [NODE, NODE], BOOKS);
  const first = bought[0]!;
  const out = {
    what: 'a book bought blind, checked by the contract, issued and paid out; and one that was refunded',
    where: 'local fork of BSC testnet (anvil, hardfork prague), not the live testnet: these transactions open in no explorer',
    why: 'a crowd of test buyers that costs the testnet nothing; the live books are in evidence/live-books.json',
    command: 'npm run fork-books',
    date: new Date().toISOString().slice(0, 10),
    forkedAtBlock: forkedAt,
    contract: BOOKS,
    deploy: deployed,
    example: {
      ...first,
      buy: await chain.getTransactionReceipt({ hash: first.buyTx }).then((r) => ({ status: r.status, gas: Number(r.gasUsed) })),
      issue: await chain.getTransactionReceipt({ hash: first.issueTx }).then((r) => ({ status: r.status, gas: Number(r.gasUsed) })),
    },
    operatorPaid: `${(operatorAfter - operatorBefore) / 10n ** 18n} tFBX for ${bought.length} books`,
    refund: { book: Number(lostId), buy: lost, refund },
    testBuyers: { buyers: BUYERS, booksInThisRun: bought.length, goodTickets: bought.reduce((s, b) => s + b.goodTickets, 0), ours: true, seconds },
    booksIssued: Number(await reader.read<bigint>('booksIssued', [0])),
    newBuyers: Number(await reader.read<bigint>('newBuyers', [0])),
  };
  writeFileSync(`${root}evidence/book.json`, JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(out, null, 2));
  server.close();
} finally {
  clearInterval(miner);
  anvil.kill();
}
process.exit(0);
