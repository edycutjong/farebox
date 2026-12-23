/** What the build writes into the pages: the parts drawn from recorded runs, so that they are there before (and without) any script. */
import { readFileSync } from 'node:fs';
import { DIE, NS, heap, landing, short, slip, stub, ties } from './src/paper.ts';
import { readRiders, type Riders } from './src/riders.ts';
import { deck } from './deck.ts';
import { text } from './html.ts';
import { inShort, measured, reportPage } from './report-page.ts';
import { results, score } from './facts.ts';

const evidence = (name: string) => readFileSync(new URL(`../evidence/${name}`, import.meta.url), 'utf8');
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export const riders: Riders = readRiders(evidence('linking/final-1/node-log-key-mixnet.jsonl'), evidence('linking/final-1/node-log-tickets-own-clock.jsonl'), evidence('linking/final-1/truth.csv'));

const REPO = 'https://github.com/edycutjong/farebox';
const LINKS = [['/#how', 'How it works'], ['/report', 'Routing report'], ['/baseline', 'Your address'], ['/pitch', 'Pitch deck']] as const;
const bar = (page: string) =>
  `<header class="bar"><a class="brand" href="/">FAREBOX</a><nav aria-label="Pages">${LINKS.map(([href, name]) => `<a href="${href}"${href === `/${page}` ? ' aria-current="page"' : ''}>${name}</a>`).join('')}<a href="${REPO}" target="_blank" rel="noreferrer noopener">Source</a></nav></header>`;

/** The operator's card for the first person in the log who has four wallets. The script deals the others. */
function card(): string {
  const { key, exit, keyed } = riders.riders[0]!;
  return `<header><b class="who">ONE CUSTOMER</b><p><b class="n">4 wallets</b><span class="key">${key}</span><span class="exit">from ${exit}</span></p></header>
  <ul>${keyed.map((r) => `<li><span>${r.at}</span><strong>${short(r.wallet)}</strong><span>${r.method}</span></li>`).join('')}</ul>${ties()}<div class="guess" aria-live="polite" hidden></div>`;
}

/** Two books of fifty punches on the counter's dark plate: all good, and one with a square hole in it. */
function holes(): string {
  const sheet = (x: number, forged: number) => {
    const at = (i: number) => `translate(${x + 32 + (i % 10) * 26},${34 + Math.floor(i / 10) * 28})`;
    const cut = Array.from({ length: 50 }, (_, i) => (i === forged ? `<rect x="-6.6" y="-6.6" width="13.2" height="13.2" transform="${at(i)} rotate(8)"/>` : `<use href="#die" transform="${at(i)} scale(.7) rotate(45)"/>`)).join('');
    const mark = forged < 0 ? '' : `<circle r="16" transform="${at(forged)}" class="ring"/>`;
    return `<rect x="${x}" width="298" height="180" class="plate"/><mask id="book${x}"><rect x="${x + 10}" y="10" width="278" height="160" fill="#fff"/><g fill="#000">${cut}</g></mask><rect x="${x + 10}" y="10" width="278" height="160" class="stock" mask="url(#book${x})"/>${mark}`;
  };
  return `<figure class="books"><svg xmlns="${NS}" viewBox="0 0 616 180" role="img" aria-label="Two sheets of fifty punches. In the second one punch has the wrong shape."><defs><path id="die" d="${DIE}"/></defs>${sheet(0, -1)}${sheet(318, 27)}</svg>
  <figcaption><span><b>Fifty good:</b> the pairing says 1.</span><span><b>One forged:</b> <span class="nw">it says 0.</span></span></figcaption></figure>`;
}

/** One request and its six stops: what each can read, in words and as the packet looks from there. */
const STOPS = [
  { kind: 'home', name: 'Farebox', by: 'the program you run', sees: ['Everything', 'at 127.0.0.1:8545'], blind: null, from: true, asks: true },
  { kind: 'nym', name: 'Entry gateway', by: 'run by a Nym operator', sees: ['Your IP address', 'and that you use Nym'], blind: ['Your question', 'or where it goes'], from: true, asks: false },
  { kind: 'nym', name: 'Three mix layers', by: 'run by Nym operators', sees: ['A sealed packet', 'and the stops beside it'], blind: ['Your IP or question', 'or where it goes'], from: false, asks: false },
  { kind: 'nym', name: 'Exit gateway', by: 'run by a Nym operator', sees: ['Where it goes', 'to our gateway'], blind: ['Your IP or question', 'it stays under TLS'], from: false, asks: false },
  { kind: 'ours', name: 'Farebox gateway', by: 'run by us, the only one', sees: ['Your question', 'the wallet, time, ticket, kind of program'], blind: ['Your IP address', 'or, from the ticket, who bought it'], from: false, asks: true },
  { kind: 'ours', name: 'BNB node', by: 'run by BNB Chain', sees: ['Your question', 'and the wallet in it'], blind: ['Your IP address', 'or the ticket'], from: false, asks: true },
] as const;
const stops = (words = true) => {
  const line = (label: string, value: string, seen: boolean) => `<span>${label}</span><b${seen ? '' : ' class="covered"'}>${value}</b>`;
  const say = (cls: string, label: string, words: readonly string[]) => `<p class="${cls}"><i>${label}</i><b>${words[0]}</b> ${words[1]}</p>`;
  return `<ol class="stops">${STOPS.map(
    (s) => `<li class="${s.kind}"><div class="view" aria-hidden="true"><div class="packet">${line('From', 'your IP', s.from)}${line('Asks', 'a balance', s.asks)}</div></div><h3>${s.name}</h3><p class="by">${s.by}</p>${words ? say('sees', 'Sees', s.sees) : ''}${words && s.blind ? say('blind', 'Can’t see', s.blind) : ''}${words && !s.blind ? '<p class="only">The only stop that knows both.</p>' : ''}</li>`,
  ).join('')}</ol>`;
};

