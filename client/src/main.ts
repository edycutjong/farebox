#!/usr/bin/env node
/** The command line: run, buy, refund, start, status, live, allow-linked. */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { recoverTransactionAddress, encodeFunctionData, keccak256, type Hex, type TransactionSerialized } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { advise, HOUSE, type Crowd } from './advice.ts';
import { Books, locked, writeSafely } from './books.ts';
import { BypassCheck } from './bypass.ts';
import { ABI, Chain, Reverted, buyBook, draftBook, finishBook, sendSigned, type Purchase } from './chain.ts';
import { gap, systemRandom } from './clock.ts';
import { callControl, serveControl } from './control.ts';
import { createEndpoint, DEFAULT_ORIGINS } from './endpoint.ts';
import { Farebox } from './farebox.ts';
import { Lane } from './lane.ts';
import { Lanes } from './lanes.ts';
import { AGENT_ID, BOOKS, CHAIN_ID, epochAt, GATEWAY, PUBLIC_NODES, TOKEN } from './pinned.ts';
import { readRecord } from './record.ts';
import { CODES, RpcError, Rules, type RulesState } from './rules.ts';

const HELP = `farebox: BNB node access paid with one-use tickets, over the Nym mixnet

  farebox run [--address 0x… --address 0x…]   the local endpoint, http://127.0.0.1:8545
      --clock 30        minutes between refreshes of a wallet, on average (two or more wallets)
      --poll-cache 10   seconds an answer is reused (one wallet)
      --max-tunnels 6   --port 8545   --chain 97   --allow-origin URL   --allow-linked
  farebox buy --keyfile FILE [--books 1] [--ahead]   buy books of 50 tickets
  farebox buy --from 0x…                             print the two transactions for any wallet to sign
  farebox buy --raw 0x… --raw 0x…                    send them once signed: approve first, then buy
  farebox refund ID --keyfile FILE                   take the money back if a book was not issued within the hour
  farebox start               put your new wallets on the clock now
  farebox status              tickets, lanes, clocks, warnings
  farebox live 0x…            this wallet's reads leave at once for 10 minutes
  farebox allow-linked --for 5   allow requests that link your wallets, for so many minutes
`;
const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    address: { type: 'string', multiple: true, default: [] },
    clock: { type: 'string', default: '30' },
    'poll-cache': { type: 'string', default: '10' },
    'max-tunnels': { type: 'string', default: '6' },
    port: { type: 'string', default: '8545' },
    chain: { type: 'string', default: '97' },
    gateway: { type: 'string', default: GATEWAY },
    'allow-origin': { type: 'string', multiple: true, default: [] },
    'allow-linked': { type: 'boolean', default: false },
    keyfile: { type: 'string' },
    from: { type: 'string' },
    raw: { type: 'string', multiple: true, default: [] },
    books: { type: 'string', default: '1' },
    ahead: { type: 'boolean', default: false },
    for: { type: 'string', default: '5' },
    home: { type: 'string', default: process.env.FAREBOX_HOME ?? join(homedir(), '.farebox') },
  },
});
const [command = 'help', argument = ''] = positionals;
const file = (name: string) => join(v.home, name);
const say = (text: string) => console.log(`${new Date().toISOString().slice(11, 19)}  ${text}`);
const number = (name: 'clock' | 'poll-cache' | 'max-tunnels' | 'port' | 'chain' | 'books' | 'for', min = 0): number => {
  const n = Number(v[name]);
  if (!Number.isFinite(n) || n < min) throw new Error(`--${name} needs a number from ${min} up`);
  return n;
};
function gateway(): string {
  const u = new URL(v.gateway);
  if (u.protocol !== 'https:' || u.username || u.search || u.hash || u.pathname !== '/') throw new Error('--gateway must be a plain https address');
  return u.origin;
}

interface Saved {
  rules: RulesState;
  known: Record<Hex, number>;
  /** When the gateway's public record was last read and matched, and the chains it names. */
  record?: { at: number; chains: number[] };
}
const loadState = (): Saved =>
  existsSync(file('state.json')) ? (JSON.parse(readFileSync(file('state.json'), 'utf8')) as Saved) : { rules: { marks: {}, hashes: {}, payers: [] }, known: {} };
