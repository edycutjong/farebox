/**
 * Runs every outbound flow of the client once, on the lanes the client would use, then times five of them.
 * Hands the result to report.ts, which adds the direct half.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { encodeFunctionData, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { Books } from '@farebox/client/books';
import { BypassCheck, type BypassResult } from '@farebox/client/bypass';
import { ABI, buyBook, Chain } from '@farebox/client/chain';
import { systemRandom } from '@farebox/client/clock';
import { Lane, type LaneInit, type Ready } from '@farebox/client/lane';
import { Lanes } from '@farebox/client/lanes';
import { AGENT_ID, BOOKS, CHAIN_ID, GATEWAY, PUBLIC_NODES, TOKEN } from '@farebox/client/pinned';
import { readRecord } from '@farebox/client/record';
import { refreshCalls } from '@farebox/client/tokens';
import { gatewayHead, gatewayRpc, rpcRequest } from '@farebox/client/wire';
import { askForGas, flows, payer, signedTransfer, time, WALLET } from './calls.ts';

const [bookFile, , keyFile] = process.argv.slice(2);
if (!bookFile || !process.argv[3]) throw new Error('usage: flows.ts BOOKFILE OUTFILE [KEYFILE]');
const main = new BypassCheck('app');
const infos: Ready[] = [];
const lanes = new Lanes({
  spawn: () => {
    const l = new Lane();
    void l.ready.then((r) => infos.push(r), () => {});
    return l;
  },
  random: systemRandom,
});
const books = new Books(bookFile);
const host = (u: string) => new URL(u).host;
interface Row {
  id: string;
  flow: string;
  host: string;
  lane: string;
  exit: string | null;
  status: number | null;
  ms: number;
  answer: string;
}
const rows: Row[] = [];
async function step(id: string, flow: string, lane: string, url: string, init: LaneInit | (() => LaneInit), tell: (body: string, status: number) => string): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await lanes.fetch(lane, url, init);
      const exit = lanes.list().find((l) => l.lane === lane)?.exit ?? null;
      rows.push({ id, flow, host: host(url), lane, exit, status: r.status, ms: r.ms, answer: tell(r.body, r.status).slice(0, 160) });
      return r.body;
    } catch (e) {
      if (attempt === 3) {
        rows.push({ id, flow, host: host(url), lane, exit: null, status: null, ms: 0, answer: `no answer: ${e instanceof Error ? e.message : String(e)}` });
        return null;
      }
    }
  }
}
const rpc = (method: string, params: unknown[]) => rpcRequest([{ method, params }]).init;
const said = (body: string) => {
  const a = [JSON.parse(body)].flat()[0] as { result?: unknown; error?: { message: string } | string };
  const error = typeof a.error === 'string' ? a.error : a.error?.message;
  if (error) return `refused: ${error}`;
  return typeof a.result === 'string' && a.result.length === 66 ? `answered: transaction ${a.result}` : 'answered';
};

const [PURCHASE, SHARED] = ['purchase', 'lane-0'];
let bought: { buyer: Hex; book: string; buyTx: Hex; issueTx: Hex; goodTickets: number; seconds: number } | null = null;
/** One book on the live chain, bought by the client's own code. Every request it makes is a row here; of repeated ones the last answer counts. */
async function realPurchase(chain: Chain, door: { fetch: (url: string, init: LaneInit) => ReturnType<Lanes['fetch']> }, exit: () => string | null) {
  const sent = new Map<string, Row>();
  const watched = {
    fetch: async (url: string, init: LaneInit) => {
      const r = await door.fetch(url, init);
      const flow = url.startsWith(GATEWAY) ? 'request to issue a book' : String(init.body).includes('eth_sendRawTransaction') ? 'purchase broadcast' : String(init.body).includes('eth_getTransactionReceipt') ? 'signatures by receipt' : null;
      if (flow) sent.set(`${flow} ${host(url)}`, { id: flow === 'purchase broadcast' ? 'F7' : 'F8', flow, host: host(url), lane: PURCHASE, exit: exit(), status: r.status, ms: r.ms, answer: said(r.body) });
      return r;
    },
  };
  const started = Date.now();
  const live = new Chain(watched, PUBLIC_NODES, BOOKS);
  const account = privateKeyToAccount(readFileSync(keyFile!, 'utf8').trim() as Hex);
  const book = await buyBook({ chain: live, door: watched, gateway: GATEWAY, chainId: CHAIN_ID, token: TOKEN, store: books, random: systemRandom, now: Date.now, say: (t) => console.log(t) }, account);
  rows.push(...sent.values());
  return { buyer: account.address, book: book.id!, buyTx: book.buyTx!, issueTx: book.issueTx!, goodTickets: book.tickets.filter((t) => t.signature).length, seconds: Math.round((Date.now() - started) / 1000) };
}
const purchase = async () => {
  const seen = { status: 0, ms: 0 };
  const door = {
    fetch: async (url: string, init: LaneInit) => {
      const r = await lanes.fetch(PURCHASE, url, init);
      [seen.status, seen.ms] = [r.status, r.ms];
      return r;
    },
  };
  const chain = new Chain(door, PUBLIC_NODES, BOOKS);
  const exit = () => lanes.list().find((l) => l.lane === PURCHASE)?.exit ?? null;
  const both = async (id: string, flow: string, work: () => Promise<string>) => {
    const answer = await work().catch((e: unknown) => `refused: ${e instanceof Error ? e.message : String(e)}`);
    for (const n of PUBLIC_NODES) rows.push({ id, flow, host: host(n), lane: PURCHASE, exit: exit(), status: seen.status, ms: seen.ms, answer: answer.slice(0, 160) });
  };
  await both('F5', 'ERC-8004 record of the gateway', async () => {
    const r = await readRecord(chain, AGENT_ID);
    return `answered: ${r.name}, chains ${r.chains.join(', ')}, open: ${r.open}`;
  });
  await both('F6', 'price, epoch, key, crowd', async () => `answered: epoch ${await chain.read<number>('currentEpoch')}`);
  if (keyFile) bought = await realPurchase(chain, door, exit);
  else {
    // Without a funded wallet: the same route, and the node refuses the transaction.
    const tx = { chainId: CHAIN_ID, nonce: 0, gasPrice: 100_000_000n, type: 'legacy' } as const;
    const approve = await payer.signTransaction({ ...tx, to: TOKEN, gas: 80_000n, data: encodeFunctionData({ abi: ABI, functionName: 'approve', args: [BOOKS, 1n] }) });
    await step('F7', 'purchase broadcast', PURCHASE, PUBLIC_NODES[0], rpc('eth_sendRawTransaction', [approve]), said);
    await step('F8', 'request to issue a book', PURCHASE, `${GATEWAY}/api/issue/1`, { method: 'POST' }, said);
    await step('F8', 'signatures by receipt (a made-up hash, to show the route)', PURCHASE, PUBLIC_NODES[0], rpc('eth_getTransactionReceipt', [`0x${'11'.repeat(32)}`]), () => 'answered: no such transaction');
  }
  lanes.close(PURCHASE); // before the first ride
};
await Promise.all([purchase(), step('F9b', 'free timetable', SHARED, gatewayHead(GATEWAY, CHAIN_ID), { method: 'GET' }, () => 'answered')]);