/** Two ticketed reads of the routing report's own run, one on each chain, paid from one file of tickets. */
function twoChains(): string {
  const { at, rows } = JSON.parse(evidence('routing-report.json')) as { at: string; rows: { flow: string; answer: string }[] };
  const answer = (flow: string) => rows.find((r) => r.flow === flow && r.answer.startsWith('answered'))!.answer;
  answer('ticketed read'); // no such row, or a refused one: stop the build
  const block = Number(answer('ticketed read, opBNB testnet').match(/block (\d+)/)![1]).toLocaleString('en-US');
  const paid = (name: string, note: string) => stub({ serial: '', wallet: name, note });
  const when = new Date(at);
  return `<div class="pair">${paid('BSC testnet', 'balance, nonce, tokens')}${paid('opBNB testnet', `block ${block}`)}</div><p class="small">Two paid rides of one report run, ${when.getUTCDate()} Dec 2026, ${when.toISOString().slice(11, 16)} UTC, with tickets bought on BSC testnet.</p>`;
}

/** The node keeps a card about its customers. This is the card about the node. */
function nodeCard(): string {
  const id = JSON.parse(evidence('erc8004.json')) as { agentId: number; registry: string; owner: string; open: boolean };
  if (!id.open) throw new Error('the ERC-8004 record changed: the card on the front page says that books are on sale');
  const rows = [['registry', short(id.registry)], ['owner', short(id.owner)], ['books on sale', 'yes, on testnet']];
  return `<dl class="own"><dt class="who">ONE GATEWAY</dt><dd class="who">agent ${id.agentId}</dd>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
}

/**
 * The terminal: lines as they were recorded, in one sitting that begins with nothing and ends with a mined transfer. An ellipsis stands
 * where lines or the middle of a long number are left out. The last call is from another recording, with two wallets.
 */
function terminal(): string {
  interface Step { command: string; output: string }
  const trip = JSON.parse(evidence('journey.json')) as { pass: boolean; steps: Step[]; fareboxRunPrinted: string[] };
  const two = JSON.parse(evidence('apps.json')) as { steps: Step[] };
  const short = (s: string) => text(s.replaceAll(/0x([0-9a-f]{4})[0-9a-f]{32,60}([0-9a-f]{4})\b/gi, '0x$1…$2'));
  const lines = (all: string[], skip: RegExp) => {
    const said: string[] = [];
    for (const l of all) if (!skip.test(l)) said.push(l); else if (said.at(-1) !== '…') said.push('…');
    return said.map((l) => `<p class="l">${short(l)}</p>`).join('');
  };
  const show = ({ command, output }: Step) => `<p class="l cmd">${short(command)}</p><p class="l${output.startsWith('Error') ? ' no' : ''}">${short(output)}</p>`;
  const [buy, ...rest] = trip.steps;
  const send = rest.at(-1)!;
  const refused = two.steps.find((s) => s.command.startsWith('cast call') && s.command.includes('allowance'))!;
  if (!trip.pass || buy!.command !== 'farebox buy --test' || !send.command.startsWith('cast send') || !refused.output.includes('-32053')) throw new Error('the terminal on the front page: the recordings changed');
  const receipt = JSON.parse(send.output) as { status: string; transactionHash: string; blockNumber: string };
  if (receipt.status !== '0x1') throw new Error('journey.json: the transfer was not mined');
  const mined = { command: send.command, output: `{…"status":"${receipt.status}",…"transactionHash":"${receipt.transactionHash}",…"blockNumber":"${receipt.blockNumber}",…}` };
  return `<div class="term" id="term" tabindex="0" role="region" aria-label="Recorded terminal session"><p class="t">Fifty tickets, no wallet needed</p><p class="l cmd">${text(buy!.command)}</p>${lines(buy!.output.split('\n'), /secret tickets|new buyers/)}<p class="t">farebox run, one new wallet</p>${lines(trip.fareboxRunPrinted, /tunnel options|no clock needed/)}<p class="t">Your usual tools</p>${rest.slice(0, -1).map(show).join('')}${show(mined)}<p class="t">Another start, with two wallets</p>${show(refused)}</div>`;
}

const NAMES: Record<string, string> = {
  'key-direct busy': 'API key, direct',
  'key-mixnet busy': 'API key, through the mixnet',
  'tickets-one-tunnel busy': 'Tickets, one tunnel',
  'tickets-own-lanes busy': 'Tickets, a person’s wallets never share a tunnel, no clock',
  'tickets-own-clock busy': 'The same, and each wallet has a clock (farebox)',
  'no-credential busy': 'Farebox’s log without the ticket, as a keyless node has it (same by construction)',
  'tickets-own-lanes quiet': 'Quiet run: a person’s wallets never share a tunnel, no clock',
  'tickets-own-clock quiet': 'Quiet run: farebox',
};
function table(caption: string, head: string[], rows: (string | number)[][], stops: (string | undefined)[] = []): string {
  return `<table role="table"><caption>${text(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col">${text(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r, i) => `<tr role="row"${stops[i] ? ` data-stop="${stops[i]}"` : ''}>${r.map((c) => `<td role="cell">${text(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}
const numbers = () =>
  table(
    'Measured. Three traces (quiet: six runs), pairs of wallets of one customer. The stronger of two attackers is quoted.',
    ['How the customers asked', 'Pairs found', 'Guesses that were right', 'AUC (0.5 = guessing)'],
    results.map((r) => {
      const s = r[r.strongest];
      return [NAMES[`${r.mode} ${r.hour}`] ?? r.mode, `${s.right} of ${s.truePairs}`, pct(s.precision), s.auc.toFixed(2)];
    }),
    results.map((r) => (r.hour === 'busy' ? r.mode : undefined)),
  );
function longlog(): string {
  const { settings } = JSON.parse(evidence('linking/longlog.json')) as { settings: { days: number; client: string; rule: string; f1: number; auc: number }[] };
  return table('Simulated from recorded delays, not measured.', ['Days', 'Client', 'Rule', 'F1', 'AUC'], settings.map((s) => [s.days, s.client, s.rule, s.f1.toFixed(2), s.auc.toFixed(2)]));
}

/** Without JavaScript the recorded run is still there, as words and numbers. */
function recordedRun(): string {
  const stops = [['key-direct', 'API key, direct'], ['key-mixnet', 'API key, mixnet'], ['tickets-one-tunnel', 'Tickets, one tunnel'], ['tickets-own-clock', 'Tickets, own clock']] as const;
  const rows = stops.map(([mode, name]) => {
    const c = score(mode);
    return `<tr><th scope="row">${name}</th><td>${c.named}</td><td>${c.right} of ${c.truePairs}</td></tr>`;
  });
  return `<p><strong>The recorded run, 22 Dec 2026.</strong> 24 customers played by our script, 48 wallets, four runs, all but the first through the real mixnet, with tickets bought on a local fork. An attacker frozen beforehand named pairs of wallets that share a customer. Guessing gets 3.7% right.</p><table><thead><tr><th scope="col">How they asked</th><th scope="col">Pairs named</th><th scope="col">Real pairs found</th></tr></thead><tbody>${rows.join('')}</tbody></table><p>With tickets and own clocks, 5 exits carried all 48 wallets, and the client never switched off. With only 14 wallets riding, in six runs, the attacker found ${score('tickets-own-clock', 'quiet').right} of ${score('tickets-own-clock', 'quiet').truePairs}. Clocks averaged {{clock.run}} seconds, not the shipped 30 minutes.</p>`;
}

export const slots: Record<string, (page: string) => string> = {
  bar,
  card,
  ticket: () => slip({ serial: riders.riders[0]!.ticketed[0]!.serial, punched: true }),
  heap: () => heap(riders.others),
  landing: () => landing(),
  count: () => `${riders.others.length} of ${riders.paidRows} paid rows. No row names a customer. Tickets: local fork.`,
  holes,
  stops: () => stops(),
  cars: () => stops(false),
  ...deck,
  'two-chains': twoChains,
  'node-card': nodeCard,
  'last-ticket': () => slip({ serial: riders.riders[0]!.ticketed[3]!.serial, punched: true }),
  terminal,
  numbers,
  always: () => score('tickets-own-clock').label!,
  longlog,
  'recorded-run': recordedRun,
  measured,
  'in-short': inShort,
  report: reportPage,
};
