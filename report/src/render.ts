/** Turns evidence/*.json into docs/ROUTING-REPORT.md and docs/LINKING-STUDY.md. No clock, no network, no number typed by hand: the same files give the same text. */
import { existsSync, readFileSync } from 'node:fs';
import type { Timed } from './calls.ts';
import { nodeClearnet, pageClearnet, type Clear } from './clearnet.ts';
import { firewallRun } from './firewall.ts';
import type { Score } from './linking/score.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const table = (head: string[], rows: (string | number)[][]) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map((c) => String(c).replaceAll('|', '\\|').replaceAll('\n', ' ')).join(' | ')} |`)].join('\n');
const median = (l: number[]) => {
  const s = [...l].sort((a, b) => a - b);
  return Math.round((s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2);
};
/** What a row really asked, where its name says more or less. */
const ASKED: Record<string, string> = {
  'price, epoch, key, crowd': 'current epoch; price, key and crowd are read the same way',
  'echo check and health probe of a lane': 'echo check and health probe of a lane; it also asks `icanhazip.com`, and the first answer counts',
};
const f2 = (x: number) => x.toFixed(2);
const count = (x: number) => x.toLocaleString('en-US');
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const range = ([a, b]: [number, number]) => `${f2(a)} to ${f2(b)}`;
const list = (x: string[]) => x.map((h) => `\`${h}\``).join(', ');

interface Result {
  mode: string;
  hour: 'busy' | 'quiet';
  runs: string[];
  delays?: { medianMs: number; p95Ms: number };
  label: string | null;
  rulesOnly?: { named: number; right: number; f1: number };
  strongest: 'regression' | 'ratios';
  regression: Score;
  ratios: Score;
  otherRuns: { run: string }[];
}
const best = (r: Result) => r[r.strongest];
const MODE: Record<string, string> = {
  'key-direct': '1. API key, direct (expected)',
  'key-mixnet': '2. API key, through the mixnet (expected; 6 tunnels, 24 customers)',
  'tickets-one-tunnel': '3. Tickets, one tunnel for all wallets of a customer (6 tunnels, 24 customers)',
  'tickets-own-lanes': 'Tickets, a customer\'s wallets never share a tunnel, no clock (further wallets wait 0 to 8 s)',
  'tickets-own-clock': '4. **farebox**: tickets, a customer\'s wallets never share a tunnel, own clock',
  'no-credential': 'As 4, ticket fields removed (what a keyless node would see; the same by construction, because neither attacker reads them)',
};

/** The wording rule was fixed before the final runs; this only applies it. `longAlwaysOn` is null when the simulation is missing or missed its own check. */
export function verdict(results: Result[], longAlwaysOn: number | null): { row: 1 | 2 | 3 | 4; text: string } {
  const stop4 = results.filter((r) => r.mode === 'tickets-own-clock');
  const stop2 = results.find((r) => r.mode === 'key-mixnet')!;
  const say = stop4.map((r) => {
    const s = best(r);
    const named = s.named === 0 ? 'named no pair' : `named ${s.named} pairs and was right about ${s.right}`;
    return `${r.hour === 'busy' ? 'with 48 wallets awake' : 'with 14 wallets awake'} it ${named} of the ${s.truePairs} true ones (AUC ${f2(s.auc)}, 95% interval ${range(s.aucInterval)}; guessing gives 0.50)`;
  });
  const numbers = `${say.join('; ')}. 5 exits carried all the wallets, and the client never switched off.`;
  // The stronger attacker is the one with the higher F1, but an AUC claim has to hold for both.
  const auc = Math.max(...stop4.flatMap((r) => [r.regression.aucInterval[1], r.ratios.aucInterval[1]]));
  const f1 = Math.max(...stop4.flatMap((r) => [r.regression.f1Interval[1], r.ratios.f1Interval[1]]));
  const sure = Math.max(...stop4.flatMap((r) => [r.regression.surePairsShare, r.ratios.surePairsShare]));
  const exposed = stop4.reduce((n, r) => n + best(r).wholeCustomers, 0);
  const all = stop4.reduce((n, r) => n + best(r).customersWithSeveral, 0);
  const tail = exposed ? ` ${exposed} of the ${all} customers with several wallets had every one of their pairs named, among the wrong ones.` : '';
  if (Math.max(...stop4.map((r) => best(r).f1)) >= best(stop2).f1) return { row: 4, text: `Tickets did not reduce linking in this test: ${numbers}${tail}` };
  if (auc <= 0.6) return { row: 1, text: `In this test the node did no better than guessing: ${numbers}${tail}` };
  if (f1 <= 0.5 && sure <= 0.1) return { row: 2, text: `${longAlwaysOn !== null && longAlwaysOn <= 0.5 ? 'While the client stays on, the' : 'In 90 seconds of traffic the'} node found few of the pairs: ${numbers}${tail}` };
  return { row: 3, text: `Tickets reduced linking, they did not stop it: ${numbers}${tail}` };
}

export function render(dir: string): { report: string; study: string } {
  const read = (f: string) => JSON.parse(readFileSync(dir + f, 'utf8')) as Json;
  const maybe = (f: string) => (existsSync(dir + f) ? read(f) : null);
  const lines = (f: string) => readFileSync(dir + f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Json); // prettier-ignore
  const r = read('routing-report.json');
  const planted = read('planted.json');
  const closed = read('fail-closed.json');
  const clock = read('clock.json');
  const pool = lines('pool.jsonl');
  const lanes = lines('lanes.jsonl');
  const options = read('tunnel-config.json');
  const book = read('book.json');
  const tab = read('browser-report.json');
  const live = read('clean-browser.json');
  const chips = read('precompiles.json');
  const scores = maybe('linking/scores.json');
  const long = maybe('linking/longlog.json');
  const check = maybe('linking/prediction-check.json');
  const rides = maybe('linking/first-ride.json');
  const day = String(r.at).slice(0, 10);
  const out: string[] = [];
  const add = (...s: string[]) => out.push(...s, '');
  const study: string[] = [];
  const tell = (...s: string[]) => study.push(...s, '');
  const looks = read('fingerprint.json');

  add('# Routing report', `Which connections farebox opens, through the mixnet or not, and what the node still learns. It covers the local client, measured on ${day} with Node ${r.node}, and the web page, measured on ${String(tab.at).slice(0, 10)} in ${tab.browser}, both against live hosts: the farebox gateway, two public BSC testnet nodes and the live Nym mixnet. **Measure it yourself, without installing anything:** open [the report page](https://farebox.edycu.dev/report) and press “Measure it in this tab”. The numbers of this run come from files in [\`evidence/\`](../evidence).`);
  add('```', 'npm run report -- BOOKFILE   # measure again, about six minutes', 'npm run report               # write this file again from the evidence', 'npm run web:report           # let the live page measure itself again, about a minute', '```');
  add('**What the track asks for, and where it is:**');
  add(table(['Required', 'Part', 'Measured in'], [
    ['Each outbound flow: through the mixnet or on the clearnet, and why', '[1](#1-every-connection)', '[`routing-report.json`](../evidence/routing-report.json), [`browser-report.json`](../evidence/browser-report.json), [`clean-browser.json`](../evidence/clean-browser.json)'],
    ['The source address with and without the mixnet', '[2](#2-source-address)', 'the same three files'],
    ['A check that catches or prevents a request around the mixnet', '[3](#3-the-check-that-catches-a-request-around-the-mixnet)', '[`planted.json`](../evidence/planted.json), [`firewall-ci.txt`](../evidence/firewall-ci.txt), [`fail-closed.json`](../evidence/fail-closed.json)'],
    [`Latency of at least three real flows: ${(r.timed as Timed[]).length} here, and every request of a visit`, '[4](#4-what-it-costs-in-time)', 'the first three files'],
  ])); // prettier-ignore
  add('Parts 5 to 8 go beyond that: what the node still learns behind the mixnet, and what is on chain. Two words of ours: the **free timetable** is `GET /api/head/97`, the latest block and gas price, without a ticket; the **gas drip** is a call that sends a new wallet a little test BNB, for one ticket.');
  const paid = r.purchase as { buyer: string; book: string; buyTx: string; issueTx: string; goodTickets: number; seconds: number } | null | undefined;
  add(
    paid
      ? `**The purchase in this run is a real one, on live BSC testnet.** A test wallet of ours bought book ${paid.book} through a mixnet tunnel of its own ([buy](https://testnet.bscscan.com/tx/${paid.buyTx})), and the contract checked all 50 signatures before it paid the operator ([issue](https://testnet.bscscan.com/tx/${paid.issueTx})): ${paid.goodTickets} good tickets after ${paid.seconds} s. The payment itself is public, sender included. The logs of the linking test in part 6 are older: their tickets were bought on a local fork of BSC testnet (\`evidence/book.json\`), and the live gateway took them.`
      : '**What was not live.** This run was made without a funded wallet: the purchase below is broadcast to the live node and refused, which shows the route, not a sale.',
  );

  // ── 1 ──
  add('## 1. Every connection', '**Through the mixnet.** Each row was run once for this report. "Lane" is a tunnel of its own.');
  const flowRows = r.rows as { id: string; flow: string; host: string; lane: string; exit: string | null; status: number | null; answer: string }[];
  const lane = (l: string) => (l.startsWith('0x') ? 'test wallet' : l);
  add(table(['Flow', 'Host', 'Lane', 'Exit address', 'Answer'], flowRows.map((x) => [ASKED[x.flow] ?? x.flow, `\`${x.host}\``, lane(x.lane), x.exit ?? 'none', (x.status === null ? x.answer : `${x.status}, ${x.answer}`).replace(/0x[0-9a-f]{64}/, (tx) => `[\`${tx.slice(0, 10)}…\`](https://testnet.bscscan.com/tx/${tx})`)])));
  const inside = r.hostsInsideTheTunnels as string[];
  add(`Name lookups for these hosts travel inside the tunnel too, as DNS over HTTPS to the resolvers farebox sets: ${list((options.options?.dohEndpoints ?? []).map((e: unknown) => (typeof e === 'string' ? e : JSON.stringify(e))))}. The Nym package’s own trace names the hosts of the requests, not of the lookups. In this run: ${list(inside)}. Not run here: \`farebox refund\`, which uses the same purchase tunnel and the same two public nodes.`);
  const tunnelHosts = [...new Set((r.bypass.workers as { tunnelHosts: string[] }[]).flatMap((w) => w.tunnelHosts))].sort();
  const clear = (rows: Clear[]) => table(['Flow', 'Host', 'Why'], rows.map((c) => [c.flow, c.host, c.why]));
  add('**On the clearnet, with the reason: the local client.**');
  add(clear(nodeClearnet(list(tunnelHosts.filter((h) => !h.startsWith('validator.'))), list([...new Set((r.baseline.connections as string[]).map((c) => c.replace(/^\w+ /, '')))]), list(r.bypass.lookups as string[]))));
  add('The Nym package also contains names of fallback hosts (`nymvpn.com`, `nym-frontdoor.vercel.app`, `rpc.nymtech.net` and others). When we blocked the main host in four ways, version 3.1.2 tried none of them and the tunnel did not start. One run each, in Node, at start only ([`tunnel-fallback.txt`](../evidence/tunnel-fallback.txt)). If a tunnel contacts one after it is up, the check in part 3 fails. One contacted during the start would show up in the list of entry gateways above.');
  add('**On the server side**, after the mixnet. None of these calls carries the IP address of the person who asked: gateway → BSC nodes `data-seed-prebsc-1-s1.bnbchain.org:8545`, `bsc-dataseed.bnbchain.org`, `opbnb-testnet-rpc.bnbchain.org`, `opbnb-mainnet-rpc.bnbchain.org`; the issuer and the relay inside the gateway → another BSC testnet node, one that serves event logs (`BOOKS_RPC`); gateway → its Postgres database at Neon; gateway → `validator.nymtech.net` for the list of Nym exits. Listed by hand from the source.');
  add('**Not covered:** what your own wallet or script opens besides farebox. A browser wallet asks its default nodes about other networks, and a viem or ethers script follows ERC-3668 lookups on its own unless told not to.');
  const wallet = maybe('wallet-session.json');
  if (wallet) {
    const own = Object.entries(wallet.hostsTheWalletContactedItself as Record<string, number>);
    add(`Measured with MetaMask 13.61.1, one account and one connected page, for ${wallet.minutes} minutes. farebox carried its BSC questions: ${wallet.httpRequests} requests, ${wallet.ticketsUsed} tickets, 0 direct connections of the farebox process. **In the same time the wallet itself contacted ${own.length} hosts directly**, among them ${own.slice(0, 3).map(([h, n]) => `\`${h}\` (${n} times)`).join(', ')} and \`api.segment.io\`. farebox cannot hide those. A book of 50 tickets lasts about ${Math.round((50 / wallet.ticketsUsed) * wallet.minutes)} minutes at this rate ([\`wallet-session.json\`](../evidence/wallet-session.json)).`);
  }

  // ── the page ──
  const runs = (tab.runs as { measured: Json; pageErrors: string[] }[]).map((x) => x.measured);
  const requests = tab.browserNetworkLog.requests as Record<string, number>;
  const n = runs.length;
  add(`### The web page`, `The live page measured itself in ${n} clean browser profiles side by side, each with a tunnel of its own.${tab.failed.length ? ` ${tab.failed.length} more did not get through: ${(tab.failed as Json[]).map((x) => x.failed).join('; ')}.` : ''} **Through the mixnet:**`);
  add(table(['Flow', 'Host', ...runs.map((_, i) => `Exit, profile ${i + 1}`), 'Answer'], [
    ...(runs[0]!.timed as Timed[]).map((t) => [t.flow, `\`${t.host}\``, ...runs.map((x) => x.echo.viaMixnet), t.answer]),
    ['echo check', `\`${String(tab.source.service).replace('https://', '')}\``, ...runs.map((x) => x.echo.viaMixnet), 'answered with the exit address'],
  ])); // prettier-ignore
  add('The ticketed read used tickets of ours.');
  type Sent = { page: string; host: string; what: string; exit: string; status: number | null; ms: number };
  const visits = (live.runs as Json[]).filter((x) => x.sent) as { run: number; sent: Sent[]; counterExit: string; rideExit: string; gatewayRows: string[]; transfer: string; ourWebHost?: { requestsAfter: string[] } }[];
  if (visits.length) {
    const all = visits.flatMap((v) => v.sent);
    const flows = [...new Set(all.map((x) => `${x.page}|${x.host}|${x.what}`))].sort((a, b) => Number(a.startsWith('ride')) - Number(b.startsWith('ride')));
    const rowsSeen = visits.flatMap((v) => v.gatewayRows.map((g) => g === `exit ${v.rideExit}`));
    add(`**A whole visit, from the counter to a transfer on the chain.** The page keeps a list of every request that goes into its tunnel, and shows it to the visitor on [the ride page](https://farebox.edycu.dev/ride). These are the lists of ${visits.length} visits in fresh profiles on ${String(live.date).slice(0, 10)}, ${all.length} requests together. ${all.filter((x) => x.status === null).length} got no answer.`);
    add(table(['Visit', 'Address our gateway saw at the counter', 'Address it saw on the ride', 'Requests', 'Transfer'], visits.map((v) => [v.run, `\`${v.counterExit}\``, `\`${v.rideExit}\``, v.sent.length, `[\`${v.transfer.split('/').at(-1)!.slice(0, 10)}…\`](${v.transfer})`])));
    add(table(['Page', 'Request', 'Host', 'Visits', 'Requests', 'Median ms', 'Slowest ms'], flows.map((f) => {
      const [page, host, what] = f.split('|') as [string, string, string];
      const mine = all.filter((x) => x.page === page && x.host === host && x.what === what);
      const ms = mine.filter((x) => x.status !== null).map((x) => x.ms);
      return [page, what, `\`${host}\``, visits.filter((v) => v.sent.some((x) => x.page === page && x.host === host && x.what === what)).length, mine.length, ms.length ? median(ms) : '–', ms.length ? Math.max(...ms) : '–'];
    }))); // prettier-ignore
    add(`The gateway agrees: in ${rowsSeen.filter(Boolean).length} of the ${rowsSeen.length} rows it wrote about these rides and showed to the visitor, the address is the exit of that visit's tunnel. The ${count(Math.max(...all.filter((x) => x.what.startsWith('order')).map((x) => x.ms)))} ms of the slowest order include the purchase on the chain, which the gateway waits for.`);
    const quiet = visits.filter((v) => v.ourWebHost?.requestsAfter.length === 0);
    const host = new URL(String(live.site)).host;
    const fromHost = quiet.flatMap((v) => v.sent).filter((x) => x.host === host && x.status !== null).length;
    if (quiet.length) add(`**Does our own web host hear from the visitor directly?** In these visits the pages and the gateway's API shared the name \`${host}\`, and our web host is us. Since 26 December 2026 the pages open at \`farebox.edycu.dev\`; the API stayed where it was, on the same host account, and these visits were not measured again. So we let Chromium write its own network log during these visits. After the counter had opened, the whole browser sent ${quiet.length === visits.length ? '**no request**' : `no request in ${quiet.length} of the ${visits.length} visits`} to that host, up to the end of the visit, while the page got ${fromHost} answers from it: every one of them came through the tunnel. The pages open from a copy the browser takes at the click on “Try it live in this tab”.`);
  }
  add('**On the clearnet, with the reason: the web page.**');
  add(clear(pageClearnet(list(Object.keys(requests).filter((h) => h.startsWith('wss:')).map((h) => h.replace('wss://', ''))))));
  add(`**The browser’s own record.** Chromium writes a log of everything its network code does. In all ${n} profiles together the whole browser sent requests to ${list(Object.keys(requests))} and to nobody else. It looked up ${(tab.browserNetworkLog.lookups as string[]).length} names, all of them in that list, tried ${tab.browserNetworkLog.tcpConnections} TCP connections and sent ${tab.browserNetworkLog.udpPacketsSent} UDP packets ([\`browser-report.json\`](../evidence/browser-report.json)). The exits and the BSC nodes do not appear in it: those requests left inside the tunnel. The gateway’s API had the same host name as the page then, so this log of the report page cannot tell the two apart. The visits above can, and the page’s content policy refuses a direct call.`);

  // ── 2 ──
  const e = r.echo;
  add('## 2. Source address', table(['Path', `What ${String(e.service).replace('https://', '')} saw`], [['Local client, through the mixnet', `\`${e.viaMixnet}\``], ...runs.map((x, i) => [`Web page, profile ${i + 1}, through the mixnet`, `\`${x.echo.viaMixnet}\``]), ['Direct', `\`${e.direct}\` (replaced)`]]));
  add(`Different addresses: **${e.different && tab.source.different ? 'yes' : 'no'}**, in both. ${e.note} The page cannot ask directly, its policy forbids that; its direct half was asked by a Node process on the same machine, at the same service.`);
  const g = e.sameLaneSeenByTheGateway;
  add(`The farebox gateway saw \`${g.address}\` on the same lane (${g.country}, AS${g.network}). On Nym's public list of exits: **${g.onNymsNodeList === null || g.onNymsNodeList === undefined ? 'not checked, the gateway had not loaded the list yet' : g.onNymsNodeList ? 'yes' : 'no'}**. ${g.address === e.viaMixnet ? 'It is the address the echo service saw.' : 'It is not the address the echo service saw: the lane changed its exit in between.'}`);

  // ── 3 ──
  const w = r.bypass.workers as { afterStart: string[]; bypass: string[] }[];
  const direct = w.flatMap((x) => x.bypass);
  add('## 3. The check that catches a request around the mixnet', `Node publishes every new TCP socket on \`net.client.socket\` and every UDP socket on \`udp.socket\`; a name lookup opens its socket below them, but \`async_hooks\` announces it. farebox listens to all three, in the main process and in each lane worker, from before the tunnel starts. In a worker, any host that was not already contacted or looked up while the tunnel was starting fails the check, and so does any question to a name server of its own; the hosts of that start are listed in part 1, Nym's API and entry gateways. The main process, the one that knows your addresses, may open nothing and look up nothing at all.`);
  const own = r.bypass.main as { connections: number; lookups: number };
  add(table(['Process', 'Connections and lookups around the tunnel', 'Verdict'], [['Main process, whole run', own.connections + own.lookups, own.connections + own.lookups === 0 ? 'PASS' : 'FAIL'], [`${w.length} lane workers, whole run`, direct.length, direct.length === 0 ? 'PASS' : `FAIL: ${direct.join(', ')}`]]));
  add(`Seen in the workers after their tunnels were up: ${list([...new Set(w.flatMap((x) => x.afterStart))].sort()) || 'nothing'}.`);
  add('**Does the check work?** Direct requests planted on purpose. FAIL is the right answer here.');
  const wall = existsSync(`${dir}firewall-ci.txt`) ? firewallRun(readFileSync(`${dir}firewall-ci.txt`, 'utf8')) : null;
  add(table(['Where', 'Planted', 'Output'], [...(wall ? [['CI container, main process', `\`${wall.planted}\``, `${wall.caught}. The firewall ${wall.stopped}`]] : []), ...(planted.planted as Json[]).map((p) => [p.where, `\`${p.planted}\``, p.verdict]), ['main process, a contract that asks for an ERC-3668 lookup, viem default', '`readContract`', planted.contractThatAsksForALookup.viemDefault.verdict], ['the same, with the setting farebox uses (`ccipRead: false`)', '`readContract`', planted.contractThatAsksForALookup.withCcipReadOff.verdict]]));
  const caught = (planted.planted as Json[]).filter((p) => String(p.verdict).startsWith('FAIL')).length + (wall ? 1 : 0) + (String(planted.contractThatAsksForALookup.viemDefault.verdict).startsWith('FAIL') ? 1 : 0) + (runs.every((x) => x.planted.guard) ? 1 : 0) + (runs.every((x) => x.planted.policy && !x.planted.leaked) ? 1 : 0);
  const tried = (planted.planted as Json[]).length + (wall ? 1 : 0) + 3;
  add(`**${tried} leaks planted, ${caught} caught or blocked:** every row above that says FAIL, and two in the page, further down. The last row above is no leak: it shows that farebox's setting stops the lookup.`);
  add('**Limits.** The check reports attempts in Node processes that load it. It detects, it does not block. In a worker it also excuses a new connection to a host of the tunnel\'s own start, because a reconnect looks like that: a direct call to exactly those hosts would not be caught. Blocking is the job of a firewall: in CI, two lanes run in a container that can reach only a DNS resolver, Nym\'s API and one entry gateway. One asks for gateway health, the free timetable, a block number and the ERC-8004 record at both public nodes and the echo check, sends an empty transaction to the ticket contract’s address from a wallet without funds, which is the route of a purchase, and asks for a book. The other sends one ticketed read and one ticketed transaction. All get through; the purchase and the transaction are refused for lack of funds' + (/book 1 is issued/.test(readFileSync(`${dir}firewall-ci.txt`, 'utf8')) ? ', and the request for a book answers with the transaction that issued book 1' : ' and the book because the contract was not on testnet yet') + '. A planted direct call is stopped ([`firewall-ci.txt`](../evidence/firewall-ci.txt)). The tickets are test tickets of our own, kept as a secret of the repository, six for each run. When they are used up the ticketed rows say NOT RUN, and the job still passes.');
  const codes = [...new Set((closed.answers as { code: number; message: string }[]).map((a) => `${a.code} ${a.message}`))];
  const fives = live.runs as Json[];
  const refused = fives.filter((x) => /security policy \(connect-src\) blocked/.test(x.plantedDirectRequest ?? '')).length;
  const down = live.mixnetDown as { refusedAfterS: number; saysSo: boolean };
  const sent = fives.filter((x) => x.outcome === 'transfer sent');
  const [rode, changed] = [sent.length, sent.filter((x) => x.waysIn > 1).length];
  add('### The web page: a guard that notices and a policy that blocks', 'Two mechanisms. A **leak guard** replaces `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `RTCPeerConnection` and `sendBeacon` before any other code runs; a call is recorded and throws. Behind it a **Content Security Policy** lets the page connect to Nym’s API and to WebSockets, and to nothing else, not even to the host it came from.');
  add(table(['Planted in the page', 'Result', 'Verdict'], [
    ['`new WebSocket()`, by the page’s own code', runs[0]!.planted.guard, runs.every((x) => x.planted.guard) ? 'PASS' : 'FAIL'],
    ['`fetch()` to a BSC node, past the guard', runs[0]!.planted.policy ?? 'not blocked', runs.every((x) => x.planted.policy && !x.planted.leaked) ? 'PASS' : 'FAIL'],
  ])); // prettier-ignore
  add(`The same in all ${n} profiles, and in ${refused} of ${fives.length} further visits of the live site on ${String(live.date).slice(0, 10)} ([\`clean-browser.json\`](../evidence/clean-browser.json)). In ${rode} of those ${fives.length} the visitor, with no wallet, got a book from the live contract and paid with it for a BSC testnet transfer, ${Math.floor(Math.min(...sent.map((x) => x.transferS)))} to ${Math.ceil(Math.max(...sent.map((x) => x.transferS)))} s after opening the front page${changed ? `; ${changed} of them needed another way into the mixnet` : ''}. Counter and ride left through different exits each time: ${sent.every((x) => x.counterExit !== x.rideExit) ? 'yes' : 'NO'}. With nothing planted the leak guard recorded ${runs.reduce((q, x) => q + x.leakGuardBeforeThePlantedOnes.length, 0)} attempts. With Nym’s API and every WebSocket blocked, the page ${down.saysSo ? `said “The mixnet did not answer” after ${down.refusedAfterS} s and showed a dated recording` : 'did not say so in time'}; it has no other way out.`);
  add('**Limits.** The guard is a check of our own code, not a wall against hostile code. The policy has to allow `wss:` in general, because gateway names are only known at run time, so a hostile script inside the page could still open a WebSocket. There is no such script: the policy also allows no code from any other host.');
  add('### When the mixnet is gone', `We killed every tunnel while the client ran and let no new one start. The endpoint answered \`${codes.join('`, `')}\` after ${closed.secondsUntilAnswer} s, and the main process opened ${closed.connectionsOfTheMainProcess.length} connections. The test cut the start of a tunnel to 6 s; the product waits up to 60 s, four times. farebox has no direct path to fall back to.`);
  const replaced = pool[0]!.replaced;
  const after = `after ${(replaced.msUntilAnswer / 1000).toFixed(1)} s, with ${replaced.ticketsUsed} tickets used: a ticket that may have been seen is never sent twice`;
  add(replaced.answered ? `We also killed one tunnel with a request inside. farebox opened another (${replaced.killedExit} → ${replaced.newExit}) and answered ${after}.` : `We also killed one tunnel with a request inside. farebox did **not** get an answer on a new one (${replaced.answer}), ${after}.`);

  // ── 4 ──
  add('## 4. What it costs in time', `Milliseconds, ${(r.timed as Timed[])[0]!.ms.length} runs per path, one request at a time from one machine in Asia. The first request to a host sets up the connection and is listed apart.`);
  const base = new Map((r.baseline.timed as Timed[]).map((t) => [t.flow, t]));
  add(
    table(
      ['Flow', 'Mixnet median', 'Mixnet slowest', 'Direct median', 'Direct slowest', 'Answer'],
      (r.timed as Timed[]).map((t) => {
        const b = base.get(t.flow)!;
        return [`\`${t.flow}\``, median(t.ms), Math.max(...t.ms), median(b.ms), Math.max(...b.ms), t.answer];
      }),
    ),
  );
  const firsts = (r.timed as Timed[]).filter((t) => t.firstRequestToThisHost !== null);
  add(`First request to a host: ${firsts.map((t) => `\`${t.host}\` ${t.firstRequestToThisHost} ms through the mixnet, ${base.get(t.flow)!.firstRequestToThisHost} ms direct`).join('; ')}.`);
  const ready = (r.tunnels as { readyMs: number }[]).map((t) => t.readyMs);
  add(`Starting a tunnel, until its exit has proven that it forwards: median ${(median(ready) / 1000).toFixed(1)} s, slowest ${(Math.max(...ready) / 1000).toFixed(1)} s, ${ready.length} tunnels.`);
  add('**What makes it slow, and what that buys.** Each packet waits a random moment at three mix nodes, and farebox leaves Nym\'s cover traffic and random sending times on, as they are by default ([`tunnel-config.json`](../evidence/tunnel-config.json)). By Nym\'s design this makes timing harder to follow for somebody who watches the network; we did not measure that. It does not hide timing from the server at the end: our gateway sees the moment each request arrives, and requests that enter the mixnet together tend to arrive together. This is why farebox adds a clock for each wallet ([part 5](#5-one-wallet-one-exit-one-clock)).');
  add(`**With several wallets, a read answered from the clock does not wait for this.** After a wallet's first turn, farebox refreshes each wallet on that wallet's own clock and answers your app from the last refresh. In the run below ${clock.answersFromTheLastRefresh} questions were answered at once from there, and ${clock.answersNotYetThere} came before the first refresh and got "no answer yet". For a new wallet that first turn can take a while: half an hour on average for the first one, up to seven days for each further one, so that they do not appear together. The price is age: with the shipped setting a balance is 30 minutes old on average, unless you ask for one wallet with \`farebox live\`.`);

  add('**The web page**, milliseconds, all profiles together. The direct half was taken outside the page, in Node on the same machine.');
  add(table(['Flow', 'Mixnet median', 'Mixnet slowest', 'Direct median', 'Requests timed'], (runs[0]!.timed as Timed[]).map((t, i) => {
    const ms = runs.flatMap((x) => (x.timed as Timed[])[i]!.ms);
    return [t.flow, median(ms), Math.max(...ms), median(tab.baseline.timed[i].ms), ms.length];
  }))); // prettier-ignore
  add(`First request to a host from the page: ${[...new Set((runs[0]!.timed as Timed[]).filter((t) => t.firstRequestToThisHost !== null).map((t) => t.host))].map((h) => `\`${h}\` ${median(runs.map((x) => (x.timed as Timed[]).find((t) => t.host === h)!.firstRequestToThisHost!))} ms`).join(', ')} (medians). Starting the page’s tunnel, until its exit had forwarded a request: ${runs.map((x) => (x.readyMs / 1000).toFixed(1)).join(', ')} s.`);

  // ── lanes and clock ──
  add('## 5. One wallet, one exit, one clock', `Four test wallets, live tunnels. Exit addresses all different: **${lanes[0]!.exitsAllDifferent ? 'yes' : 'no'}** (${lanes.slice(1).map((l) => `${l.lane} \`${l.exit}\``).join(', ')}).`);
  add(`An app opened ${clock.openingsMs.length} times and asked about all four wallets at once. Reads that left because the app asked: **${clock.readsThatLeftBecauseAnAppAsked}**. Requests about a wallet within 3 s after an opening: ${clock.requestsWithin3sAfterAnOpening}, where ${clock.expectedIfUnrelated} are expected if the two have nothing to do with each other: too few openings to prove that they do not, enough to show that nothing leaves at once. This run used a ${clock.clock}.`);

  // ── linking ──
  add('## 6. What the node can still work out');
  tell('# The linking study', 'What a node can still work out from its log when farebox pays with tickets: the runs, the attackers, every table and the simulations. The short version is [part 6 of the routing report](ROUTING-REPORT.md#6-what-the-node-can-still-work-out). Written from [`evidence/linking/`](../evidence/linking) by the same command, `npm run report`.');
  if (!scores) add('Not measured yet.');
  else {
    const results = scores.results as Result[];
    const always = long && check?.closeEnough ? Math.max(...(long.settings as Json[]).filter((s) => s.rule === 'own clock' && s.client === 'always on').map((s) => s.f1)) : null;
    const v = verdict(results, always);
    const asked = (`We gave the node's whole log to an attacker and asked which wallets belong to the same customer. ${v.text}`);
    add(asked);
    tell(asked);
    const how = ('24 simulated customers with 48 wallets, 90 seconds, real tunnels and the live gateway; three such runs, and six more quiet runs of 90 seconds with 6 customers and 14 wallets. All traffic is ours: a test rig sent it, with the client\'s clock and wallet rules. **The wallets did not have tunnels of their own.** In the last modes they shared 5 live tunnels, never two of one customer on the same one, and the gateway was reached under four host names so that customers on one tunnel do not wait for each other. The attacker knows the client\'s rules, was trained on labelled logs of the same mode and is told which client every request without a wallet came from. A real operator would have to guess the last two, but it has means this test leaves out: it sees who buys when, it can buy books itself to shrink the crowd, and one that also runs the web page, as we do, can match visits with requests by time. Its code and weights were frozen before the final runs ([`freeze.json`](../evidence/linking/freeze.json)); of two attackers the one with the higher F1 is shown.');
    tell(how);
    // The short version: what was tried, one table, the two sentences that keep it honest, and where the rest is.
    add('**How it was tested, and how that differs from the client you run.** 24 simulated customers with 48 wallets, or 6 with 14, for 90 seconds, over real tunnels and the live gateway; all traffic is ours, the tickets came from a local fork. The wallets shared 5 live tunnels, never two of one customer on the same one; the client you run opens one for each wallet. The clocks averaged 18 seconds to fit the run; the client you run uses 30 minutes, which was not measured live. The attackers were frozen before the final runs.');
    const shown = results.filter((x) => (x.hour === 'busy' && x.mode !== 'no-credential') || x.mode === 'tickets-own-clock');
    add(table(['How the node is paid', 'Wallets awake', 'Pairs named', 'Right', 'True pairs found'], shown.map((x) => { const b = best(x); return [MODE[x.mode]!, x.hour === 'busy' ? 48 : 14, b.named, typeof b.precision === 'number' ? pct(b.precision) : b.precision, `${b.right} of ${b.truePairs}`]; })));
    const two = results.filter((x) => x.rulesOnly);
    if (two.length) add(`**A pair the attacker missed is not a hidden pair.** Somebody who uses only two public rules of our client, no times and no tokens, names ${two.map((x) => `all ${x.rulesOnly!.right} true pairs among ${count(x.rulesOnly!.named)} with ${x.hour === 'busy' ? 48 : 14} wallets awake`).join(', and ')}. The share of right names is the number to look at.`);
    if (long) add('**It only works while the client stays on.** In a simulation of ten days, a client that runs 45 minutes a day is linked almost completely.');
    add('Every table, the second attacker, the one that has read our source, the simulations and the check that one of them failed: **[docs/LINKING-STUDY.md](LINKING-STUDY.md)**. Try your own on the same logs: `npm run attack -- --attacker ./yours.mjs`.');
    const l = looks as { from: string; to: string; throughTheMixnet: { requests: number; looks: { ja4: string; agent: string; headers: string; addresses: number }[] }; ofThose: Record<string, { requests: number; looks: { ja4: string }[] }>; direct: { requests: number; looks: { ja4: string }[] } };
    const one = l.throughTheMixnet.looks;
    const parts = l.ofThose as { theFiveBrowserVisits: { requests: number; looks: { ja4: string }[] }; theReportRunOfTheLocalClient: { requests: number; looks: { ja4: string }[] } };
    add(`**What the program itself gives away.** The gateway also logs the TLS fingerprint (JA4), the user-agent and the header names of every caller, and our attackers read them. In the test all customers ran the same program, so these could not tell them apart. Can they in real use? Our live log, which has no rows for health checks and for reads of the public log, holds ${count(l.throughTheMixnet.requests)} requests that came through ${one.reduce((n, x) => n + x.addresses, 0)} exits between ${l.from.slice(0, 16).replace('T', ' ')} and ${l.to.slice(0, 16).replace('T', ' ')} UTC, from the web page and from the local client. ${one.length === 1 ? `**All of them look the same:** one fingerprint (\`${one[0]!.ja4}\`), one user-agent, one set of header names (plus the two that only a request with a body has). That includes ${parts.theFiveBrowserVisits.requests} requests of five earlier browser visits and ${parts.theReportRunOfTheLocalClient.requests} of an earlier report run of the local client. The Nym package makes the TLS connection itself. We have tried headless Chromium and Node 22 only.` : `They show ${one.length} different ones.`} The requests in the same log that did not come through the mixnet, from Node, curl and our host's timer, show ${new Set(l.direct.looks.map((x) => x.ja4)).size}. A newer version of the package may look different, so somebody who does not update could stand out ([\`fingerprint.json\`](../evidence/fingerprint.json), made by \`report/src/fingerprint.ts\`, which needs the gateway's database).`);
    const row = (x: Result) => {
      const s = best(x);
      return [MODE[x.mode]!, s.named, typeof s.precision === 'number' ? pct(s.precision) : s.precision, `${s.right} of ${s.truePairs}`, `${f2(s.f1)} (${range(s.f1Interval)})`, `${f2(s.auc)} (${range(s.aucInterval)})`, s.surePairs, `${s.wholeCustomers} of ${s.customersWithSeveral}`];
    };
    const head = ['How the node is paid', 'Pairs named', 'Right', 'True pairs found', 'F1 (95%)', 'AUC (95%)', 'Sure pairs', 'Whole customers'];
    for (const hour of ['busy', 'quiet'] as const) {
      const rows = results.filter((x) => x.hour === hour);
      if (!rows.length) continue;
      tell(`**${hour === 'busy' ? '48 wallets awake' : 'Quiet runs, 14 wallets awake'}.** Naming every pair is right ${pct(best(rows[0]!).baseRate)} of the time and scores F1 ${f2(best(rows[0]!).f1NamingEveryPair)}. ${rows.find((x) => x.label)?.label ?? ''}`, '', table(head, rows.map(row)));
    }
    const plain = results.filter((x) => x.rulesOnly);
    if (plain.length)
      tell(`**A simpler attacker finds all pairs, at about the same precision.** Two wallets of one customer never share an exit, and only customers with several wallets are on a clock. Someone who knows these two rules and looks at nothing else, no times, no tokens, ${plain.map((x) => { const q = x.rulesOnly!; return `names ${q.named} pairs with ${x.hour === 'busy' ? '48' : '14'} wallets awake, among them all ${q.right} of the ${best(x).truePairs} true ones (${pct(q.right / q.named)} right, F1 ${f2(q.f1)})`; }).join(', and ')}. So a pair that our attackers missed is not a hidden pair: it is one among many candidates, and the share of right names is the number to look at. We added this comparison after seeing the results; it does not change the wording above.`);
    const added = maybe('linking/rules-attacker.json');
    if (added) {
      const rows = (added.results as Result[]).map((x) => ({ x, s: best(x), f: best(results.find((y) => y.mode === x.mode && y.hour === x.hour)!) }));
      tell(`**Added after the freeze: an attacker that has read our source.** It throws out every pair that breaks one of those two rules, then weighs times, tokens and habits of the rest. It learned from the tuning logs only and was scored on the same final logs, but we wrote it with the results above known, so it is no blind test and changes no verdict.`);
      tell(table(head, rows.map(({ x, s }) => [x.hour === 'busy' ? '48 wallets awake' : 'Quiet runs, 14 wallets', s.named, typeof s.precision === 'number' ? pct(s.precision) : s.precision, `${s.right} of ${s.truePairs}`, `${f2(s.f1)} (${range(s.f1Interval)})`, `${f2(s.auc)} (${range(s.aucInterval)})`, s.surePairs, `${s.wholeCustomers} of ${s.customersWithSeveral}`])));
      tell(`${rows.every(({ s, f }) => s.f1 <= f.f1) ? 'Knowing the rules did not make it stronger than the frozen attackers' : 'Knowing the rules made it stronger than the frozen attackers'}: F1 ${rows.map(({ x, s, f }) => `${f2(s.f1)} against ${f2(f.f1)} with ${x.hour === 'busy' ? '48' : '14'} wallets awake`).join(', ')}. The frozen ones were already given both facts as features ([\`rules-attacker.json\`](../evidence/linking/rules-attacker.json)).`);
    }
    const other = results.filter((x) => x.mode === 'tickets-own-clock').map((x) => { const o = x.strongest === 'regression' ? x.ratios : x.regression; return `${f2(o.auc)} (${range(o.aucInterval)}) with ${x.hour === 'busy' ? '48' : '14'} wallets`; });
    tell(`The other of our two frozen attackers scores a lower F1 on farebox, and ranks its pairs with an AUC of ${other.join(' and ')}.`);
    const hit = results.filter((x) => x.mode === 'tickets-own-clock').map((x) => `${pct(best(x).siblingHit)} with ${x.hour === 'busy' ? '48' : '14'} wallets, where a blind guess is right ${pct(best(x).siblingChance)} of the time`);
    tell(`Asked for its single best guess about a wallet that has a sibling, the attacker is right for ${hit.join(', and ')}.`);
    const plays = ['final-1', 'final-2', 'final-3'].map((s) => maybe(`linking/${s}/run-tickets-own-clock.json`)!);
    const sum = (k: string) => plays.reduce((n, p) => n + Number(p[k]), 0);
    tell(`**What the clock costs the user.** In the three busy runs the client refused ${sum('questionsRefusedByTheClient')} questions of the apps because they would have tied two wallets together, and sent ${sum('answeredAboutWallets')} requests about wallets. Another ${sum('withoutWallet')} requests named no wallet; they leave on the client's shared lane, so the node knows that they belong to one client. **When the tickets of a client run out, all its wallets go silent together, and that links them.** \`farebox status\` warns a day ahead.`);
    tell('*Sure pairs*: true pairs the node can name while nine of ten names are right. *Whole customers*: every pair of a person found. AUC counts only pairs of wallets whose owners have several (with farebox: those on a clock).');
    tell(`How late requests reached the gateway, median and 95th percentile: ${results.filter((x) => x.delays && x.mode !== 'no-credential').map((x) => `${x.mode}${x.hour === 'quiet' ? ' (quiet)' : ''} ${(x.delays!.medianMs / 1000).toFixed(1)} s and ${(x.delays!.p95Ms / 1000).toFixed(1)} s`).join('; ')}. These times are longer than those in the routing report because here many customers shared each tunnel, and mix-fetch sends one request at a time to a host, so they queued. A run with a 95th percentile over 30 s does not count: requests that late are a third of the 90-second window out of place, which hides wallets from the attacker for a reason that has nothing to do with farebox. The limit was set before the final runs.`);
    const again = results.flatMap((x) => x.otherRuns.map((o) => o.run));
    tell(again.length ? `Runs that were repeated because a tunnel failed or held requests back are kept and scored too: ${list([...new Set(again)])}.` : 'No final run had to be repeated.');
    tell('**What this test leaves out:** wallets the node has never seen, `farebox live`, estimates and sends (a transaction is public on chain anyway), and lanes that retire. The clock ran at a mean of 18 seconds to fit the window; the product uses 30 minutes.');
    tell('Try your own attacker on the same logs: `npm run attack -- --attacker ./yours.mjs`.');
  }
  if (long) {
    tell('### Over days', '**Simulated from recorded delays**, no network: the client\'s timing functions (clock, wait, life of a lane) on a simulated time line, with its lane and token rules modelled again, 20 populations per row, the attacker trained again for each.');
    tell(table(['Days of log', 'Client', 'Rule', 'F1 (95%)', 'AUC (95%)', 'Whole customers'], (long.settings as Json[]).map((s) => [s.days, s.client, s.rule, `${f2(s.f1)} (${range(s.f1Interval)})`, `${f2(s.auc)} (${range(s.aucInterval)})`, s.wholeCustomers])));
    const row = (days: number, client: string, rule: string) => (long.settings as Json[]).find((s) => s.days === days && s.client === client && s.rule === rule)!;
    const [on, off, none] = [row(10, 'always on', 'own clock'), row(10, '45 minutes a day', 'own clock'), row(10, 'always on', 'no clock')];
    tell(`**The clocks only help while the client stays on.** After 10 days the attacker scores F1 ${f2(on.f1)} against a client that never stops, ${f2(off.f1)} against one that runs 45 minutes a day, and ${f2(none.f1)} when there is no clock at all. Hours in which all your wallets are awake together, day after day, give them away. Only wallets the node saw are counted; in one day of 45 minutes it never saw ${row(1, '45 minutes a day', 'own clock').walletsNeverSeen}.`);
    if (check) {
      const best = (x: Json) => Math.max(x.regression.f1, x.ratios.f1);
      const kind = Object.values(check.modes as Json).every((c: Json) => best(c.predicted) < best(c.measured));
      tell(`Before the quiet runs we wrote down what a second simulation expects of them. It draws the delays in the same way, but it is not the code behind the table above. Close enough meant: F1 and AUC inside the measured interval, and the median time between two wallets of one customer within 20%. ${check.closeEnough ? 'It was close enough by the rule we had set.' : `**${String(check.sentence)[0]!.toUpperCase()}${String(check.sentence).slice(1)}**${kind ? ', and for the stronger attacker it expected less linking than we then measured' : ''}, so do not read the rows above as exact${kind ? ': the second simulation was too kind to farebox, and these may be too' : ''}. We use them for one warning only, the one above. A likely reason: it draws every delay by itself, while real requests that leave together are late together.`}`);
      const name = { 'tickets-own-lanes': 'no clock', 'tickets-own-clock': 'own clock' } as Record<string, string>;
      tell(table(['Quiet runs', 'F1 expected', 'F1 measured', 'AUC expected', 'AUC measured', 'Median gap expected', 'Median gap measured'], Object.entries(check.modes as Json).flatMap(([m, c]) => (['regression', 'ratios'] as const).map((k) => [`${name[m]}, ${k}`, f2(c.predicted[k].f1), `${f2(c.measured[k].f1)} (${range(c.measured[k].f1Interval)})`, f2(c.predicted[k].auc), `${f2(c.measured[k].auc)} (${range(c.measured[k].aucInterval)})`, `${(c.predicted.medianGapMs / 1000).toFixed(1)} s`, `${(c.measured.medianGapMs / 1000).toFixed(1)} s`]))));
    }
  }
  if (rides) {
    const all = rides.firstRides as { rule: string; purchasesPerHour: number; matched: number }[];
    const rules = [...new Set(all.map((x) => x.rule))];
    const rates = [...new Set(all.map((x) => x.purchasesPerHour))].sort((a, b) => a - b);
    tell('### From purchase to first ride', 'A purchase is public on chain. **Simulated:** how often time alone matches a first ride to the purchase of its book. For the rule that counts new buyers it is the worst of three ways the issuer can play; the other two rules were only run with an issuer that issues at once. `farebox status` shows RIDE or WAIT by the first rule. It is advice, not a lock.');
    tell(table(['Waiting rule', ...rates.map((x) => `${x} purchases an hour`)], rules.map((rule) => [rule, ...rates.map((p) => { const m = all.filter((x) => x.rule === rule && x.purchasesPerHour === p).map((x) => x.matched); return m.length ? f2(Math.max(...m)) : 'not run'; })]))); // prettier-ignore
    tell(table(['New customers a day', 'New wallets matched to each other, F1, farebox rule', 'The same if all start at once'], (rides.newWallets as Json[]).map((x) => [x.newCustomersPerDay, f2(x.f1ShippedRule), f2(x.f1AllStartWithTheClock)])));
  }

  // ── log ──
  add('## 7. The node\'s whole log', 'The gateway stores one row per ride, timetable or issue request, with these fields and no others. Health checks and look-ups in the log are not stored. The raw files of all runs are in [`evidence/linking/`](../evidence/linking); they hold test traffic only.');
  const sample = existsSync(`${dir}linking/tune/node-log-tickets-own-clock.jsonl`) ? lines('linking/tune/node-log-tickets-own-clock.jsonl')[0]! : null;
  if (sample) add(list(Object.keys(sample).sort()));
  const sold = read('live-books.json');
  const onChain = sold.books as { id: number; paidBy: string; outcome: string; buy: { gas: number; explorer: string }; issue?: { gas: number; explorer: string }; refund?: { gas: number; explorer: string }; secondsBetween?: number }[];
  const spread = (list: number[]) => (Math.min(...list) === Math.max(...list) ? count(list[0]!) : `${count(Math.min(...list))} to ${count(Math.max(...list))}`);
  const done = onChain.filter((b) => b.issue);
  const back = onChain.filter((b) => b.refund);
  add('## 8. Purchases', `**On live BSC testnet:** [\`FareboxBooks\`](https://testnet.bscscan.com/address/${sold.deploy.books.address}) sold ${sold.totals.books} books up to block ${sold.upToBlock}, to ${sold.totals.buyers} buyers. ${sold.note} ${done.length} were issued: the contract checked 50 signatures each time and only then paid the operator, ${spread(done.map((b) => b.secondsBetween!))} s after the purchase. Gas: ${spread(done.map((b) => b.buy.gas))} to buy, ${spread(done.map((b) => b.issue!.gas))} to issue. ${done.filter((b) => b.paidBy.startsWith('our relay')).length} were paid by our test relay for an order the buyer had signed, the rest by the buyer. Read back from the chain by \`node report/src/live-books.ts\`, without a key ([\`live-books.json\`](../evidence/live-books.json)).`);
  const trip = maybe('journey.json');
  if (trip?.pass) {
    const gas = (trip.steps as { command: string; output: string }[]).find((s) => s.command.includes('farebox_drip'))!.output.replaceAll('"', '');
    add(`**The local client, from nothing to a mined transfer.** On ${String(trip.at).slice(0, 10)}, with a new wallet, the commands a person types (\`node report/src/journey.ts\` runs them one after another): \`farebox buy --test\`, \`farebox run\`, test gas asked for through the endpoint ([\`${gas.slice(0, 10)}…\`](https://testnet.bscscan.com/tx/${gas})), then a plain \`cast send\` pointed at \`127.0.0.1\`: [mined in block ${trip.transfer.block}](${trip.transfer.link}), ${Math.round(trip.seconds)} s after the first command. The main process opened ${trip.status.connectionsOfThisProcess} connections of its own, and nothing left a lane outside its tunnel (${trip.status.bypass.length} attempts). The first try failed: \`cast\` offered a fee the node refuses. What we changed is in the [DX report](DX-REPORT.md) ([\`journey.json\`](../evidence/journey.json)).`);
  }
  if (back.length) add(`**A refund, for real.** ${back.map((b) => `In book ${b.id} we spoiled one of the 50 points on purpose. The gateway would not sign it, so nobody was paid, and after the hour the buyer took the money back: [buy](${b.buy.explorer}), [refund](${b.refund!.explorer}).`).join(' ')}`);
  add(`**Before that, on a local fork**: ${book.booksIssued} books for the ${book.newBuyers} test buyers of the linking test, and ${book.testBuyers.goodTickets} tickets that verify ([\`book.json\`](../evidence/book.json)). Those transactions open in no explorer.`);
  const [testnet, mainnet] = chips.results as Json[];
  const says = (c: Json) => `G1ADD ${c.G1ADD.asExpected ? 'correct' : 'WRONG'}, G1MSM over ${c.G1MSM.points} points ${c.G1MSM.asExpected ? 'correct' : 'WRONG'}, pairing over ${c.PAIRING.signatures} blind signatures ${c.PAIRING.allGenuine.asExpected ? 'accepted' : 'NOT ACCEPTED'}, the same with one forged ${c.PAIRING.oneForged.asExpected ? 'refused' : 'NOT REFUSED'}`;
  add(`**The chain’s own check, asked without our contract:** the BLS12-381 precompiles that check a book were called with \`eth_call\` on ${String(chips.at).slice(0, 10)}. ${testnet!.chain}: ${says(testnet!)}. ${mainnet!.chain}: ${says(mainnet!)}. ${(chips.chainsWithout as Json[]).map((c) => c.chain).join(' and ')}: ${(chips.chainsWithout as Json[]).every((c) => c.asExpected) ? 'an empty answer at both addresses asked, so a book cannot be checked there' : 'WRONG: something answered'}. Inputs are new at every run, the answers are in [\`precompiles.json\`](../evidence/precompiles.json); again with \`node report/src/precompiles.ts\`.`);
  const wrote = maybe('live-write.json');
  if (wrote?.pass)
    add(`**One sponsored transaction through the mixnet**, not a ticket purchase: a throwaway wallet registered itself in the ERC-8004 registry on live BSC testnet, block ${wrote.block}, [\`${String(wrote.transaction).slice(0, 10)}…\`](${wrote.explorer}). It was signed here, sent to MegaFuel, which paid the gas, and confirmed at \`${wrote.calls.at(-1).host}\`, all through one tunnel with exit \`${wrote.exit}\`; the process opened ${wrote.directConnections.mainProcess} direct connections. This is a script of its own (\`node report/src/live-write.ts\`), the client does not use MegaFuel ([\`live-write.json\`](../evidence/live-write.json)).`);
  add('## Limits', 'One machine, one day, one place. The mixnet hides where a request comes from; it does not hide what is asked, and the node sees every wallet address you ask about. Transactions and purchases are public on chain, sender included. **We run the only gateway.** It decides when a book is issued, and it can buy books itself, so the number of new buyers can look larger than the crowd really is. The first-ride table in the [linking study](LINKING-STUDY.md) assumes that it does not. Hiding in a crowd needs a crowd: with one user, the node knows who it is.');
  return { report: out.join('\n').trimEnd() + '\n', study: study.join('\n').trimEnd() + '\n' };
}
