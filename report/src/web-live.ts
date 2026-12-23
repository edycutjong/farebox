/**
 * The live site in a clean browser profile with no wallet, over the real mixnet. `node report/src/web-live.ts [runs] [screenshot-dir]`
 * Where books are on sale it goes the whole way to a transfer. Where they are not, it says so and records what did work.
 * Writes evidence/clean-browser.json. Every run is a fresh profile.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { GATEWAY } from '@farebox/client/pinned';
import type { LogRow } from '@farebox/gateway/log-row';
import type { Sent } from '../../web/src/ledger.ts';
import { readNetlog } from './netlog.ts';

const site = process.env.SITE ?? GATEWAY;
const runs = Number(process.argv[2] ?? 5);
const shots = process.argv[3];
if (shots) mkdirSync(shots, { recursive: true });
const out = fileURLToPath(new URL('../../evidence/clean-browser.json', import.meta.url));
const exitIn = (steps: string) => /exit (\d+\.\d+\.\d+\.\d+)/i.exec(steps)?.[1] ?? null;
const temp = mkdtempSync(join(tmpdir(), 'farebox-'));
const start = (args: string[] = []) => chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args });

async function once(n: number) {
  const netlog = join(temp, `${n}.json`);
  const browser = await start([`--log-net-log=${netlog}`]);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const hosts = new Set<string>();
  const sockets = new Set<string>();
  const errors: string[] = [];
  let waysIn = 0;
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  page.on('websocket', (w) => sockets.add(new URL(w.url()).host));
  page.on('pageerror', (e) => errors.push(e.message));
  // Another way in, or another exit, is another load of the counter. The page also rewrites its own address once an order has left: no load.
  page.on('domcontentloaded', (p) => void (new URL(p.url()).pathname === '/counter' && waysIn++));
  const result: Record<string, unknown> = { run: n };
  const started = Date.now();
  const at = () => Math.round((Date.now() - started) / 100) / 10;
  let opened = Infinity;
  try {
    await page.goto(site, { timeout: 60_000 });
    await page.click('#take');
    await page.waitForURL('**/counter', { timeout: 60_000 });
    result.counterOpenedS = at();
    opened = Date.now();
    // The answer is a notice right under the steps; notices about another way in sit one level deeper. An exit that stops
    // answering is announced in the same place, but the page goes on by itself, so that one is not the answer yet.
    await page.waitForSelector('#after > .notice:not(:has(h3:text-is("The exit stopped answering."))), #after h3:text("The mixnet did not answer.")', { timeout: 300_000 });
    result.counterS = at();
    const title = await page.locator('#after > .notice h3, #after h3:text("The mixnet did not answer.")').first().innerText();
    result.counter = title;
    const text = await page.locator('#after .notice p').last().innerText();
    result.counterExit = exitIn(await page.locator('.steps').innerText());
    if (shots) await page.screenshot({ path: `${shots}/live-${n}-counter.png`, fullPage: true });
    if (title === 'Test books are not on sale right now.') {
      // The free ride: the block on the drums, and the gateway's own row about this request.
      await page.waitForSelector('#asked li:not(:empty)', { timeout: 200_000 });
      result.blockS = at();
      result.counterExit = exitIn(await page.locator('.steps').innerText());
      result.blockThroughMixnet = Number((await page.locator('#block .sr').textContent())!.replaceAll(',', ''));
      const seen = JSON.parse((await page.locator('#card pre').textContent())!) as LogRow;
      result.gatewaySaw = { exit: seen.src_ip, isExit: seen.is_exit, apiKey: seen.api_key, ticket: seen.ticket_serial, headerNames: Object.keys(seen.headers) };
      // `is_exit` is null while a fresh gateway is still loading the list of exits.
      result.outcome = seen.is_exit !== false && seen.src_ip === result.counterExit ? 'not on sale: tunnel and a BSC read through the mixnet worked' : `failed: the gateway saw ${seen.is_exit === false ? 'an address that is not on the exit list' : 'another exit than the page said'}`;
    } else if (title === 'You hold 50 tickets.') {
      await page.getByRole('link', { name: 'Board the bus' }).click();
      await page.getByRole('button', { name: 'Send 0.000001 tBNB' }).click({ timeout: 200_000 });
      await page.waitForSelector('text=Now try it on me', { timeout: 200_000 });
      result.transferS = at();
      result.transfer = await page.locator('.steps a').last().getAttribute('href');
      result.rideExit = await page.locator('dd[data-k="exit"]').innerText();
      // The last button: does the simplest guess, the newest book when this wallet was first seen, name this visitor's book?
      await page.getByRole('button', { name: 'Now try it on me' }).click();
      result.guess = await page.locator('#after h3', { hasText: /It found you|It picked another buyer|No guess to show/ }).first().innerText({ timeout: 60_000 });
      // The page's own list of the requests of this visit, and the address in every row our gateway wrote about it.
      result.sent = ((await page.evaluate(() => JSON.parse(sessionStorage.getItem('farebox.sent') ?? '[]') as Sent[])).filter((x) => x.page !== 'report')).map(({ page: from, host, what, exit, status, ms }) => ({ page: from, host, what, exit, status, ms }));
      result.gatewayRows = await page.locator('#mine > li > span:last-of-type').allInnerTexts();
      result.outcome = result.rideExit === result.counterExit ? 'miss: same exit at counter and bus' : 'transfer sent';
      if (shots) await page.screenshot({ path: `${shots}/live-${n}-ride.png`, fullPage: true });
    } else {
      result.outcome = `stopped: ${title} ${text}`;
    }
    // The planted direct request: the browser itself has to refuse it.
    await page.goto(`${site}/ride`);
    await page.click('#cheat');
    await page.waitForSelector('text=security policy', { timeout: 15_000 });
    await page.waitForSelector('text=Nothing left this tab', { timeout: 15_000 });
    result.plantedDirectRequest = (await page.locator('#cheated').innerText()).replace(/\s+/g, ' ');
  } catch (e) {
    result.outcome = `failed: ${(e as Error).message.split('\n')[0]}`;
    if (shots) await page.screenshot({ path: `${shots}/live-${n}-failed.png`, fullPage: true }).catch(() => {});
  }
  result.waysIn = waysIn;
  // What the page's own network log shows. Sockets opened by the tunnel's worker may not appear in it.
  result.httpHosts = [...hosts].sort();
  result.websocketHosts = [...sockets].sort();
  result.pageErrors = errors;
  await context.close();
  await browser.close();
  // Once the counter is open the visitor's own address has no more business with our host. The browser's own log says whether that is so.
  const ours = readNetlog(netlog).asked.filter((a) => a.left && a.url.host === new URL(site).host);
  result.ourWebHost = { requestsUntilTheCounterOpened: ours.filter((a) => a.at < opened).length, requestsAfter: ours.filter((a) => a.at >= opened).map((a) => a.url.pathname) };
  console.log(JSON.stringify(result));
  return result;
}

