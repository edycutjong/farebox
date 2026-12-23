/** The drawings of the slides at /pitch, made from the evidence when the page is built. */
import { readFileSync } from 'node:fs';
import { envelopeFront, envelopeOpen, opened, press, slip, stub } from './src/paper.ts';
import { readRiders } from './src/riders.ts';
import { score } from './facts.ts';

const evidence = (name: string) => readFileSync(new URL(`../evidence/${name}`, import.meta.url), 'utf8');
const json = <T>(name: string) => JSON.parse(evidence(name)) as T;
const { riders } = readRiders(evidence('linking/final-1/node-log-key-mixnet.jsonl'), evidence('linking/final-1/node-log-tickets-own-clock.jsonl'), evidence('linking/final-1/truth.csv'));
const first = riders[0]!.ticketed[0]!;
const pct = (n: number) => `${(n * 100).toFixed(1).replace('.0', '')}%`;

/** Sealed, punched, opened, paid: one ticket at four places. */
const props = () => {
  const ticket = (punched: boolean) => slip({ serial: first.serial, punched });
  const sleeve = envelopeOpen();
  const [under, over] = press();
  const parts = [
    ['seal', `<div class="env">${sleeve[0]}</div>${ticket(false)}<div class="env fore">${sleeve[1]}</div>`, 'You seal a secret number.'],
    ['hit', `${under}<div class="env">${envelopeFront()}</div>${over}`, 'The operator punches the envelope.'],
    ['out', opened(first, true), 'You open it. The hole is in your ticket.'],
    ['pay', `<div class="slot">${ticket(true)}</div><i class="top"></i><i class="front"></i><div class="pane">${stub({ serial: first.serial, wallet: 'PAID', note: '' })}</div>`, 'The gateway checks the hole, not the rider.'],
  ];
  return `<ol class="props">${parts.map(([name, art, words]) => `<li><div class="prop ${name}" aria-hidden="true">${art}</div><p>${words}</p></li>`).join('')}</ol>`;
};

/** The four ways of asking, with what the frozen attacker made of trace 1. The slide runs the same attacker again. */
function levers(): string {
  const { modes } = json<{ modes: { mode: string; hour: string; traces: { trace: string; named: number; right: number }[] }[] }>('linking/per-trace.json');
  const names = [['key-direct', 'API key, direct'], ['key-mixnet', 'API key, mixnet'], ['tickets-one-tunnel', 'Tickets, one tunnel'], ['tickets-own-clock', 'Tickets, own clock']];
  const of = (mode: string) => modes.find((m) => m.mode === mode && m.hour === 'busy')!.traces.find((x) => x.trace === 'final-1')!;
  const pairs = score('key-direct').truePairs / 3;
  if (['key-direct', 'key-mixnet'].some((m) => of(m).right !== pairs || of(m).named !== pairs)) throw new Error('per-trace.json: the key no longer gives away every pair');
  const last = of('tickets-own-clock');
  const says = ['With a key it finds every pair.', 'A key links them, mixnet or not.', `Tickets on one tunnel: ${of('tickets-one-tunnel').right} of ${pairs}.`, `Wallets apart, own clocks: ${last.right} of ${pairs}.`];
  return `<ol class="levers" id="levers">${names
    .map(([mode, name], i) => {
      const t = of(mode!);
      return `<li data-named="${t.named}" data-right="${t.right}" data-says="${says[i]}"><b>${name}</b><span>${t.named} lines, ${t.right} right</span></li>`;
    })
    .join('')}</ol>`;
}

