/** What the build writes into the pages: the parts drawn from recorded runs, so that they are there before (and without) any script. */
import { readFileSync } from 'node:fs';
import { DIE, NS, heap, short, slip, stub, ties } from './src/paper.ts';
import { readRiders, type Riders } from './src/riders.ts';
import { deck } from './deck.ts';
import { results, score } from './facts.ts';

const evidence = (name: string) => readFileSync(new URL(`../evidence/${name}`, import.meta.url), 'utf8');
const text = (s: string | number) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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

/** Two books of fifty punches: all good, and one with a round hole in it. */
function holes(): string {
  const sheet = (x: number, forged: number) => {
    const at = (i: number) => `translate(${x + 22 + (i % 10) * 26},${24 + Math.floor(i / 10) * 28})`;
    const cut = Array.from({ length: 50 }, (_, i) => (i === forged ? `<circle r="6.5" transform="${at(i)}"/>` : `<use href="#die" transform="${at(i)} scale(.62) rotate(45)"/>`)).join('');
    const mark = forged < 0 ? '' : `<circle r="14" transform="${at(forged)}" class="ring"/>`;
    return `<mask id="book${x}"><rect x="${x}" width="278" height="160" fill="#fff"/><g fill="#000">${cut}</g></mask><rect x="${x}" width="278" height="160" class="stock" mask="url(#book${x})"/>${mark}`;
  };
  return `<figure class="books"><svg xmlns="${NS}" viewBox="0 0 596 164" role="img" aria-label="Two sheets of fifty punches. In the second one punch is a plain round hole."><defs><path id="die" d="${DIE}"/></defs>${sheet(0, -1)}${sheet(318, 27)}</svg>
  <figcaption><span><b>Fifty good punches:</b> the pairing says 1, the operator is paid.</span><span><b>One forged:</b> it says 0. Nobody is paid.</span></figcaption></figure>`;
}

/** One request and its six stops: what each can read, in words and as the packet looks from there. */
const STOPS = [
  { kind: 'home', name: 'Farebox', by: 'the program you run', sees: ['Everything', 'at 127.0.0.1:8545'], blind: null, from: true, asks: true },
  { kind: 'nym', name: 'Entry gateway', by: 'run by a Nym operator', sees: ['Your IP address', 'and that you use Nym'], blind: ['Your question', 'or where it goes'], from: true, asks: false },
  { kind: 'nym', name: 'Three mix layers', by: 'run by Nym operators', sees: ['A sealed packet', 'and the stops beside it'], blind: ['Your IP or question', 'or where it goes'], from: false, asks: false },
  { kind: 'nym', name: 'Exit gateway', by: 'run by a Nym operator', sees: ['Where it goes', 'to our gateway'], blind: ['Your IP or question', 'it stays under TLS'], from: false, asks: false },
  { kind: 'ours', name: 'Farebox gateway', by: 'run by us, the only one', sees: ['Your question', 'the wallet, time, ticket'], blind: ['Your IP address', 'or who bought the ticket'], from: false, asks: true },
  { kind: 'ours', name: 'BNB node', by: 'run by BNB Chain', sees: ['Your question', 'and the wallet in it'], blind: ['Your IP address', 'or the ticket'], from: false, asks: true },
] as const;
const stops = (words = true) => {
  const line = (label: string, value: string, seen: boolean) => `<span>${label}</span><b${seen ? '' : ' class="covered"'}>${value}</b>`;
  const say = (cls: string, label: string, words: readonly string[]) => `<p class="${cls}"><i>${label}</i><b>${words[0]}</b> ${words[1]}</p>`;
  return `<ol class="stops">${STOPS.map(
    (s) => `<li class="${s.kind}"><div class="view" aria-hidden="true"><div class="packet">${line('From', 'your IP', s.from)}${line('Asks', 'a balance', s.asks)}</div></div><h3>${s.name}</h3><p class="by">${s.by}</p>${words ? say('sees', 'Sees', s.sees) : ''}${words && s.blind ? say('blind', 'Can’t see', s.blind) : ''}</li>`,
  ).join('')}</ol>`;
};

/** Two reads of one session, paid with tickets, one on each chain. */
function twoChains(): string {
  const { steps } = JSON.parse(evidence('mcp-session.json')) as { steps: { tool: string; arguments: { network: string }; answer: string }[] };
  const block = (network: string) => Number((JSON.parse(steps.find((s) => s.tool === 'get_latest_block' && s.arguments.network === network)!.answer) as { number: string }).number).toLocaleString('en-US');
  const paid = (name: string, network: string) => stub({ serial: '', wallet: name, note: `block ${block(network)}` });
  return `<div class="pair">${paid('BSC testnet', 'bsc-testnet')}${paid('opBNB testnet', 'opbnb-testnet')}</div><p class="small">Read through farebox by BNB Chain’s own MCP server, 22 Dec 2026, 23:25 UTC.</p>`;
}