/** Mixnet down, for real: the page is loaded, then the browser is taken off the network before it can open a tunnel. */
async function down() {
  const browser = await start();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const started = Date.now();
  // The list of nodes and the way in are refused; our own host still serves the page.
  await context.route('https://validator.nymtech.net/**', (r) => r.abort());
  await page.routeWebSocket(/.*/, (ws) => void ws.close());
  await page.goto(`${site}/counter`, { timeout: 60_000 });
  const seen = await page.waitForSelector('text=The mixnet did not answer.', { timeout: 200_000 }).then(
    () => true,
    () => false,
  );
  const recordedRun = seen ? await page.locator('.replay h3').innerText() : null;
  if (shots) await page.screenshot({ path: `${shots}/live-mixnet-down.png`, fullPage: true });
  await context.close();
  await browser.close();
  const result = { refusedAfterS: Math.round((Date.now() - started) / 100) / 10, saysSo: seen, recordedRun };
  console.log('mixnet down', JSON.stringify(result));
  return result;
}

const results = [];
for (let n = 1; n <= runs; n++) results.push(await once(n));
const mixnetDown = await down();
rmSync(temp, { recursive: true, force: true });
writeFileSync(out, JSON.stringify({ site, date: new Date().toISOString(), browser: 'headless Chromium, fresh profile each run', runs: results, mixnetDown }, null, 2) + '\n');
