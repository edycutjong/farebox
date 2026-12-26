/**
 * Every measured number on the static pages, read from the evidence when the page is built. In the pages they stand as
 * `{{name}}`; a name that is not here stops the build, so a figure cannot outlive the file it came from.
 */
import { readFileSync } from 'node:fs';
import { firewallRun } from '../report/src/firewall.ts';

const read = (name: string) => readFileSync(new URL(`../evidence/${name}`, import.meta.url), 'utf8');
const json = <T>(name: string) => JSON.parse(read(name)) as T;

interface Count { named: number; right: number; truePairs: number; precision: number; baseRate: number; auc: number; surePairs: number }
export interface Score { mode: string; hour: 'busy' | 'quiet'; label: string | null; strongest: 'regression' | 'ratios'; regression: Count; ratios: Count; rulesOnly?: { named: number; right: number } }
interface Timed { flow: string; ms: number[]; firstRequestToThisHost?: number | null }

export const median = (list: number[]): number => {
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const count = (n: number) => n.toLocaleString('en-US');
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export const { results } = json<{ results: Score[] }>('linking/scores.json');
export const score = (mode: string, hour: 'busy' | 'quiet' = 'busy'): Count & { label: string | null; rulesOnly: Score['rulesOnly'] } => {
  const r = results.find((x) => x.mode === mode && x.hour === hour)!;
  return { ...r[r.strongest], label: r.label, rulesOnly: r.rulesOnly };
};

export function facts(): Record<string, string> {
  const [key, busy, quiet] = [score('key-mixnet'), score('tickets-own-clock'), score('tickets-own-clock', 'quiet')];
  const report = json<{ at: string; rows: unknown[]; timed: Timed[]; tunnels: { readyMs: number }[]; baseline: { timed: Timed[] } }>('routing-report.json');
  const medians = (t: Timed[]) => t.map((x) => median(x.ms)).sort((a, b) => a - b);
  const [mixnet, direct] = [medians(report.timed), medians(report.baseline.timed)];
  const spent = json<{ rounds: { sentAtOnce: number; statuses: Record<string, number> }[] }>('double-spend.json').rounds;
  if (spent.some((r) => r.sentAtOnce !== 20 || r.statuses['200'] !== 1)) throw new Error('double-spend.json changed: the page says 1 of 20');
  const { profiles, runs: tabs, browserNetworkLog: net } = json<{ profiles: number; runs: { measured: { planted: { guard: string; policy: string | null; leaked: boolean } } }[]; browserNetworkLog: { requests: Record<string, number> } }>('browser-report.json');
  const direct_ = Object.keys(net.requests).filter((u) => !/^https:\/\/(farebox-bnb\.vercel\.app|farebox\.edycu\.dev|validator\.nymtech\.net)$|^wss:/.test(u));
  const chips = json<{ chainsWithout: { asExpected: boolean }[] }>('precompiles.json').chainsWithout;
  if (chips.length !== 2 || !chips.every((c) => c.asExpected)) throw new Error('precompiles.json: opBNB answers at the precompile addresses, and the pages say that it has none');
  const curve = json<{ results: { PAIRING: { signatures: number; allGenuine: { asExpected: boolean }; oneForged: { asExpected: boolean } } }[] }>('precompiles.json').results;
  if (!curve.every((c) => c.PAIRING.allGenuine.asExpected && c.PAIRING.oneForged.asExpected)) throw new Error('precompiles.json has a check that did not go as expected');
  const dead = json<{ connectionsOfTheMainProcess: string[]; answers: { code: number }[] }>('fail-closed.json');
  const wallet = json<{ minutes: number; ticketsUsed: number; hostsTheWalletContactedItself: Record<string, number> }>('wallet-session.json');
  const run = json<{ windowMs: number }>('linking/final-1/run-tickets-own-clock.json');
  const planted = json<{ planted: { verdict: string }[]; contractThatAsksForALookup: { viemDefault: { verdict: string } }; allCaught: boolean }>('planted.json');
  if (!planted.allCaught || !planted.contractThatAsksForALookup.viemDefault.verdict.startsWith('FAIL') || planted.planted.some((p) => !p.verdict.startsWith('FAIL'))) throw new Error('planted.json: a planted leak was not caught');
  if (!firewallRun(read('firewall-ci.txt')) || !tabs.every(({ measured: { planted: p } }) => p.guard && p.policy && !p.leaked)) throw new Error('a leak planted in CI or in the page got out');
  // The gateway decides when the page runs; this is how the page stands before it has asked. The local test build has a counter that sells.
  const closed = !process.env.VITE_DIRECT && !json<{ open: boolean }>('erc8004.json').open;
  const live = json<{ note: string; totals: { books: number; issued: number; refunded: number }; books: { id: number; outcome: string; buy: { gas: number }; issue?: { gas: number; explorer: string }; refund?: { explorer: string } }[] }>('live-books.json');
  const refunded = live.books.find((b) => b.refund)?.refund;
  if (!refunded) throw new Error('live-books.json: the front page links to a refund that happened');
  const first = live.books.find((b) => b.id === 1)!;
  if (!live.note.startsWith('Every buyer up to this block was a test wallet of ours')) throw new Error('live-books.json: the front page says that every buyer so far was us');
  const trip = json<{ at: string; seconds: number; transfer: { link: string } }>('journey.json');
  const visits = json<{ runs: { outcome: string; transferS?: number; transfer?: string }[] }>('clean-browser.json').runs;
  const rode = visits.filter((v) => v.outcome === 'transfer sent').map((v) => v.transferS!);
  if (rode.length < 4) throw new Error('clean-browser.json: fewer than four visits got as far as a transfer, and the front page says how long it takes');
  return {
    'counter': closed ? 'closed' : 'open',
    // While no books are on sale nobody holds a ticket, so the bus says that before any script has looked.
    'ride.none': closed ? '' : ' hidden',
    'ride.aboard': closed ? ' hidden' : '',
    'ride.books': closed ? 'Test books are not on sale right now. A look at the latest block is free at the counter.' : 'Books of test tickets are free at the counter.',
    // Those of the local client, one in CI behind a firewall, two in the page. /report lists them.
    'planted': String(planted.planted.length + 4),
    // report/src/linking/plan.ts: the clock's mean is a fifth of the window.
    'window': String(run.windowMs / 1000), 'clock.run': String(run.windowMs / 5000),
    'key.right': count(key.right), 'pairs': count(busy.truePairs),
    'busy.right': count(busy.right), 'busy.precision': pct(busy.precision), 'busy.chance': pct(busy.baseRate),
    'quiet.right': count(quiet.right), 'quiet.pairs': count(quiet.truePairs), 'quiet.precision': pct(quiet.precision), 'quiet.chance': pct(quiet.baseRate),
    'rules.right': count(busy.rulesOnly!.right), 'rules.wrong': count(busy.rulesOnly!.named - busy.rulesOnly!.right), 'rules.named': count(busy.rulesOnly!.named),
    'mixnet.low': count(Math.round(mixnet[0]!)), 'mixnet.high': count(Math.round(mixnet.at(-1)!)), 'direct.low': count(Math.round(direct[0]!)), 'direct.high': count(Math.round(direct.at(-1)!)), 'flows': String(mixnet.length),
    'first.high': (Math.max(...report.timed.map((t) => t.firstRequestToThisHost ?? 0)) / 1000).toFixed(1),
    'requests': String(report.rows.length),
    'tunnel.start': `${(median(report.tunnels.map((t) => t.readyMs)) / 1000).toFixed(1)} s`,
    'direct.requests': String(direct_.length), 'profiles': String(profiles),
    'signatures': String(curve[0]!.PAIRING.signatures), 'gas.buy': count(first.buy.gas), 'gas.issue': count(first.issue!.gas), 'issue.link': first.issue!.explorer, 'refund.link': refunded.explorer, 'books.issued': count(live.totals.issued), 'books.sold': count(live.totals.books), 'books.refunded': count(live.totals.refunded),
    'visits': String(visits.length), 'visits.rode': String(rode.length), 'visit.low': String(Math.floor(Math.min(...rode))), 'visit.high': String(Math.ceil(Math.max(...rode))), 'visit.last': visits.filter((v) => v.outcome === 'transfer sent').at(-1)!.transfer!,
    'trip.at': `${new Date(trip.at).getUTCDate()} Dec 2026`, 'trip.minutes': String(Math.ceil(trip.seconds / 60)), 'trip.link': trip.transfer.link,
    'report.at': `${new Date(report.at).getUTCDate()} Dec 2026, ${report.at.slice(11, 16)} UTC`,
    'dead.code': String(dead.answers[0]!.code), 'dead.connections': String(dead.connectionsOfTheMainProcess.length),
    'version': `v${(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version}`,
    'wallet.minutes': String(wallet.minutes), 'wallet.hosts': String(Object.keys(wallet.hostsTheWalletContactedItself).length), 'wallet.tickets': String(wallet.ticketsUsed),
  };
}
