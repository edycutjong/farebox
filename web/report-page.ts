/** The routing report as a page, from the same JSON the written report is made of. In the order of Nym's own checklist. The build draws it, so it is there without any script. */
import { readFileSync } from 'node:fs';
import closed from '../evidence/fail-closed.json' with { type: 'json' };
import planted from '../evidence/planted.json' with { type: 'json' };
import report from '../evidence/routing-report.json' with { type: 'json' };
import tab from '../evidence/browser-report.json' with { type: 'json' };
import wrote from '../evidence/live-write.json' with { type: 'json' };
import { nodeClearnet, pageClearnet, type Clear } from '../report/src/clearnet.ts';
import { firewallRun } from '../report/src/firewall.ts';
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
const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]!;
const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const p = (...body: Cell[]) => `<p>${body.map(put).join('')}</p>`;
const link = (href: string, label: string): Html => ({ html: `<a href="${text(href)}" target="_blank" rel="noreferrer noopener">${text(label)}</a>` });
const verdict = (ok: boolean): Html => ({ html: `<strong class="${ok ? 'pass' : 'fail'}">${ok ? 'PASS' : 'FAIL'}</strong>` });
const part = (n: number, title: string, ...body: string[]) => `<section class="part"><h2><span class="n">${n}</span>${text(title)}</h2>${body.join('')}</section>`;
/** A table that scrolls sideways on its own when the screen is narrow, with the keyboard too. */
const table = (caption: string, head: string[], rows: Cell[][]) =>
  `<div class="scroll" tabindex="0" role="region" aria-label="${text(caption)}"><table><caption>${text(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col">${text(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${put(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
const clear = (caption: string, rows: Clear[]) => table(caption, ['Flow', 'Host', 'Why it is direct'], rows.map((r) => [r.flow, words(r.host), words(r.why)]));

/** When and with what it was measured. */
export const measured = () =>
  `Two measurements, one machine: the local client on Node ${report.node}, ${day(report.at)}, and this page in ${tab.browser.replace(', headless', '')}, ${day(tab.at)}. Every number comes from a file in the repository.`;

export function reportPage(): string {
  const runs = tab.runs.map((r) => r.measured);
  const pageHosts = Object.keys(tab.browserNetworkLog.requests);
  const pageEntries = pageHosts.filter((h) => h.startsWith('wss:')).map((h) => h.replace('wss://', ''));
  const strangers = pageHosts.filter((h) => !h.startsWith('wss:') && h !== tab.site && h !== 'https://validator.nymtech.net');
  const entries = [...new Set(report.bypass.workers.flatMap((w) => w.tunnelHosts))].filter((h) => !h.startsWith('validator.')).sort();
  const direct = report.bypass.main.connections + report.bypass.workers.reduce((n, w) => n + w.bypass.length, 0);
  const ready = report.tunnels.map((t) => t.readyMs);
  const ci = firewallRun(readFileSync(new URL('../evidence/firewall-ci.txt', import.meta.url), 'utf8'));
  return [
    part(
      1,
      'Every connection',
      table('Through the mixnet, local client', ['Flow', 'Host', 'Exit', 'Status', 'Answer'], report.rows.map((r) => [r.flow, r.host, r.exit ?? 'none', r.status ?? 'none', r.answer])),
      table(`Through the mixnet, this page. ${runs.length} clean profiles`, ['Flow', 'Host', 'Answer'], [...runs[0]!.timed.map((t) => [t.flow, t.host, t.answer]), ['echo check', runs[0]!.echo.service.replace('https://', ''), 'answered with the exit’s address']]),
      p('The two broadcasts above are refused on purpose: their wallets hold no gas. One that went through, sponsored by MegaFuel and not a ticket purchase: ', link(wrote.explorer, `block ${wrote.block.toLocaleString('en-US')} on BSC testnet`), `, sent by a throwaway wallet through exit ${wrote.exit}. The link opens outside the mixnet.`),
      clear('Direct, local client', nodeClearnet(names(entries), names([...new Set(report.baseline.connections.map((c) => c.replace(/^\w+ /, '')))]))),
      clear('Direct, this page', pageClearnet(names(pageEntries))),
      p(`Chromium’s own network log ${strangers.length ? `names hosts that are not in this table: ${strangers.join(', ')}` : `agrees. In all ${runs.length} profiles together the whole browser asked ${pageHosts.length} hosts for something, over ${tab.browserNetworkLog.tcpConnections} connections: our web host, Nym’s API and ${pageEntries.length} entry gateways. No BSC node and no echo service is among them; those requests left inside the tunnel`}.`),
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
      table('Direct requests planted on purpose. Each has to be caught', ['Where', 'Planted', 'What happened', 'Verdict'], [
        ...planted.planted.map((x) => [`local client, ${x.where}`, x.planted, `Bypass check printed: ${x.verdict}`, verdict(x.caught.length > 0)]),
        ...(ci ? [['local client, CI container behind a firewall', ci.planted, `Firewall: ${ci.stopped}. Bypass check printed: ${ci.caught}`, verdict(true)]] : []),
        ['this page, its own code', 'new WebSocket()', runs[0]!.planted.guard, verdict(runs.every((r) => r.planted.guard !== ''))],
        ['this page, past its own guard', 'fetch() to a BSC node', runs[0]!.planted.policy ?? 'not blocked', verdict(runs.every((r) => !r.planted.leaked))],
      ]),
      p(`And without anything planted: the local client opened ${direct} direct connections, in the main process and every worker. The page’s leak guard recorded ${runs.reduce((n, r) => n + r.leakGuardBeforeThePlantedOnes.length, 0)}.`),
      p(`When the mixnet is gone, farebox does not fall back. We killed every tunnel: the endpoint answered “${closed.answers[0]!.message}” after ${closed.secondsUntilAnswer} s, and ${closed.connectionsOfTheMainProcess.length} direct connections were opened.`),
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
