/**
 * Every book ever sold on BSC testnet, read back from the chain: who paid, what the contract checked, what it cost.
 * node report/src/live-books.ts          no key and no ticket needed; writes evidence/live-books.json
 * node report/src/live-books.ts --ours   for us: every buyer so far was one of our tests. Writes them into client/src/house.ts too,
 *                                        so that the client does not count them as a crowd.
 * It asks public nodes directly, not through the mixnet: it reads public events and names no wallet of the reader.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http, keccak256, toBytes, toHex, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';
import { ABI } from '@farebox/client/chain';
import { BOOKS, PUBLIC_NODES, TOKEN } from '@farebox/client/pinned';

const DEPLOY = { token: '0x622a9db7de57278b0418f7e9f6689f5ef184747877f95650934fab62f26f414f', books: '0xe6e46807fd7d565edb41e2e468d1f1b9a4ec989c617770ea5ff96fc6a7c81196' } as const;
const file = fileURLToPath(new URL('../../evidence/live-books.json', import.meta.url));
interface Tx { tx: Hex; explorer: string; gas: number; block: number }
interface Book { id: number; buyer: Hex; paidBy: string; outcome: string; buy: Tx; issue?: Tx; refund?: Tx; secondsBetween?: number }
/**
 * Public nodes forget events after a few hours and keep receipts longer. So the contract says which books exist and when each was
 * bought, the block of that second holds the purchase, and every transaction counts only if its receipt carries the event of that
 * book. Transactions found by an earlier run are taken from the file and checked the same way.
 */
const chain = createPublicClient({ chain: bscTestnet, transport: http(PUBLIC_NODES[0], { retryCount: 6 }) });
const known = new Map((existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { books: Book[] }).books : []).map((b) => [b.id, b]));
const TOPICS = { buy: 'BookBought(uint256,address,uint32,bytes)', issue: 'BookIssued(uint256,bytes)', refund: 'BookRefunded(uint256)' } as const;
type Event = keyof typeof TOPICS;
interface Raw { transactionHash: Hex; blockNumber: Hex; status: Hex; gasUsed: Hex; from: Hex; logs: { address: Hex; topics: Hex[] }[] }
const holds = (r: Raw, event: Event, id: number) =>
  r.logs.some((l) => l.address.toLowerCase() === BOOKS && l.topics[0] === keccak256(toBytes(TOPICS[event])) && BigInt(l.topics[1]!) === BigInt(id));
const explorer = (tx: Hex) => `https://testnet.bscscan.com/tx/${tx}`;
const receipt = async (hash: Hex) => (await chain.request({ method: 'eth_getTransactionReceipt', params: [hash] })) as unknown as Raw | null;
const plain = (r: Raw) => ({ tx: r.transactionHash, explorer: explorer(r.transactionHash), block: Number(r.blockNumber), status: r.status === '0x1' ? 'success' : 'reverted', gas: Number(r.gasUsed), from: r.from });
const time = async (block: number) => Number((await chain.getBlock({ blockNumber: BigInt(block) })).timestamp);

/** The transaction with this event of this book, in the blocks from `from` on. */
async function find(event: Event, id: number, from: number, blocks: number): Promise<Raw> {
  for (let at = from; at < from + blocks; at += 8) {
    const some = await Promise.all(Array.from({ length: 8 }, (_, i) => chain.request({ method: 'eth_getBlockReceipts' as never, params: [toHex(at + i)] as never }) as Promise<Raw[] | null>));
    const hit = some.flatMap((r) => r ?? []).find((r) => holds(r, event, id));
    if (hit) return hit;
  }
  throw new Error(`book ${id}: no ${event} in ${blocks} blocks from ${from}`);
}
/** The first block of a second. */
async function blockAt(second: number, low: number, high: number): Promise<number> {
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((await time(mid)) < second) low = mid + 1;
    else high = mid;
  }
  return low;
}
const proven = async (event: Event, id: number, tx: Hex | undefined, search: () => Promise<Raw>) => {
  if (!tx) return search();
  const r = await receipt(tx);
  if (!r || !holds(r, event, id)) throw new Error(`book ${id}: ${tx} has no ${event} of it`);
  return r;
};

const deploy = { token: { address: TOKEN, ...plain((await receipt(DEPLOY.token))!) }, books: { address: BOOKS, ...plain((await receipt(DEPLOY.books))!) } };
const head = await chain.getBlockNumber();
const last = Number(await chain.readContract({ address: BOOKS, abi: ABI, functionName: 'lastBookId' }));
const books: Book[] = [];
for (let id = 1; id <= last; id++) {
  const b = await chain.readContract({ address: BOOKS, abi: ABI, functionName: 'getBook', args: [BigInt(id)] });
  const had = known.get(id);
  const buy = await proven('buy', id, had?.buy.tx, async () => find('buy', id, await blockAt(Number(b.boughtAt), deploy.books.block, Number(head)), 16));
  // 1 bought, 2 issued, 3 refunded. The operator answers within seconds; a refund comes an hour later at the earliest, so its block is not searched for.
  const how: Event | null = b.status === 2 ? 'issue' : b.status === 3 ? 'refund' : null;
  const end = how && (await proven(how, id, had?.[how as 'issue' | 'refund']?.tx, () => find(how, id, Number(buy.blockNumber), 2_000)));
  const short = (r: Raw): Tx => ({ tx: r.transactionHash, explorer: explorer(r.transactionHash), gas: Number(r.gasUsed), block: Number(r.blockNumber) });
  books.push({
    id,
    buyer: b.buyer,
    paidBy: buy.from.toLowerCase() === b.buyer.toLowerCase() ? 'the buyer' : 'our relay, for an order the buyer signed',
    outcome: !how ? 'waiting' : how === 'issue' ? 'issued: the contract checked all 50 signatures, then paid the operator' : 'refunded: never issued, the buyer took the money back',
    buy: short(buy),
    ...(end ? { [how!]: short(end), secondsBetween: (await time(Number(end.blockNumber))) - Number(b.boughtAt) } : {}),
  });
}
const ours = process.argv.includes('--ours');
const buyers = [...new Set(books.map((b) => b.buyer.toLowerCase()))].sort();
const count = (word: string) => books.filter((b) => b.outcome.startsWith(word)).length;
const out = {
  what: 'every book sold by FareboxBooks on live BSC testnet (chain 97), read back from the contract, each proven by the event in its receipt',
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
