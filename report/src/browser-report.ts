/**
 * The routing report for the web page: the live site measures itself in clean browser profiles, over the real mixnet.
 * node report/src/browser-report.ts [BOOKFILE] [profiles]     writes evidence/browser-report.json
 * Next to what the page says about itself, Chromium's own network log (--log-net-log) records every host and every socket of the whole browser.
 * The direct half of the comparison is taken outside the page, in this Node process, after the browser has closed: the page cannot do it.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { encodeFunctionData } from 'viem';
import { Books } from '@farebox/client/books';
import { ABI } from '@farebox/client/chain';
import { AGENT_ID, CHAIN_ID, GATEWAY, PUBLIC_NODES, REGISTRY } from '@farebox/client/pinned';
import { gatewayHead, gatewayRpc, rpcRequest } from '@farebox/client/wire';

const DOCUMENTATION_ADDRESS = '203.0.113.7';
const RUNS = 5;
const site = process.env.SITE ?? GATEWAY;
const books = process.argv[2] ? new Books(resolve(process.env.INIT_CWD ?? '.', process.argv[2])) : null;
const profiles = Number(process.argv[3] ?? 3);
const spend = () => {
  const t = books!.spend();
  if (t === null) throw new Error('no tickets left in this book');
  return t;
};

interface Timed { flow: string; host: string; firstRequestToThisHost: number | null; ms: number[]; lost: number; answer: string }
interface Measured { at: string; echo: { service: string; viaMixnet: string }; setupMs: number; readyMs: number; timed: Timed[]; planted: { guard: string; policy: string | null; leaked: boolean }; leakGuardBeforeThePlantedOnes: string[] }

const temp = mkdtempSync(join(tmpdir(), 'farebox-'));
const netlog = join(temp, 'net.json');
let text: string;
try {
  const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: [`--log-net-log=${netlog}`, '--net-log-capture-mode=Default'] });
  const version = browser.version();
  const once = async (): Promise<{ measured: Measured; pageErrors: string[] } | { failed: string }> => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    try {
      await page.goto(`${site}/report`, { timeout: 60_000 });
      if (books) {
        // A few tickets of ours, so that a paid question can be timed too. They were bought on a local fork; the live gateway takes them.
        const headers = Array.from({ length: RUNS + 4 }, spend);
        await page.evaluate((h) => sessionStorage.setItem('farebox.book', JSON.stringify({ headers: h, next: 0, id: '0', epoch: 0, buyTx: '0x', issueTx: '0x', counterExit: '' })), headers);
        await page.reload();
      }
      await page.click('#go');
      // Up to three ways in, each a page load of its own.
      const json = await page.waitForSelector('#measured, #measure h3:text("The mixnet did not answer.")', { state: 'attached', timeout: 280_000 });
      if ((await json.getAttribute('id')) !== 'measured') return { failed: 'the mixnet did not answer' };
      return { measured: JSON.parse((await json.textContent())!) as Measured, pageErrors };
    } catch (e) {
      return { failed: (e as Error).message.split('\n')[0]! };
    } finally {
      await context.close();
    }
  };
  // Side by side: three tunnels are no load, and one after another would take minutes.
  const results = await Promise.all(Array.from({ length: profiles }, once));
  await browser.close();
  const good = results.filter((r) => 'measured' in r);
  if (!good.length) throw new Error(`no profile got through: ${JSON.stringify(results)}`);

  // ── what the browser itself wrote down ──
  const log = JSON.parse(readFileSync(netlog, 'utf8').replace(/,\s*$/, ']}')) as { constants: { logEventTypes: Record<string, number> }; events: { type: number; phase: number; params?: Record<string, unknown> }[] };
  const type = (n: string) => log.constants.logEventTypes[n];
  const names = Object.fromEntries(Object.entries(log.constants.logEventTypes).map(([k, v]) => [v, k]));
  const of = (n: string) => log.events.filter((e) => e.type === type(n) && e.params);
  const urls = [...of('URL_REQUEST_START_JOB'), ...of('CORS_REQUEST')].map((e) => String(e.params!.url)).filter((u) => /^(https?|wss?):/.test(u)).map((u) => new URL(u));
  const requests: Record<string, number> = {};
  for (const u of urls) requests[`${u.protocol}//${u.host}`] = (requests[`${u.protocol}//${u.host}`] ?? 0) + 1;
  const lookups = [...new Set(log.events.filter((e) => e.params?.host && names[e.type]?.startsWith('HOST_RESOLVER')).map((e) => String(e.params!.host).replace(/^\w+:\/\//, '')))].sort();
  // Phase 1 is the start of an event. UDP "connects" only pick a route; what counts there is whether a byte was sent.
  const sockets = of('TCP_CONNECT_ATTEMPT').filter((e) => e.phase === 1).length;
  const udp = of('UDP_BYTES_SENT').length;

  // ── the direct half, outside the page ──
  const service = good[0]!.measured.echo.service;
  const record = encodeFunctionData({ abi: ABI, functionName: 'tokenURI', args: [AGENT_ID] });
  const someone = `0x${'5a'.repeat(20)}`;
  const direct = (await (await fetch(service)).text()).trim();
  if (!/^[\d.]+$|:/.test(direct)) throw new Error('the echo service did not answer with an address');
  const plain: Record<string, () => { url: string; init: RequestInit }> = {
    'free timetable': () => ({ url: gatewayHead(GATEWAY, CHAIN_ID), init: {} }),
    'eth_blockNumber, public node': () => ({ url: PUBLIC_NODES[0], init: rpcRequest([{ method: 'eth_blockNumber', params: [] }]).init }),
    'ERC-8004 record of the gateway': () => ({ url: PUBLIC_NODES[0], init: rpcRequest([{ method: 'eth_call', params: [{ to: REGISTRY, data: record }, 'latest'] }]).init }),
    'ticketed eth_getBalance': () => ({ url: gatewayRpc(GATEWAY, CHAIN_ID), init: rpcRequest([{ method: 'eth_getBalance', params: [someone, 'latest'] }], { authorization: spend() }).init }),
  };
  const met = new Set<string>();
  const baseline: { flow: string; firstRequestToThisHost: number | null; ms: number[] }[] = [];
  for (const { flow } of good[0]!.measured.timed) {
    const row = { flow, firstRequestToThisHost: null as number | null, ms: [] as number[] };
    while (row.ms.length < RUNS) {
      const { url, init } = plain[flow]!();
      const t = performance.now();
      const res = await fetch(url, init);
      await res.text();
      if (res.status !== 200) throw new Error(`direct ${flow}: status ${res.status}`);
      const ms = Math.round(performance.now() - t);
      if (met.has(new URL(url).host)) row.ms.push(ms);
      else row.firstRequestToThisHost = ms;
      met.add(new URL(url).host);
    }
    baseline.push(row);
  }
  text =
    JSON.stringify(
      {
        what: 'The page at /report measured itself over the live mixnet, in clean profiles side by side. Tickets, where used, were ours, bought on a local fork of BSC testnet.',
        at: new Date().toISOString(),
        site,
        browser: `Chromium ${version}, headless`,
        profiles,
        failed: results.filter((r) => 'failed' in r),
        runs: good,
        source: { service, direct: DOCUMENTATION_ADDRESS, different: good.every((g) => g.measured.echo.viaMixnet !== direct), note: 'The direct address is ours, asked in Node after the browser had closed. It is replaced; the comparison was made with the real one.' },
        baseline: { where: 'the same machine, in Node, outside the page', timed: baseline },
        browserNetworkLog: { what: 'Counted from Chromium’s own network log of the whole browser, all profiles together: every request it started, every name it looked up, every TCP connection it tried', requests: Object.fromEntries(Object.entries(requests).sort()), lookups, tcpConnections: sockets, udpPacketsSent: udp },
      },
      null,
      1,
    ) + '\n';
  if (text.includes(direct)) throw new Error('our own address is in the output; nothing written');
} finally {
  if (process.env.KEEP_NETLOG) console.log(netlog);
  else rmSync(temp, { recursive: true });
}
writeFileSync(fileURLToPath(new URL('../../evidence/browser-report.json', import.meta.url)), text);
console.log(text.slice(0, 6000));