/** One pencil stroke for each pair of wallets that belong together. The attacker found the red ones. */
function strokes(): string {
  const row = (title: string, sub: string, c: { right: number; truePairs: number; precision: number; baseRate: number }) => {
    const half = c.truePairs / 2;
    const mark = (i: number) => {
      // Red first, down each column, so that a row can be read as a length and counted as marks.
      const [x, y] = [Math.floor(i / 2) * 16 + 9, (i % 2) * 62 + 6];
      const lean = ((i * 7) % 5) - 2;
      return `M${x + lean},${y}q${lean},${26} ${-lean},50`;
    };
    const all = Array.from({ length: c.truePairs }, (_, i) => mark(i));
    return `<li><div><b>${title}</b><span>${sub}</span></div><svg viewBox="0 0 1012 124" role="img" aria-label="${c.right} of ${c.truePairs} strokes are red"><path class="missed" d="${all.slice(c.right).join('')}"/><path class="found" d="${all.slice(0, c.right).join('')}"/>${half < 63 ? `<path class="end" d="M${half * 16 + 8},0V124"/>` : ''}</svg><div class="n"><b>${c.right} of ${c.truePairs}</b><span>${pct(c.precision)} of guesses right,<br>chance ${pct(c.baseRate)}</span></div></li>`;
  };
  return `<ol class="strokes">${row('API key', 'through the mixnet', score('key-mixnet'))}${row('Farebox', '48 wallets on 5 exits', score('tickets-own-clock'))}${row('Farebox', '14 wallets on 5 exits', score('tickets-own-clock', 'quiet'))}</ol>`;
}