let ticket = '';
const pay = (init: LaneInit) => () => {
  const t = books.spend();
  if (t === null) throw new Error('no tickets left');
  ticket = t;
  return { ...init, headers: { ...init.headers, authorization: t } };
};
const RPC = gatewayRpc(GATEWAY, CHAIN_ID);
await step('F9', 'ticketed read', WALLET, RPC, pay(rpcRequest(refreshCalls(CHAIN_ID, WALLET)).init), said);
const readTicket = ticket;
for (const [chain, name] of [[5611, 'opBNB testnet'], [56, 'BSC mainnet, read only'], [204, 'opBNB mainnet, read only']] as const)
  await step('F9', `ticketed read, ${name}`, WALLET, gatewayRpc(GATEWAY, chain), pay(rpc('eth_blockNumber', [])), (b) => `${said(b)}: block ${Number((([JSON.parse(b)].flat() as { result?: string }[])[0]!.result ?? 0))}`);
await step('F10', 'gas drip', WALLET, RPC, pay(rpc(askForGas.method, [...askForGas.params])), said);
await new Promise((r) => setTimeout(r, 6000)); // until the test gas is in a block
await step('F10', 'ticketed transaction broadcast', WALLET, RPC, pay(rpc('eth_sendRawTransaction', [await signedTransfer(0)])), said);
const own = await step('F11', 'the node log: own row, shown for a spent ticket', WALLET, `${GATEWAY}/api/log/row`, { method: 'GET', headers: { authorization: readTicket } }, (b, s) => (s === 200 ? `answered: ${Object.keys(JSON.parse(b) as object).length} fields` : said(b)));
const seen = own ? (JSON.parse(own) as { src_ip?: string; is_exit?: boolean; country?: string; as_number?: number }) : {};
await step('F11', 'the public log', SHARED, `${GATEWAY}/api/log`, { method: 'GET' }, (b) => `answered: ${(JSON.parse(b) as { rows: unknown[] }).rows.length} rows`);
await step('F11', 'gateway health', SHARED, `${GATEWAY}/api/health`, { method: 'GET' }, () => 'answered');
await step('F4', 'echo check and health probe of a lane', WALLET, 'https://api.ipify.org', { method: 'GET' }, () => 'answered with the exit address');
const viaMixnet = (await lanes.fetch(WALLET, 'https://api.ipify.org', { method: 'GET' })).body.trim();

const TIMING = 'timing';
const reopen = async () => lanes.close(TIMING);
const timed = await time(flows(books, 1), (url, init) => lanes.fetch(TIMING, url, init), reopen);

const workers: BypassResult[] = [...(await lanes.bypassNow())];
await new Promise((r) => setTimeout(r, 300));
const out = {
  at: new Date().toISOString(),
  node: process.versions.node,
  purchase: bought,
  rows,
  echo: { service: 'https://api.ipify.org', viaMixnet, sameLaneSeenByTheGateway: { address: seen.src_ip, onNymsNodeList: seen.is_exit, country: seen.country, network: seen.as_number } },
  tunnels: infos.map((i) => ({ exit: i.exitIp, setupMs: i.setupMs, readyMs: i.readyMs })),
  hostsInsideTheTunnels: [...new Set(workers.flatMap((w) => w.tunnelled ?? []))].sort(),
  timed,
  bypass: {
    main: { connections: main.connections.length, lookups: main.lookups.length },
    lookups: [...new Set(workers.flatMap((w) => w.lookups).map((l) => l.name))].sort(),
    workers: workers.map((w) => ({ tunnelHosts: w.tunnelHosts, afterStart: [...new Set(w.connections.filter((c) => c.phase === 'app').map((c) => `${c.host}:${c.port}`))], bypass: w.bypass })),
  },
};
writeFileSync(process.argv[3]!, JSON.stringify(out));
for (const r of rows) console.log(r.id, r.host, r.lane.slice(0, 8), r.exit, r.status, r.ms, r.answer);
console.log(JSON.stringify(timed.map((t) => [t.flow, t.firstRequestToThisHost, ...t.ms])), JSON.stringify(out.bypass), out.hostsInsideTheTunnels.join(' '));
lanes.closeAll();
process.exit(0);
