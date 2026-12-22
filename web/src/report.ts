/** The routing report as a page, from the same JSON the written report is made of. */
import './guard.ts';
import './styles.css';
import report from '../../evidence/routing-report.json' with { type: 'json' };
import { $, el } from './dom.ts';

const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]!;
function table(caption: string, head: string[], rows: (string | number)[][]) {
  return el(
    'div',
    { class: 'scroll' },
    el(
      'table',
      {},
      el('caption', {}, caption),
      el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c))))),
    ),
  );
}
$('#when').textContent = `Measured on ${report.at.slice(0, 10)} from the local client on Node ${report.node}. One run, one machine.`;
const attempts = report.bypass.main.connections + report.bypass.workers.reduce((n, w) => n + w.bypass.length, 0);
$('#report').append(
  table('The address a server sees', ['Path', 'Address'], [
    ['Through the mixnet', report.echo.viaMixnet],
    ['Direct (ours, replaced with a documentation address)', report.echo.direct],
  ]),
  table(
    'Latency in milliseconds, five real flows',
    ['Flow', 'Mixnet, median', 'Mixnet, slowest', 'Direct, median'],
    report.timed.map((t, i) => [t.flow, median(t.ms), Math.max(...t.ms), median(report.baseline.timed[i]!.ms)]),
  ),
  table('Every flow of the run', ['No.', 'Flow', 'Host', 'Exit', 'Status'], report.rows.map((r) => [r.id, r.flow, r.host, r.exit, r.status])),
  el('p', {}, `Bypass check, in the main process and every worker: ${attempts} direct connections from the app.`),
);