/** The node keeps a card about its customers. This is the card about the node. */
function nodeCard(): string {
  const id = JSON.parse(evidence('erc8004.json')) as { agentId: number; registry: string; owner: string; note: string };
  if (!id.note.includes('open: false')) throw new Error('the ERC-8004 record changed: the card on the front page says that no books are on sale');
  const rows = [['registry', short(id.registry)], ['owner', short(id.owner)], ['books on sale', 'no, not yet']];
  return `<dl class="own"><dt class="who">ONE GATEWAY</dt><dd class="who">agent ${id.agentId}</dd>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
}

/** The terminal: lines as they were recorded, some left out, none changed but for the cut at the end. */
function terminal(): string {
  const run = JSON.parse(evidence('apps.json')) as { steps: { command: string; output: string }[]; fareboxPrinted: string[] };
  const said = run.fareboxPrinted.filter((l) => !/tunnel options|no clock needed/.test(l));
  const asked = ['cast block-number', 'cast balance WALLET_1', 'cast call 0x337610d27c682E347C9cD60BD4b3b107C9d34dDd allowance'].map((c) => run.steps.find((s) => s.command.startsWith(c))!);
  const command = (c: string) => c.replace(' --rpc-timeout 120', '').replace(/0x337610d27c682E347C9cD60BD4b3b107C9d34dDd/, '0x3376…4dDd').replace(' --rpc-url', '\u00a0--rpc-url');
  const output = (o: string) => (o.length > 60 ? `${o.slice(o.indexOf('error code'), o.indexOf(' To send it anyway'))} …` : o);
  return `<div class="term" id="term" tabindex="0" role="region" aria-label="Recorded terminal session"><p class="t">farebox run</p>${said.map((l) => `<p class="l">${text(l)}</p>`).join('')}<p class="t">Your usual tools</p>${asked.map((s) => `<p class="l cmd">${text(command(s.command))}</p><p class="l${s.output.length > 60 ? ' no' : ''}">${text(output(s.output))}</p>`).join('')}</div>`;
}

const NAMES: Record<string, string> = {
  'key-direct busy': 'API key, direct',
  'key-mixnet busy': 'API key, through the mixnet',
  'tickets-one-tunnel busy': 'Tickets, one tunnel',
  'tickets-own-lanes busy': 'Tickets, a person’s wallets never share a tunnel, no clock',
  'tickets-own-clock busy': 'The same, and each wallet has a clock (farebox)',
  'no-credential busy': 'Farebox’s log without the ticket (a keyless node)',
  'tickets-own-lanes quiet': 'Quiet hour: a person’s wallets never share a tunnel, no clock',
  'tickets-own-clock quiet': 'Quiet hour: farebox',
};
function table(caption: string, head: string[], rows: (string | number)[][], stops: (string | undefined)[] = []): string {
  return `<table role="table"><caption>${text(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col">${text(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r, i) => `<tr role="row"${stops[i] ? ` data-stop="${stops[i]}"` : ''}>${r.map((c, j) => `<td role="cell" data-head="${text(head[j]!)}">${text(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}
const numbers = () =>
  table(
    'Measured. Three traces (quiet hour: six runs), pairs of wallets of one customer. The stronger of two attackers is quoted.',
    ['How the customers asked', 'Pairs found', 'Names that were right', 'AUC (0.5 = guessing)'],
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
  return `<p><strong>The recorded run, 22 Dec 2026.</strong> 24 test customers of ours, 48 wallets, through the real mixnet. An attacker frozen beforehand named pairs of wallets that share a customer. Guessing gets 3.7% right.</p><table><thead><tr><th scope="col">How they asked</th><th scope="col">Pairs named</th><th scope="col">Real pairs found</th></tr></thead><tbody>${rows.join('')}</tbody></table><p>With tickets and own clocks, 5 exits carried all 48 wallets, and the client never switched off.</p>`;
}

export const slots: Record<string, (page: string) => string> = {
  bar,
  card,
  ticket: () => slip({ serial: riders.riders[0]!.ticketed[0]!.serial, punched: true }),
  heap: () => heap(riders.others),
  count: () => `${riders.others.length} of the ${riders.paidRows} paid rows of this run. No row names a customer.`,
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
};
