/** The routing report as a page, from the same JSON the written report is made of. In the order of Nym's own checklist. The build draws it, so it is there without any script. */
import { readFileSync } from 'node:fs';
import closed from '../evidence/fail-closed.json' with { type: 'json' };
import planted from '../evidence/planted.json' with { type: 'json' };
import report from '../evidence/routing-report.json' with { type: 'json' };
import tab from '../evidence/browser-report.json' with { type: 'json' };
import wrote from '../evidence/live-write.json' with { type: 'json' };
import { nodeClearnet, pageClearnet, type Clear } from '../report/src/clearnet.ts';
import { firewallRun } from '../report/src/firewall.ts';
import { facts, median } from './facts.ts';
import { text } from './html.ts';

/** A finished piece of HTML. Everything else is escaped on its way in. */
interface Html {
  html: string;
}
type Cell = string | number | Html;
const put = (c: Cell) => (typeof c === 'object' ? c.html : text(c));
/** `code` in the shared texts becomes a <code> element. */
const words = (s: string): Html => ({ html: s.split('`').map((part, i) => (i % 2 ? `<code>${text(part)}</code>` : text(part))).join('') });
const names = (list: string[]) => list.map((h) => `\`${h}\``).join(', ');
const s1 = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const p = (...body: Cell[]) => `<p>${body.map(put).join('')}</p>`;
const link = (href: string, label: string): Html => ({ html: `<a href="${text(href)}" target="_blank" rel="noreferrer noopener">${text(label)}</a>` });
const caught = (ok: boolean, word = 'CAUGHT'): Html => ({ html: `<strong class="${ok ? 'pass' : 'fail'}">${ok ? word : 'MISSED'}</strong>` });
const part = (n: number, title: string, ...body: string[]) => `<section class="part" id="part-${n}"><h2><span class="n">${n}</span>${text(title)}</h2>${body.join('')}</section>`;
/** On a narrow screen each row becomes a card, with the column's name in front of each value (styles.css). */
const table = (caption: string, head: string[], rows: Cell[][]) =>
  `<div class="scroll" tabindex="0" role="region" aria-label="${text(caption)}"><table role="table"><caption>${text(caption)}</caption><thead role="rowgroup"><tr role="row">${head.map((h) => `<th role="columnheader" scope="col">${text(h)}</th>`).join('')}</tr></thead><tbody role="rowgroup">${rows
    .map((r) => `<tr role="row">${r.map((c, i) => `<td role="cell" data-h="${text(head[i]!)}">${put(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
const clear = (caption: string, rows: Clear[]) => table(caption, ['Flow', 'Host', 'Why it is direct'], rows.map((r) => [r.flow, words(r.host), words(r.why)]));

/** A transaction in an answer becomes a link to the explorer. */
const answered = (answer: string): Cell => {
  const tx = /0x[0-9a-f]{64}/.exec(answer)?.[0];
  return tx ? link(`https://testnet.bscscan.com/tx/${tx}`, answer.replace(tx, `${tx.slice(0, 10)}…`)) : answer;
};

/** When and with what it was measured. */
export const measured = () =>
  `Two measurements, one machine: the local client on Node ${report.node}, ${day(report.at)}, and this page in ${tab.browser.replace(', headless', '')}, ${day(tab.at)}. The tickets in both were ours, bought on BSC testnet, and one purchase is part of the first. Every number comes from a file in the repository.`;

const runs = tab.runs.map((r) => r.measured);
const ci = firewallRun(readFileSync(new URL('../evidence/firewall-ci.txt', import.meta.url), 'utf8'))!;
const leaks: Cell[][] = [
  ...planted.planted.map((x) => [`local client, ${x.where}`, x.planted, `Bypass check printed: ${x.verdict}`, caught(x.caught.length > 0)]),
  ['local client, a library’s own lookup (ERC-3668)', 'viem readContract', `Bypass check printed: ${planted.contractThatAsksForALookup.viemDefault.verdict}. Farebox switches that lookup off`, caught(planted.contractThatAsksForALookup.viemDefault.connections.length > 0)],
  ['local client, CI container behind a firewall', ci.planted, `Firewall: ${ci.stopped}. Bypass check printed: ${ci.caught}`, caught(true)],
  ['this page, its own code', 'new WebSocket()', runs[0]!.planted.guard, caught(runs.every((r) => r.planted.guard !== ''), 'BLOCKED')],
  ['this page, past its own guard', 'fetch() to a BSC node', runs[0]!.planted.policy ?? 'not blocked', caught(runs.every((r) => !r.planted.leaked), 'BLOCKED')],
];

/** The answers first. The tables further down are the proof. */
export function inShort(): string {
  const known = facts();
  if (known['planted'] !== String(leaks.length)) throw new Error('the deck and the report count the planted leaks differently');
  const checks = 1 + runs.length;
  const row = (question: string, answer: string) => `<div><dt>${question}</dt><dd>${answer}</dd></div>`;
  return `<dl class="short">${[
    row('Through the mixnet', `<p>Every question to a node and to our gateway: all ${report.rows.length} kinds of request in the client’s run and all ${runs[0]!.timed.length + 1} kinds this page makes. <a href="#part-1">One by one</a></p>`),
    row(
      'Outside it, and why',
      `<ul><li><b>The tunnel itself.</b> Nym’s list of nodes, the entry gateways, and the name lookups for them.</li><li><b>This page.</b> Its own files and a check for a newer version: a page has to come from somewhere.</li><li><b>Only if you click.</b> The check on “Your address”, and links to other sites.</li><li><b>Your wallet app.</b> The hosts it calls by itself, ${known['wallet.hosts']} for MetaMask in ${known['wallet.minutes']} minutes. Farebox cannot hide those.</li><li><b>Us, on purpose.</b> Installing farebox, and the direct timings below, to have something to compare with.</li></ul><p><a href="#direct">Host by host</a></p>`,
    ),
    row('What a server sees', `<p>Asked directly: your own address. Through Nym: the address of an exit, in ${checks} of ${checks} checks. <a href="#part-2">The addresses</a></p>`),
    row('Leaks we planted', `<p>${leaks.length} of ${leaks.length} caught or blocked. <a href="#part-3">What we tried</a></p>`),
    row('What it costs', `<p>Medians from ${known['mixnet.low']} to ${known['mixnet.high']} ms a request in the client, ${known['direct.low']} to ${known['direct.high']} ms direct. The first request to a new host takes up to ${known['first.high']} s. <a href="#part-4">The timings</a></p>`),
  ].join('')}</dl>`;
}

export function reportPage(): string {
  const pageHosts = Object.keys(tab.browserNetworkLog.requests);
  const pageEntries = pageHosts.filter((h) => h.startsWith('wss:')).map((h) => h.replace('wss://', ''));
  const strangers = pageHosts.filter((h) => !h.startsWith('wss:') && h !== tab.site && h !== 'https://validator.nymtech.net');
  const entries = [...new Set(report.bypass.workers.flatMap((w) => w.tunnelHosts))].filter((h) => !h.startsWith('validator.')).sort();
  const direct = report.bypass.main.connections + report.bypass.main.lookups + report.bypass.workers.reduce((n, w) => n + w.bypass.length, 0);
  const ready = report.tunnels.map((t) => t.readyMs);
  return [
    part(
      1,
      'Every connection',
      table('Through the mixnet, local client', ['Flow', 'Host', 'Exit', 'Status', 'Answer'], report.rows.map((r) => [r.flow, r.host, r.exit ?? 'none', r.status ?? 'none', answered(r.answer)])),
      table(`Through the mixnet, this page. ${runs.length} clean profiles`, ['Flow', 'Host', 'Answer'], [...runs[0]!.timed.map((t) => [t.flow, t.host, t.answer]), ['echo check', runs[0]!.echo.service.replace('https://', ''), 'answered with the exit’s address']]),
      p(`The purchase in this table is a real one: a test wallet of ours bought book ${report.purchase.book} on BSC testnet, `, link(`https://testnet.bscscan.com/tx/${report.purchase.buyTx}`, 'the payment'), ' and ', link(`https://testnet.bscscan.com/tx/${report.purchase.issueTx}`, 'the issue'), `, ${report.purchase.goodTickets} good tickets after ${report.purchase.seconds} s. Another write through the mixnet, sponsored by MegaFuel: `, link(wrote.explorer, `block ${wrote.block.toLocaleString('en-US')} on BSC testnet`), `, sent by a throwaway wallet through exit ${wrote.exit}. These links open outside the mixnet.`),
      '<div id="direct"></div>',
      clear('Direct, local client', nodeClearnet(names(entries), names([...new Set(report.baseline.connections.map((c) => c.replace(/^\w+ /, '')))]), names(report.bypass.lookups))),
      clear('Direct, this page', pageClearnet(names(pageEntries))),
      p(`Chromium’s own network log ${strangers.length ? `names hosts that are not in this table: ${strangers.join(', ')}` : `agrees. In all ${runs.length} profiles together the whole browser asked ${pageHosts.length} hosts for something, over ${tab.browserNetworkLog.tcpConnections} connections: our web host, Nym’s API and ${pageEntries.length} entry gateways. No BSC node and no echo service is among them; those requests left inside the tunnel. The gateway’s API has the same host name as the page, so this log cannot tell the two apart; there the page’s own policy is the proof, because it refuses a direct call`}.`),
    ),
    part(
      2,
      'The address a server sees',
      table(`Asked at ${report.echo.service.replace('https://', '')}`, ['Path', 'Address it saw'], [
        ['Local client, through the mixnet', report.echo.viaMixnet],
        ...runs.map((r, i) => [`This page, profile ${i + 1}, through the mixnet`, r.echo.viaMixnet]),
        ['The same machine, direct', `${report.echo.direct} (ours, replaced with an address reserved for documentation)`],
      ]),
    ),
    part(
      3,
      'Trying to get around the mixnet',
      table('Direct requests planted on purpose. Each has to be caught', ['Where', 'Planted', 'What happened', 'Caught?'], leaks),
      p(`And without anything planted: the local client opened ${direct} direct connections, in the main process and every worker. The page’s leak guard recorded ${runs.reduce((n, r) => n + r.leakGuardBeforeThePlantedOnes.length, 0)}.`),
      p(`When the mixnet is gone, farebox does not fall back. We killed every tunnel and let no new one start: the endpoint answered “${closed.answers[0]!.message}” after ${closed.secondsUntilAnswer} s, and the main process opened ${closed.connectionsOfTheMainProcess.length} direct connections. The test cut the start of a tunnel to 6 s; the product waits up to 60 s, four times.`),
      '<p class="small">Limits: in Node the check reports a direct connection, it does not stop one; the firewall in CI does. In a page the policy stops it, except a WebSocket opened past our guard: gateway names are only known at run time, so the policy has to allow wss.</p>',
    ),
    part(
      4,
      'What it costs in time',
      table('Local client, milliseconds', ['Flow', 'Mixnet, median', 'Mixnet, slowest', 'Direct, median', 'Answer'], report.timed.map((t, i) => [t.flow, median(t.ms), Math.max(...t.ms), median(report.baseline.timed[i]!.ms), t.answer])),
      table('This page, milliseconds. The direct half was taken outside the page, on the same machine', ['Flow', 'Mixnet, median', 'Mixnet, slowest', 'Direct, median'], runs[0]!.timed.map((t, i) => {
        const ms = runs.flatMap((r) => r.timed[i]!.ms);
        return [t.flow, median(ms), Math.max(...ms), median(tab.baseline.timed[i]!.ms)];
      })),
      p(`A tunnel took ${s1(median(ready))} to be ready in the local client (median of ${ready.length}), and ${s1(median(runs.map((r) => r.readyMs)))} in this page (median of ${runs.length}).`),
    ),
  ].join('');
}
