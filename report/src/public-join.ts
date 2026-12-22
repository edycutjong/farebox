/**
 * Tries to tie rows of the public log to wallets. It has what anybody has: the log as published (minute, chain, method) and
 * what the chain shows of the relay's test gas and the visitors' transfers (wallet, time). `node report/src/public-join.ts`
 * asks the live site and reads the blocks of the minutes the log speaks of.
 */
import { createPublicClient, http } from 'viem';
import { bscTestnet } from 'viem/chains';
import { GATEWAY } from '@farebox/client/pinned';

export interface PublicRow {
  minute: string;
  chain: number;
  method: string;
}
/** A wallet the chain shows at work: it got test gas from the relay, or sent its own transfer. */
export interface Seen {
  wallet: string;
  at: number;
  what: 'drip' | 'transfer';
}

const minuteOf = (ms: number) => new Date(ms).toISOString().slice(0, 16);
/** The drip and the send are on the chain already; a row that is one of them tells nothing new. */
const ON_CHAIN = new Set(['farebox_drip', 'eth_sendRawTransaction']);
/** What the rider's page asks about its own wallet. */
const RIDER = new Set(['eth_getBalance', 'eth_getTransactionCount', 'eth_getTransactionReceipt']);

export function join(rows: PublicRow[], seen: Seen[]) {
  const further = rows.filter((r) => RIDER.has(r.method) && !ON_CHAIN.has(r.method));
  // Anything in a row beyond the three published fields would be a way to tie it that is not a matter of time.
  const extraFields = [...new Set(rows.flatMap((r) => Object.keys(r)).filter((k) => !['minute', 'chain', 'method'].includes(k)))];
  const byTime = further.map((r) => new Set(seen.filter((s) => minuteOf(s.at) === r.minute.slice(0, 16)).map((s) => s.wallet)).size);
  return {
    rows: rows.length,
    wallets: new Set(seen.map((s) => s.wallet)).size,
    extraFields,
    /** Rows that carry something naming a wallet. */
    assignedByContent: rows.filter((r) => /0x[0-9a-f]{40}/i.test(JSON.stringify(r))).length,
    further: further.length,
    /** Rows with exactly one wallet at work in their minute: a guess by time alone, which the log cannot prevent. */
    guessableByTime: byTime.filter((n) => n === 1).length,
    ambiguous: byTime.filter((n) => n > 1).length,
  };
}

async function main(): Promise<void> {
  const site = process.env.SITE ?? GATEWAY;
  const RELAY = '0xb7b21fb705ad74490d917f8a3d793320d66bd62b';
  const chain = createPublicClient({ chain: bscTestnet, transport: http(process.env.RPC ?? 'https://bsc-testnet-rpc.publicnode.com') });
  const { rows } = (await (await fetch(`${site}/api/log`)).json()) as { rows: PublicRow[] };
  const minutes = new Set(rows.filter((r) => r.chain === 97).map((r) => r.minute.slice(0, 16)));
  const head = await chain.getBlock();
  const seen: Seen[] = [];
  // Block times drift, so each minute's first block is found by stepping from the head.
  const blockAt = async (seconds: bigint) => {
    let [lo, hi] = [head.number - 400_000n, head.number];
    while (lo < hi) {
      const mid = (lo + hi) / 2n;
      if ((await chain.getBlock({ blockNumber: mid })).timestamp < seconds) lo = mid + 1n;
      else hi = mid;
    }
    return lo;
  };
  for (const m of [...minutes].slice(0, 30)) {
    const start = BigInt(Date.parse(`${m}:00Z`) / 1000);
    for (let n = await blockAt(start); n <= head.number; n++) {
      const block = await chain.getBlock({ blockNumber: n, includeTransactions: true });
      if (block.timestamp >= start + 60n) break;
      for (const tx of block.transactions) {
        const at = Number(block.timestamp) * 1000;
        if (tx.from.toLowerCase() === RELAY && tx.input === '0x' && tx.to) seen.push({ wallet: tx.to.toLowerCase(), at, what: 'drip' });
        else if (tx.to?.toLowerCase() === RELAY) seen.push({ wallet: tx.from.toLowerCase(), at, what: 'transfer' });
      }
    }
  }
  console.log(JSON.stringify({ site, date: new Date().toISOString(), ...join(rows, seen) }, null, 1));
}

if (import.meta.main) await main();
