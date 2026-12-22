/**
 * What the wallet apps of the test customers do: the same wallets, questions and times in every mode.
 * `node report/src/linking/trace.ts --seed tune` writes trace.csv and truth.csv, byte for byte the same each time.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Hex } from 'viem';
import { seeded, shuffle } from './random.ts';

export const WINDOW_MS = 90_000;
export const PER_WALLET = 5;
/** Real token contracts on BSC testnet, from common to rare. The first four are in the client's common list. */
export const TOKENS: readonly Hex[] = [
  '0xae13d989dac2f0debff460ac112a837c89baa7cd', // WBNB
  '0x337610d27c682e347c9cd60bd4b3b107c9d34ddd', // USDT
  '0x64544969ed7ebf5f083679233325356ebe738930', // USDC
  '0xed24fc36d5ee211ea25a80239fb8c4cfd80f12ee', // BUSD
  '0xec5dcb5dbf4b114c9d0f65bccab49ec54f6a0867', // DAI
  '0xd66c6b4f0be8ce5b39d52e0fd1344c389929b378', // ETH
  '0x6ce8da28e2f864420840cf74474eff5fd80e65b8', // BTCB
  '0xfa60d973f7642b748046464e165a65b7323b0dee', // CAKE
];
const SIZES = { busy: [4, 4, 4, 4, 4, 4, 2, 2, 2, 2, 2, 2, ...Array<number>(12).fill(1)], quiet: [4, 4, 2, 2, 1, 1] };

export type Ask = 'block' | 'balance' | 'nonce' | 'token';
export interface Planned {
  t: number;
  customer: number;
  /** Null for the block number, which names no wallet. */
  wallet: Hex | null;
  ask: Ask;
  token: Hex | null;
  /** 0 or 1: which of the customer's two openings, and the wallet's place in it. */
  opening: number;
  place: number;
}
export interface Trace {
  seed: string;
  customers: { wallets: Hex[]; tokens: Hex[]; habit: number }[];
  plan: Planned[];
}

/** Three app habits: what the app asks about a wallet at the first and at the second opening. t0, t1 are the customer's tokens. */
const HABITS = [
  [['balance', 't0', 'nonce'], ['balance', 't1']],
  [['t0', 't1', 'balance'], ['t0', 'balance']],
  [['nonce', 'balance', 't0'], ['nonce', 't1']],
] as const;

export function makeTrace(seed: string): Trace {
  const random = seeded(`farebox trace ${seed}`);
  const plan: Planned[] = [];
  const sizes = seed.startsWith('quiet') ? SIZES.quiet : SIZES.busy;
  const customers = sizes.map((size, customer) => {
    const wallets = Array.from({ length: size }, (_, i) => {
      const h = createHash('sha256').update(`farebox test wallet ${seed} ${customer} ${i}`).digest('hex');
      return `0x${h.slice(24)}` as Hex;
    });
    // Two different tokens, token k with weight 1/k.
    const pick = (not = -1): number => {
      const total = TOKENS.reduce((s, _, k) => s + (k === not ? 0 : 1 / (k + 1)), 0);
      let x = random() * total;
      for (let k = 0; k < TOKENS.length; k++) if (k !== not && (x -= 1 / (k + 1)) < 0) return k;
      return not === TOKENS.length - 1 ? 0 : TOKENS.length - 1;
    };
    const first = pick();
    const tokens = [TOKENS[first]!, TOKENS[pick(first)]!];
    const habit = Math.floor(random() * 3);
    let [a, b] = [0, 0];
    while (Math.abs(a - b) < 20_000) [a, b] = [random() * (WINDOW_MS - 5000), random() * (WINDOW_MS - 5000)];
    [Math.min(a, b), Math.max(a, b)].forEach((start, opening) => {
      plan.push({ t: Math.round(start), customer, wallet: null, ask: 'block', token: null, opening, place: 0 });
      shuffle(wallets, random).forEach((wallet, place) => {
        const at = start + random() * 1500;
        HABITS[habit]![opening]!.forEach((what, i) => {
          const token = what === 't0' ? tokens[0]! : what === 't1' ? tokens[1]! : null;
          plan.push({ t: Math.round(at + i * 150), customer, wallet, ask: token ? 'token' : (what as Ask), token, opening, place });
        });
      });
    });
    return { wallets, tokens, habit };
  });
  return { seed, customers, plan: plan.sort((x, y) => x.t - y.t || x.customer - y.customer) };
}

export function traceCsv(t: Trace): string {
  const rows = t.plan.map((p) => [p.t, p.customer + 1, p.wallet ?? '', p.ask, p.token ?? ''].join(','));
  return ['t_ms,customer,wallet,ask,token', ...rows].join('\n') + '\n';
}
export function truthCsv(t: Trace): string {
  const rows = t.customers.flatMap((c, i) => c.wallets.map((w) => `${w},${i + 1}`)).sort();
  return ['wallet,customer', ...rows].join('\n') + '\n';
}
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { seed: { type: 'string', multiple: true, default: ['tune'] } } });
  for (const seed of values.seed) {
    const dir = fileURLToPath(new URL(`../../../evidence/linking/${seed}/`, import.meta.url));
    mkdirSync(dir, { recursive: true });
    const t = makeTrace(seed);
    writeFileSync(`${dir}trace.csv`, traceCsv(t));
    writeFileSync(`${dir}truth.csv`, truthCsv(t));
    console.log(seed, 'truth', sha256(truthCsv(t)), 'planned', t.plan.length);
  }
}
