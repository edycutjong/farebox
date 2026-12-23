/**
 * Every book ever sold on BSC testnet, read back from the chain: who paid, what the contract checked, what it cost.
 * node report/src/live-books.ts          no key and no ticket needed; writes evidence/live-books.json
 * node report/src/live-books.ts --ours   for us: every buyer so far was one of our tests. Writes them into client/src/house.ts too,
 *                                        so that the client does not count them as a crowd.
 * It asks public nodes directly, not through the mixnet: it reads public events and names no wallet of the reader.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPublicClient, fallback, http, parseAbiItem, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';
import { BOOKS, PUBLIC_NODES, TOKEN } from '@farebox/client/pinned';

const DEPLOY = { token: '0x622a9db7de57278b0418f7e9f6689f5ef184747877f95650934fab62f26f414f', books: '0xe6e46807fd7d565edb41e2e468d1f1b9a4ec989c617770ea5ff96fc6a7c81196' } as const;
const STEP = 5_000n;
const file = fileURLToPath(new URL('../../evidence/live-books.json', import.meta.url));
// The first of the two refuses wide log searches, the second forgets old receipts: together they answer both.
const [dataseed, publicnode] = PUBLIC_NODES;
const receipts = createPublicClient({ chain: bscTestnet, transport: fallback([http(dataseed), http(publicnode)]) });
const logs = createPublicClient({ chain: bscTestnet, transport: http(publicnode) });
const explorer = (tx: Hex) => `https://testnet.bscscan.com/tx/${tx}`;
const receipt = async (hash: Hex) => {
  const r = await receipts.getTransactionReceipt({ hash });
  return { tx: hash, explorer: explorer(hash), block: Number(r.blockNumber), status: r.status, gas: Number(r.gasUsed), from: r.from };
};

const deploy = { token: { address: TOKEN, ...(await receipt(DEPLOY.token)) }, books: { address: BOOKS, ...(await receipt(DEPLOY.books)) } };
const head = await logs.getBlockNumber();
const events = async (event: 'bought' | 'issued' | 'refunded') => {
  const item = {
    bought: parseAbiItem('event BookBought(uint256 indexed id, address indexed buyer, uint32 indexed epoch, bytes blinded)'),
    issued: parseAbiItem('event BookIssued(uint256 indexed id, bytes signatures)'),
    refunded: parseAbiItem('event BookRefunded(uint256 indexed id)'),
  }[event];
  const out: { id: string; buyer?: Hex; tx: Hex }[] = [];
  for (let from = BigInt(deploy.books.block); from <= head; from += STEP)
    for (const l of await logs.getLogs({ address: BOOKS, event: item, fromBlock: from, toBlock: from + STEP - 1n < head ? from + STEP - 1n : head })) {
      const a = l.args as { id: bigint; buyer?: Hex };
      out.push({ id: String(a.id), ...(a.buyer ? { buyer: a.buyer } : {}), tx: l.transactionHash });
    }
  return out;
};
const [bought, issued, refunded] = [await events('bought'), await events('issued'), await events('refunded')];
const time = async (block: number) => Number((await receipts.getBlock({ blockNumber: BigInt(block) })).timestamp);
const books: { id: number; buyer: Hex; paidBy: string; outcome: string; buy: object; issue?: object; refund?: object; secondsBetween?: number }[] = [];
for (const b of bought) {
  const buy = await receipt(b.tx);
  const end = [...issued, ...refunded].find((x) => x.id === b.id);
  const closed = end ? await receipt(end.tx) : null;
  books.push({
    id: Number(b.id),
    buyer: b.buyer!,
    paidBy: buy.from.toLowerCase() === b.buyer!.toLowerCase() ? 'the buyer' : 'our relay, for an order the buyer signed',
    outcome: !end ? 'waiting' : issued.includes(end) ? 'issued: the contract checked all 50 signatures, then paid the operator' : 'refunded: never issued, the buyer took the money back',
    buy: { tx: buy.tx, explorer: buy.explorer, gas: buy.gas, block: buy.block },
    ...(closed ? { [issued.includes(end!) ? 'issue' : 'refund']: { tx: closed.tx, explorer: closed.explorer, gas: closed.gas, block: closed.block }, secondsBetween: (await time(closed.block)) - (await time(buy.block)) } : {}),
  });
}
const ours = process.argv.includes('--ours');
const buyers = [...new Set(books.map((b) => b.buyer.toLowerCase()))].sort();
const count = (word: string) => books.filter((b) => b.outcome.startsWith(word)).length;
const out = {
  what: 'every book sold by FareboxBooks on live BSC testnet (chain 97), read back from its events',
  command: 'node report/src/live-books.ts',
  at: new Date().toISOString(),
  upToBlock: Number(head),
  note: ours ? 'Every buyer up to this block was a test wallet of ours.' : 'Read by somebody else: nothing is said here about who the buyers are.',
  deploy,
  totals: { books: books.length, issued: count('issued'), refunded: count('refunded'), waiting: count('waiting'), buyers: buyers.length },
  books,
};
writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
if (ours) writeFileSync(fileURLToPath(new URL('../../client/src/house.ts', import.meta.url)), `/** The buyers of our own tests on BSC testnet. Written by \`node report/src/live-books.ts --ours\`. */\nexport const HOUSE = [\n${buyers.map((b) => `  '${b}',\n`).join('')}] as const;\n`);
console.log(JSON.stringify(out.totals), `up to block ${out.upToBlock}`);
