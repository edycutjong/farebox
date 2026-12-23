/** Stand-ins for tunnels and the gateway, for unit tests only. Nothing in src/ imports this. */
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { bytesToHex, encodeFunctionResult, recoverTransactionAddress, type Hex, type TransactionSerialized } from 'viem';
import { seeded } from '@farebox/report/random';
import { Books } from '../src/books.ts';
import { Farebox, type Options } from '../src/farebox.ts';
import type { LaneInit } from '../src/lane.ts';
import { Lanes, type LaneEvent, type LaneLike } from '../src/lanes.ts';
import type { Call } from '../src/names.ts';
import { Rules } from '../src/rules.ts';
import { blindSign, encodeG1, openTicket, sealTicket } from '../src/tickets.ts';
import { READ_ABI } from '../src/tokens.ts';

export const W = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `0x${`${x}1`.repeat(20)}` as Hex);
export const POOL = `0x${'99'.repeat(20)}` as Hex;
export const RARE = `0x${'77'.repeat(20)}` as Hex;
export const USDT = '0x337610d27c682e347c9cd60bd4b3b107c9d34ddd' as Hex;
export const word = (a: Hex) => a.slice(2).padStart(64, '0');
export const balanceOf = (token: Hex, who: Hex, from?: Hex): Call => ({ method: 'eth_call', params: [{ ...(from ? { from } : {}), to: token, data: `0x70a08231${word(who)}` }, 'latest'] });
export const balance = (who: Hex): Call => ({ method: 'eth_getBalance', params: [who, 'latest'] });

export interface Sent {
  at: number;
  exit: string;
  url: string;
  calls: Call[];
  ticket: string | null;
}
const domain = { chainId: 97, contract: `0x${'ab'.repeat(20)}`, epoch: 0 } as const;
const PK = bls12_381.G2.Point.BASE.multiply(7n);
const ready = Array.from({ length: 60 }, () => {
  const { sealed, blinded } = sealTicket(domain);
  const t = openTicket(domain, sealed, blindSign(blinded, 7n), PK);
  return { serial: bytesToHex(t.serial), r: null, signature: bytesToHex(encodeG1(t.signature)), state: 'good' as const };
});

/** A client on a clock that the test moves by hand. */
export function rig(o: { declared?: Hex[]; tickets?: number; known?: Record<Hex, number>; seed?: string; options?: Partial<Options>; exits?: string[]; failing?: (s: Sent) => boolean; block?: Record<string, unknown>; feeHistory?: unknown } = {}) {
  const time = { now: 1_800_000_000_000 };
  const now = () => time.now;
  const random = seeded(o.seed ?? 'rig');
  const sent: Sent[] = [];
  const events: LaneEvent[] = [];
  const said: string[] = [];
  let n = 0;
  const alive = new Set<string>();
  const silent = new Set<string>();
  const spawn = (): LaneLike => {
    const exit = o.exits?.[n] ?? `198.51.100.${n + 1}`;
    n++;
    alive.add(exit);
    return {
      ready: Promise.resolve({ type: 'ready', exitIp: exit, exitAddress: null, setupMs: 1, readyMs: 1, options: {} }),
      async fetch(url: string, init: LaneInit = {}) {
        const calls = init.body ? (JSON.parse(init.body) as (Call & { id: number })[]) : [];
        const s: Sent = { at: time.now, exit, url, calls, ticket: init.headers?.authorization ?? null };
        sent.push(s);
        if (silent.has(exit) || o.failing?.(s)) throw new Error('timeout (tunnel ready)');
        const results = calls.map((c) => ({ jsonrpc: '2.0', id: c.id, result: reply(c) }));
        const head = { block: { number: '0x100000', baseFeePerGas: '0x0', transactions: ['0xaa', '0xbb'], ...o.block }, gasPrice: '0x5', feeHistory: o.feeHistory ?? null };
        return { status: 200, body: JSON.stringify(init.body ? results : head), ms: 1, ref: null };
      },
      async probe() {
        if (silent.has(exit)) throw new Error('silent');
        return exit;
      },
      bypass: async () => ({ tunnelHosts: [], bypass: [], connections: [], lookups: [] }),
      close: () => void alive.delete(exit),
    };
  };
  const reply = (c: Call): unknown => {
    if (c.method === 'eth_getTransactionCount') return '0x3';
    if (c.method === 'eth_getTransactionReceipt') return { status: '0x1' };
    const to = (c.params[0] as { to?: string }).to;
    if (c.method === 'eth_call' && to?.startsWith('0xca11'))
      return encodeFunctionResult({ abi: READ_ABI, functionName: 'aggregate3', result: Array(4).fill({ success: true, returnData: `0x${'0'.repeat(63)}9` }) as never });
    return `0x${sent.length.toString(16)}`;
  };
  const books = new Books(null, now);
  if (o.tickets !== 0) {
    const base = { epoch: 0, buyer: W[5]!, id: '1', buyTx: null, issueTx: null, status: 'good' as const, newBuyersAtIssue: 0, waitFor: 20, notBefore: 0 };
    books.books.push({ ...base, tickets: Array.from({ length: o.tickets ?? 5000 }, (_, i) => ({ ...ready[i % ready.length]! })) });
  }
  const taken: string[] = [];
  const lanes = new Lanes({ spawn, taken: () => taken, now, random, onEvent: (e) => events.push(e) });
  const recover = (raw: Hex) => recoverTransactionAddress({ serializedTransaction: raw as TransactionSerialized });
  const rules = new Rules({ declared: o.declared ?? [], chain: 97, now, recover, warn: (t) => said.push(t) });
  const farebox = new Farebox({ chain: 97, gateway: 'https://gw', publicNode: 'https://node', rules, lanes, books, now, random, say: (t) => said.push(t), ...(o.known ? { known: o.known } : {}), ...o.options });
  const ask = async (...calls: Call[]) => farebox.answer(calls.map((c, id) => ({ id, ...c })));
  const pass = async (ms: number, step = 1000) => {
    for (const end = time.now + ms; time.now < end; ) {
      time.now += step;
      await farebox.tick();
    }
  };
  /** Requests about wallets, the free timetable left out. */
  const rides = () => sent.filter((s) => s.calls.length > 0);
  return { farebox, rules, lanes, books, sent, rides, events, said, ask, pass, time, alive, silent, taken };
}
export const known = (...ws: Hex[]): Record<Hex, number> => Object.fromEntries(ws.map((w) => [w, 1]));