/** Every request of the report script, as a departures board. The same question to both public nodes stands on one line; the sum is checked. */
const NAME: Record<string, string> = {
  'free timetable': 'latest block, free',
  'ERC-8004 record of the gateway': 'gateway’s ERC-8004 record',
  'price, epoch, key, crowd': 'current epoch',
  'purchase broadcast': 'purchase of a book',
  'request to issue a book': 'request to issue the book',
  'signatures by receipt': 'its signatures, by receipt',
  'ticketed read': 'ticketed read, BSC testnet',
  'echo check and health probe of a lane': 'exit check',
};
const why = (answer: string): string => {
  if (answer.startsWith('answered')) return 'answered';
  const reasons: [RegExp, string][] = [[/insufficient funds/, 'no funds'], [/gives no gas/, 'no gas yet']];
  const found = reasons.find(([r]) => r.test(answer));
  if (!found) throw new Error(`routing-report.json: a refusal the board has no words for: ${answer}`);
  return found[1];
};
const report = json<{ rows: { flow: string; exit: string; answer: string }[]; tunnels: { exit: string }[] }>('routing-report.json');
function board(): string {
  const exits = new Set(report.tunnels.map((t) => t.exit));
  if (report.rows.some((r) => !exits.has(r.exit))) throw new Error('routing-report.json: a row did not leave through one of the tunnels');
  const lines: { name: string; exit: string; said: string; times: number }[] = [];
  for (const r of report.rows) {
    const flow = r.flow.split(/ \(|:|, read only/)[0]!;
    const [name, said] = [NAME[flow] ?? flow, why(r.answer)];
    const same = lines.find((l) => l.name === name && l.exit === r.exit && l.said === said);
    if (same) same.times++;
    else lines.push({ name, exit: r.exit, said, times: 1 });
  }
  if (lines.reduce((n, l) => n + l.times, 0) !== report.rows.length) throw new Error('the board lost a request');
  const line = (l: (typeof lines)[number]) => `<tr${l.said === 'answered' ? '' : ' class="no"'}><td>${l.name}${l.times > 1 ? `<em>×${l.times}</em>` : ''}</td><td>${l.exit}</td><td>${l.said}</td></tr>`;
  const half = Math.ceil(lines.length / 2);
  const panel = (part: typeof lines) => `<table><thead><tr><th scope="col">Request</th><th scope="col">Left through exit</th><th scope="col">Answer</th></tr></thead><tbody>${part.map(line).join('')}</tbody></table>`;
  const answered = lines.reduce((n, l) => n + (l.said === 'answered' ? l.times : 0), 0);
  const sum = `<p class="sum"><b class="out">${report.rows.length} through an exit</b><b>${answered} answered</b>${answered === report.rows.length ? '' : `<b class="no">${report.rows.length - answered} refused</b>`}<span>${answered === report.rows.length ? '' : 'Refusals use the exit, too.<br>'}×2: asked at both public nodes.</span></p>`;
  return `<div class="flaps">${sum}${panel(lines.slice(0, half))}${panel(lines.slice(half))}</div>`;
}

/** Seventy timings: five kinds of request, seven times each, direct and through the mixnet. */
function latency(): string {
  interface Timed { flow: string; ms: number[] }
  const { timed, baseline } = json<{ timed: Timed[]; baseline: { timed: Timed[] } }>('routing-report.json');
  const slowest = Math.max(...[...timed, ...baseline.timed].flatMap((t) => t.ms));
  const [left, right, top, step, max] = [336, 1016, 70, 88, Math.max(1300, Math.ceil(slowest / 100) * 100)];
  const x = (ms: number) => left + (ms / max) * (right - left);
  const median = (l: number[]) => [...l].sort((a, b) => a - b)[(l.length - 1) / 2]!;
  if (timed.some((t, i) => t.ms.length !== 7 || baseline.timed[i]!.flow !== t.flow || baseline.timed[i]!.ms.length !== 7)) throw new Error('routing-report.json: the timings changed shape');
  const rows = timed.map((t, i) => {
    const y = top + i * step + 34;
    const dots = (ms: number[], cls: string) => ms.map((v) => `<circle class="${cls}" cx="${x(v).toFixed(1)}" cy="${y}" r="9"><title>${v} ms</title></circle>`).join('');
    const mid = (ms: number[], cls: string) => `<path class="${cls}" d="M${x(median(ms)).toFixed(1)},${y - 21}V${y + 21}"/><text x="${x(median(ms)).toFixed(1)}" y="${y - 28}" text-anchor="middle" class="v">${median(ms).toLocaleString('en-US')}</text>`;
    const d = baseline.timed[i]!.ms;
    return `<path class="grid" d="M${left},${y}H${right}"/><text x="${left - 22}" y="${y + 8}" text-anchor="end">${t.flow.replace(' balanceOf', '').replace('ERC-8004 record read', 'ERC-8004 record')}</text>${dots(d, 'direct')}${dots(t.ms, 'nym')}${mid(d, 'mid')}${mid(t.ms, 'mid')}`;
  });
  const between = (list: Timed[]) => [Math.min, Math.max].map((f) => f(...list.map((t) => median(t.ms))).toLocaleString('en-US')).join(' to ');
  const foot = top + 5 * step;
  const ticks = [0, 500, 1000, 1500, 2000, 2500, 3000].filter((v) => v < max - 100).map((v) => `<text x="${x(v)}" y="${foot + 34}" text-anchor="middle">${v ? v.toLocaleString('en-US') : '0'}${v ? '' : ' ms'}</text>`);
  return `<svg class="latency" viewBox="0 0 1040 ${foot + 44}" role="img" aria-label="Time for one request, five kinds, seven runs each. Direct: medians from ${between(baseline.timed)} milliseconds. Through the mixnet: from ${between(timed)}."><g class="key"><circle class="direct" cx="${left + 12}" cy="20" r="9"/><text x="${left + 32}" y="28">direct</text><circle class="nym" cx="${left + 172}" cy="20" r="9"/><text x="${left + 192}" y="28">through Nym</text><path class="mid" d="M${left + 402},4V36"/><text x="${left + 418}" y="28">median</text></g>${rows.join('')}<path class="axis" d="M${left},${foot}H${right}"/>${ticks.join('')}</svg>`;
}

export const deck: Record<string, () => string> = {
  opened: () => opened({ serial: first.serial }),
  props,
  levers,
  strokes,
  board,
  latency,
  qr: () => readFileSync(new URL('./qr.svg', import.meta.url), 'utf8'),
};
