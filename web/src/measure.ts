/** The routing report, measured in the tab you are looking at: the source address, the bypass check and the time of a few real flows. */
import { encodeFunctionData, type Hex } from 'viem';
import { ABI } from '@farebox/client/chain';
import type { LaneInit } from '@farebox/client/lane';
import { AGENT_ID, CHAIN_ID, REGISTRY } from '@farebox/client/pinned';
import { gatewayHead, gatewayRpc, rpcRequest } from '@farebox/client/wire';
import { gateway, nodes } from './config.ts';
import { connect } from './connect.ts';
import { $, el, sleep, Steps } from './dom.ts';
import { attempts } from './guard.ts';
import { button } from './notices.ts';
import { plant, type Planted } from './planted.ts';
import { loadBook, takeTicket } from './session.ts';
import { table } from './table.ts';

const RUNS = 5;
export const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]!;

interface Flow {
  name: string;
  url: string;
  init: () => LaneInit;
  read: (body: string) => string;
}
interface Timed {
  flow: string;
  host: string;
  firstRequestToThisHost: number | null;
  ms: number[];
  lost: number;
  answer: string;
}
interface Measured {
  at: string;
  echo: { service: string; viaMixnet: string };
  setupMs: number;
  readyMs: number;
  timed: Timed[];
  planted: Planted;
  leakGuardBeforeThePlantedOnes: string[];
}

const first = (body: string) => (JSON.parse(body) as { result?: string; error?: { message: string } }[])[0]!;
const answered = (body: string, show: (result: string) => string) => {
  const a = first(body);
  return a.error ? `refused by the node: ${a.error.message.slice(0, 80)}` : show(a.result!);
};
function flows(): Flow[] {
  const record = encodeFunctionData({ abi: ABI, functionName: 'tokenURI', args: [AGENT_ID] });
  const someone = `0x${Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, '0')).join('')}` as Hex;
  const list: Flow[] = [
    { name: 'free timetable', url: gatewayHead(gateway, CHAIN_ID), init: () => ({ method: 'GET' }), read: () => 'answered' },
    { name: 'eth_blockNumber, public node', url: nodes[0]!, init: () => rpcRequest([{ method: 'eth_blockNumber', params: [] }]).init, read: (b) => answered(b, (r) => `block ${Number(r)}`) },
    { name: 'ERC-8004 record of the gateway', url: nodes[0]!, init: () => rpcRequest([{ method: 'eth_call', params: [{ to: REGISTRY, data: record }, 'latest'] }]).init, read: (b) => answered(b, () => 'answered') },
  ];
  const book = loadBook();
  if (book && book.headers.length - book.next > RUNS + 3)
    list.push({
      name: 'ticketed eth_getBalance',
      url: gatewayRpc(gateway, CHAIN_ID),
      init: () => rpcRequest([{ method: 'eth_getBalance', params: [someone, 'latest'] }], { authorization: takeTicket() }).init,
      read: (b) => answered(b, () => 'answered, one ticket each'),
    });
  return list;
}

export async function run(): Promise<void> {
  const box = $('#measure');
  const steps = new Steps({ tunnel: 'Open a tunnel of this tab’s own', echo: 'Ask an echo service who is calling', flows: 'Time real questions, one after another', cheat: 'Try to go around the mixnet' });
  const after = el('div', {});
  box.replaceChildren(steps.list, after);
  steps.run('tunnel');
  const tunnel = await connect(steps, after, (step, state) => {
    if (step !== 'gateway' || state !== 'done') return;
    steps.done('tunnel');
    steps.run('echo');
  });
  if (!tunnel) return;
  steps.done('echo', `${tunnel.echo.replace('https://', '')} sees ${tunnel.exitIp}, a Nym exit. It does not see you.`);

  steps.run('flows');
  const timed: Timed[] = [];
  const met = new Set<string>();
  for (const f of flows()) {
    const host = new URL(f.url).host;
    const t: Timed = { flow: f.name, host, firstRequestToThisHost: null, ms: [], lost: 0, answer: '' };
    timed.push(t);
    while (t.ms.length < RUNS && t.lost < 3) {
      try {
        const r = await tunnel.fetch(f.url, f.init());
        if (r.status !== 200) throw new Error(`status ${r.status}`);
        t.answer = f.read(r.body);
        // The first request to a host sets up the connection inside the tunnel, so it is kept apart.
        if (met.has(host)) t.ms.push(r.ms);
        else t.firstRequestToThisHost = r.ms;
        met.add(host);
      } catch (e) {
        t.lost++;
        t.answer = `no answer (${(e as Error).message})`;
        await sleep(300);
      }
    }
  }
  const total = timed.reduce((n, t) => n + t.ms.length + (t.firstRequestToThisHost === null ? 0 : 1), 0);
  steps.done('flows', `${total} answers through the mixnet, ${timed.reduce((n, t) => n + t.lost, 0)} lost.`);

  const before = [...attempts];
  steps.run('cheat');
  const planted = await plant(() => {});
  steps.done('cheat', planted.leaked ? 'One got out. This check failed.' : 'Both were stopped: one by the leak guard, one by the browser itself.');
  const measured: Measured = {
    at: new Date().toISOString(),
    echo: { service: tunnel.echo, viaMixnet: tunnel.exitIp },
    setupMs: tunnel.setupMs,
    readyMs: tunnel.readyMs,
    timed,
    planted,
    leakGuardBeforeThePlantedOnes: before,
  };
  after.replaceChildren(
    table(
      'Measured in this tab, just now, in milliseconds through the mixnet',
      ['Flow', 'Host', 'First request', `Median of ${RUNS}`, 'Slowest', 'Answer'],
      timed.map((t) => [t.flow, t.host, t.firstRequestToThisHost ?? 'counted above', t.ms.length ? median(t.ms) : 'none', t.ms.length ? Math.max(...t.ms) : 'none', t.answer]),
    ),
    el('p', {}, `The tunnel was up after ${(tunnel.setupMs / 1000).toFixed(1)} s, and its exit had forwarded a first request after ${(tunnel.readyMs / 1000).toFixed(1)} s.`),
    el('p', { class: 'small mono lines' }, el('span', {}, planted.guard), el('span', {}, planted.policy ?? 'The security policy did not report anything.')),
    el('p', {}, 'Your own address is not here because this page cannot find it out: its policy forbids every direct request. ', el('a', { href: '/baseline' }, 'See it on a page that may'), '.'),
    el('details', {}, el('summary', {}, 'The same as JSON'), el('pre', { id: 'measured', tabindex: '0' }, JSON.stringify(measured, null, 1))),
    el('div', { class: 'acts' }, button('Measure again, through another exit', () => location.reload(), 'line')),
  );
}

export function offer(): void {
  const book = loadBook();
  const go = button('Measure it in this tab', () => void run(), 'ticket');
  go.id = 'go';
  $('#measure').replaceChildren(
    el('div', { class: 'acts' }, go),
    el('p', { class: 'small' }, `About a minute. No wallet, nothing to install.${book && book.headers.length - book.next > RUNS + 3 ? ` It uses ${RUNS + 1} of your tickets, if none gets lost.` : ''}`),
  );
}