/** `farebox buy` may run beside `farebox run`: a wallet that pays is known to both at once. */
function adoptPayers(state: RulesState): void {
  const disk = loadState().rules;
  for (const p of disk.payers) if (!state.payers.includes(p)) state.payers.push(p);
  for (const [hash, lane] of Object.entries(disk.hashes)) state.hashes[hash as Hex] ??= lane;
  if (disk.purchaseExits) state.purchaseExits = disk.purchaseExits;
}
function rememberPayer(buyer: Hex, hashes: readonly Hex[]): void {
  locked(file('state.json'), () => {
    const saved = loadState();
    if (!saved.rules.payers.includes(buyer)) saved.rules.payers.push(buyer);
    for (const h of hashes) saved.rules.hashes[h] = 'purchase'; // asked about at a public node, never at the gateway
    writeSafely(file('state.json'), JSON.stringify(saved));
  });
}
function rememberExit(ids: readonly string[]): void {
  locked(file('state.json'), () => {
    const saved = loadState();
    saved.rules.purchaseExits = [...(saved.rules.purchaseExits ?? []).filter((x) => !ids.includes(x)), ...ids].slice(-40);
    writeSafely(file('state.json'), JSON.stringify(saved));
  });
}
const bookFile = () => file(`${CHAIN_ID}-${BOOKS}.json`);

