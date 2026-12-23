/** The routing report as a page, from the same JSON the written report is made of. In the order of Nym's own checklist. */
import './guard.ts';
import './styles.css';
import closed from '../../evidence/fail-closed.json' with { type: 'json' };
import planted from '../../evidence/planted.json' with { type: 'json' };
import report from '../../evidence/routing-report.json' with { type: 'json' };
import tab from '../../evidence/browser-report.json' with { type: 'json' };
import wrote from '../../evidence/live-write.json' with { type: 'json' };
import { nodeClearnet, pageClearnet, type Clear } from '../../report/src/clearnet.ts';
import { firewallRun } from '../../report/src/firewall.ts';
import wall from '../../evidence/firewall-ci.txt?raw';
import { $, el, link } from './dom.ts';
import { median, offer, run } from './measure.ts';
import { tried } from './session.ts';
import { table } from './table.ts';

/** `code` in the shared texts becomes a <code> element. */
const words = (s: string) => el('span', {}, ...s.split('`').map((part, i) => (i % 2 ? el('code', {}, part) : part)));
const names = (list: string[]) => list.map((h) => `\`${h}\``).join(', ');
const s1 = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const part = (n: number, title: string, ...body: (Node | string)[]) => el('section', { class: 'part' }, el('h2', {}, el('span', { class: 'n' }, n), title), ...body);
const clear = (caption: string, rows: Clear[]) => table(caption, ['Flow', 'Host', 'Why it is direct'], rows.map((r) => [r.flow, words(r.host), words(r.why)]));
const verdict = (ok: boolean) => el('strong', { class: ok ? 'pass' : 'fail' }, ok ? 'PASS' : 'FAIL');

const runs = tab.runs.map((r) => r.measured);
const pageHosts = Object.keys(tab.browserNetworkLog.requests);
const pageEntries = pageHosts.filter((h) => h.startsWith('wss:')).map((h) => h.replace('wss://', ''));
const strangers = pageHosts.filter((h) => !h.startsWith('wss:') && h !== tab.site && h !== 'https://validator.nymtech.net');
const entries = [...new Set(report.bypass.workers.flatMap((w) => w.tunnelHosts))].filter((h) => !h.startsWith('validator.')).sort();
const direct = report.bypass.main.connections + report.bypass.workers.reduce((n, w) => n + w.bypass.length, 0);
const ready = report.tunnels.map((t) => t.readyMs);
const ci = firewallRun(wall);

const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
$('#when').textContent = `Two measurements, one machine: the local client on Node ${report.node}, ${day(report.at)}, and this page in ${tab.browser.replace(', headless', '')}, ${day(tab.at)}. Every number comes from a file in the repository.`;
$('#report').append(
  part(
    1,
    'Every connection',
    table('Through the mixnet, local client', ['Flow', 'Host', 'Exit', 'Status', 'Answer'], report.rows.map((r) => [r.flow, r.host, r.exit ?? 'none', r.status ?? 'none', r.answer])),
    table(`Through the mixnet, this page. ${runs.length} clean profiles`, ['Flow', 'Host', 'Answer'], [...runs[0]!.timed.map((t) => [t.flow, t.host, t.answer]), ['echo check', runs[0]!.echo.service.replace('https://', ''), 'answered with the exit’s address']]),
    el('p', {}, 'The two broadcasts above are refused on purpose: their wallets hold no gas. One that went through, sponsored by MegaFuel and not a ticket purchase: ', link(wrote.explorer, `block ${wrote.block.toLocaleString('en-US')} on BSC testnet`), `, sent by a throwaway wallet through exit ${wrote.exit}. The link opens outside the mixnet.`),
    clear('Direct, local client', nodeClearnet(names(entries), names([...new Set(report.baseline.connections.map((c) => c.replace(/^\w+ /, '')))]))),
    clear('Direct, this page', pageClearnet(names(pageEntries))),
    el('p', {}, `Chromium’s own network log ${strangers.length ? `names hosts that are not in this table: ${strangers.join(', ')}` : `agrees. In all ${runs.length} profiles together the whole browser asked ${pageHosts.length} hosts for something, over ${tab.browserNetworkLog.tcpConnections} connections: our web host, Nym’s API and ${pageEntries.length} entry gateways. No BSC node and no echo service is among them; those requests left inside the tunnel`}.`),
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
    table('Direct requests planted on purpose. Each has to be caught', ['Where', 'Planted', 'What happened', ''], [
      ...planted.planted.map((p) => [`local client, ${p.where}`, p.planted, `Bypass check printed: ${p.verdict}`, verdict(p.caught.length > 0)]),
      ...(ci ? [['local client, CI container behind a firewall', ci.planted, `Firewall: ${ci.stopped}. Bypass check printed: ${ci.caught}`, verdict(true)]] : []),
      ['this page, its own code', 'new WebSocket()', runs[0]!.planted.guard, verdict(runs.every((r) => r.planted.guard !== ''))],
      ['this page, past its own guard', 'fetch() to a BSC node', runs[0]!.planted.policy ?? 'not blocked', verdict(runs.every((r) => !r.planted.leaked))],
    ]),
    el('p', {}, `And without anything planted: the local client opened ${direct} direct connections, in the main process and every worker. The page’s leak guard recorded ${runs.reduce((n, r) => n + r.leakGuardBeforeThePlantedOnes.length, 0)}.`),
    el('p', {}, `When the mixnet is gone, farebox does not fall back. We killed every tunnel: the endpoint answered “${closed.answers[0]!.message}” after ${closed.secondsUntilAnswer} s, and ${closed.connectionsOfTheMainProcess.length} direct connections were opened.`),
    el('p', { class: 'small' }, 'Limits: in Node the check reports a direct connection, it does not stop one; the firewall in CI does. In a page the policy stops it, except a WebSocket opened past our guard: gateway names are only known at run time, so the policy has to allow wss.'),
  ),
  part(
    4,
    'What it costs in time',
    table('Local client, milliseconds', ['Flow', 'Mixnet, median', 'Mixnet, slowest', 'Direct, median', 'Answer'], report.timed.map((t, i) => [t.flow, median(t.ms), Math.max(...t.ms), median(report.baseline.timed[i]!.ms), t.answer])),
    table('This page, milliseconds. The direct half was taken outside the page, on the same machine', ['Flow', 'Mixnet, median', 'Mixnet, slowest', 'Direct, median'], runs[0]!.timed.map((t, i) => {
      const ms = runs.flatMap((r) => r.timed[i]!.ms);
      return [t.flow, median(ms), Math.max(...ms), median(tab.baseline.timed[i]!.ms)];
    })),
    el('p', {}, `A tunnel took ${s1(median(ready))} to be ready in the local client (median of ${ready.length}), and ${s1(median(runs.map((r) => r.readyMs)))} in this page (median of ${runs.length}).`),
  ),
);
offer();
// Another way into the mixnet is another page load: go on where the last one stopped.
if (tried('tunnel') > 0) void run();