async function run(): Promise<void> {
  const check = new BypassCheck('app'); // this process opens no connection at all
  mkdirSync(v.home, { recursive: true, mode: 0o700 });
  const saved = loadState();
  for (const a of v.address) if (!/^0x[0-9a-f]{40}$/i.test(a)) throw new Error(`not an address: ${a}`);
  const chain = number('chain');
  const max = number('max-tunnels', 1);
  if (v.address.length + 1 > max) throw new Error(`${v.address.length} wallets need ${v.address.length + 1} tunnels. Raise --max-tunnels, or declare fewer`);
  const rules = new Rules({
    declared: v.address as Hex[],
    chain,
    now: Date.now,
    recover: (raw) => recoverTransactionAddress({ serializedTransaction: raw as TransactionSerialized }),
    warn: say,
    state: saved.rules,
  });
  if (v['allow-linked']) rules.allowLinkedUntil = Infinity;
  let shown = false;
  const lanes = new Lanes({
    taken: () => rules.state.purchaseExits ?? [],
    spawn: () => {
      const lane = new Lane();
      void lane.ready.then((r) => {
        if (!shown) say(`tunnel options: ${JSON.stringify(r.options)}`);
        shown = true;
      }, () => {});
      return lane;
    },
    max,
    random: systemRandom,
    onEvent: (e) => say(`lane ${e.lane}: ${e.event}${e.exit ? ` ${e.exit}` : ''}${e.ms ? ` after ${(e.ms / 1000).toFixed(1)} s` : ''}${e.reason ? ` (${e.reason})` : ''}`),
  });
  const reader = new Chain({ fetch: (url, init) => lanes.fetch('lane-0', url, init) }, PUBLIC_NODES, BOOKS);
  const save = () =>
    locked(file('state.json'), () => {
      adoptPayers(rules.state);
      writeSafely(file('state.json'), JSON.stringify({ rules: rules.state, known: saved.known, ...(saved.record ? { record: saved.record } : {}) } satisfies Saved));
    });
  // The gateway's record on BSC comes first. One that names another contract or gateway stops everything; it is read again each day.
  const checkRecordNow = async (): Promise<void> => {
    const r = await readRecord(reader, AGENT_ID).catch((e: unknown) => {
      throw new RpcError(CODES.noMixnet, `the gateway's public record could not be confirmed, so nothing is sent: ${e instanceof Error ? e.message : String(e)}`);
    });
    if (!r.chains.includes(chain)) throw new RpcError(CODES.noMixnet, `the gateway's record does not offer chain ${chain}, only ${r.chains.join(', ')}`);
    saved.record = { at: Date.now(), chains: r.chains };
    save();
    say(`record of the gateway (ERC-8004, agent ${AGENT_ID}) matches: ${r.name}`);
  };
  const fresh = saved.record && Date.now() - saved.record.at < 86_400_000 && saved.record.chains.includes(chain);
  let record: Promise<void> = Promise.resolve();
  let recordDue = 0;
  const confirmRecord = (first: boolean) => {
    recordDue = Infinity;
    const next = checkRecordNow();
    if (first) record = next;
    next.then(
      () => ([record, recordDue] = [next, Date.now() + 86_400_000]),
      (e: unknown) => {
        say(e instanceof Error ? e.message : String(e));
        // Not confirmed any more: stop. Looking again is on a random clock, like everything on lane 0.
        [record, recordDue] = [next, Date.now() + gap(60_000, systemRandom)];
      },
    );
  };
  if (fresh) recordDue = Date.now() + gap(3_600_000, systemRandom);
  else confirmRecord(true);
  const books = new Books(bookFile(), Date.now, () => epochAt(Date.now()));
  const farebox = new Farebox({
    chain,
    gateway: gateway(),
    publicNode: PUBLIC_NODES[0],
    rules,
    lanes,
    books,
    now: Date.now,
    random: systemRandom,
    clockMeanMs: number('clock', 0.1) * 60_000,
    pollCacheMs: number('poll-cache') * 1000,
    known: saved.known,
    save,
    say,
    recordChecked: () => record,
  });
  const server = createEndpoint({ answer: (calls) => farebox.answer(calls), origins: new Set([...DEFAULT_ORIGINS, ...v['allow-origin']]) });
  server.listen(number('port'), '127.0.0.1', () => {
    say(`endpoint http://127.0.0.1:${v.port}, chain ${chain}, ${books.left()} tickets`);
    say(rules.mode === 'declared' ? `${rules.declared.size} declared wallets${rules.clockOn ? `, each on its own clock (about every ${v.clock} minutes)` : ', no clock needed'}` : 'learning mode: every address you ask about counts as yours. Declare your wallets with --address');
  });
  // The crowd is read on lane 0 at random times, never because a wallet did something.
  let crowd: Crowd | null = null;
  let crowdError = '';
  let crowdDue = Date.now() + gap(60_000, systemRandom);
  const readCrowd = async () => {
    crowdDue = Date.now() + gap(20 * 60_000, systemRandom);
    await reader.crowd(HOUSE).then((c) => ([crowd, crowdError] = [c, '']), (e: unknown) => (crowdError = e instanceof Error ? e.message : String(e)));
  };
  const advice = async () =>
    advise({
      book: books.books.filter((b) => b.status === 'good' && b.tickets.some((t) => t.state === 'good')).sort((a, b) => a.epoch - b.epoch)[0] ?? null,
      crowd,
      crowdError,
      sharedLaneReady: lanes.list().some((l) => l.lane === 'lane-0'),
      ticketsLeft: books.left(),
      bypass: (await lanes.bypassNow()).flatMap((b) => b.bypass),
      now: Date.now(),
    });
  const control = serveControl(file('control.sock'), {
    status: async () => ({ ...(await advice()), ...farebox.status(), connectionsOfThisProcess: check.connections.length, bypass: (await lanes.bypassNow()).flatMap((b) => b.bypass) }),
    start: () => {
      farebox.startClocks();
      return 'the first new wallet is on the clock; each further one starts at a random moment within 7 days';
    },
    exits: () => lanes.exits(),
    live: ({ wallet }) => farebox.live(wallet as Hex),
    'allow-linked': ({ minutes }) => farebox.allowLinked(Number(minutes) * 60_000),
  });
  const heart = setInterval(() => {
    adoptPayers(rules.state);
    void farebox.tick();
    if (Date.now() >= crowdDue) void readCrowd();
    if (Date.now() >= recordDue) confirmRecord(false);
    // The clocks of a first book start by themselves once the crowd is there.
    if (rules.clockOn && !farebox.status().started && crowd) void advice().then((a) => a.verdict === 'RIDE' && farebox.startClocks());
  }, 1000);
  const stop = () => {
    clearInterval(heart);
    server.close();
    control.close();
    lanes.closeAll();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

/** Purchases use a lane of their own, closed before any ride. */
async function onPurchaseLane<T>(work: (p: Purchase) => Promise<T>): Promise<T> {
  say('opening a tunnel for the purchase alone');
  let lane = new Lane();
  try {
    for (let attempt = 1; ; attempt++) {
      const { exitIp, exitAddress } = await lane.ready;
      const ids = [exitIp, ...(exitAddress ? [exitAddress] : [])];
      // A purchase names its payer to the gateway. It must not leave where one of your wallets rides.
      const riding = existsSync(file('control.sock')) ? ((await callControl(file('control.sock'), 'exits').catch(() => [])) as string[]) : [];
      if (!ids.some((id) => riding.includes(id))) {
        rememberExit(ids);
        break;
      }
      if (attempt === 4) throw new Error('every tunnel for the purchase ended at an exit one of your wallets uses. Nothing was sent; try again');
      lane.close();
      lane = new Lane();
    }
    const chain = new Chain(lane, PUBLIC_NODES, BOOKS);
    return await work({ chain, door: lane, gateway: gateway(), chainId: CHAIN_ID, token: TOKEN, store: new Books(bookFile()), random: systemRandom, now: Date.now, say, onPay: rememberPayer });
  } finally {
    lane.close();
  }
}
function account() {
  if (!v.keyfile) throw new Error('--keyfile is needed: a file with the private key of the paying wallet. It is read once and not stored');
  const key = readFileSync(v.keyfile, 'utf8').trim();
  return privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as Hex);
}

const commands: Record<string, () => Promise<unknown>> = {
  run,
  async buy() {
    const ahead = v.ahead ? 1 : 0;
    const mustBeOpen = async (p: Purchase) => {
      const r = await readRecord(p.chain, AGENT_ID);
      if (!r.open) throw new Error('the gateway sells no books at the moment, says its public record. Nothing was sent');
    };
    if (v.from) {
      if (!/^0x[0-9a-f]{40}$/i.test(v.from)) throw new Error(`not an address: ${v.from}`);
      const txs = await onPurchaseLane(async (p) => {
        await mustBeOpen(p);
        return draftBook(p, v.from!.toLowerCase() as Hex, ahead);
      });
      say('sign both, in this order, and give them back with --raw. The ticket secrets stay on this computer');
      return txs;
    }
    const payer = v.raw.length ? null : account();
    for (let i = 0; i < (payer ? number('books', 1) : 1); i++) {
      await onPurchaseLane(async (p) => {
        const open = p.store.books.find((b) => (b.status === 'sealed' || b.status === 'bought') && b.buyTx !== null);
        if (!open) await mustBeOpen(p);
        const book = !payer ? await sendSigned(p, v.raw as Hex[]) : open ? await finishBook(p, open) : await buyBook(p, payer, ahead);
        say(`wait for ${book.waitFor} new buyers after you before a new wallet rides`);
      });
    }
  },
  async refund() {
    const payer = account();
    await onPurchaseLane(async (p) => {
      const close = () => {
        for (const b of p.store.books) if (b.id === argument) b.status = 'closed';
        p.store.save();
      };
      if (await p.chain.refunded(argument)) {
        close();
        return say(`book ${argument} was refunded before`);
      }
      const data = encodeFunctionData({ abi: ABI, functionName: 'refund', args: [BigInt(argument)] });
      const raws = await p.chain.sign(payer, CHAIN_ID, [{ to: BOOKS, data, gas: 120_000n }]);
      const tx = keccak256(raws[0]!);
      rememberPayer(payer.address.toLowerCase() as Hex, [tx]);
      await p.chain.broadcast(raws);
      await p.chain.receipt(tx, false).catch((e: unknown) => {
        throw e instanceof Reverted ? new Error(`the contract refused the refund: ${tx}. It works one hour after the purchase, for a book that was not issued`) : e;
      });
      close();
      say(`refunded: ${tx}`);
    });
  },
  start: () => callControl(file('control.sock'), 'start'),
  status: () => callControl(file('control.sock'), 'status'),
  live: () => callControl(file('control.sock'), 'live', { wallet: argument }),
  'allow-linked': () => callControl(file('control.sock'), 'allow-linked', { minutes: v.for }),
};
try {
  if (!Object.hasOwn(commands, command)) console.log(HELP);
  else {
    const out = await commands[command]!();
    if (out !== undefined) console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 2));
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
