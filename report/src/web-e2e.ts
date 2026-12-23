/**
 * The web page from the counter to the transfer, in a real browser, on a local fork of BSC testnet.
 * `node report/src/web-e2e.ts [screenshot-dir]`, with the test keys in the environment.
 * This is a test of the page and the gateway. It does NOT use the mixnet: the page is built with its test door, and says so.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { chromium, type Page } from 'playwright-core';
import { createPublicClient, createTestClient, createWalletClient, http, parseEther, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { BOOKS, TOKEN } from '@farebox/client/pinned';
import { createGateway } from '@farebox/gateway/app';
import { Issuer } from '@farebox/gateway/issuer';
import type { LogRow } from '@farebox/gateway/log-row';
import type { Forward, RpcAnswer } from '@farebox/gateway/nodes';
import { Relay } from '@farebox/gateway/relay';
import { toNode } from '@farebox/gateway/server';
import { Store } from '@farebox/gateway/store';
import { BASELINE_POLICY, localPolicy } from '../../gateway/policy.ts';
import { join, type PublicRow, type Seen } from './public-join.ts';
import { deploy, GENESIS } from '../../contracts/script/deploy.ts';

const FORK = process.env.FORK_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const [NODE, SITE] = ['http://127.0.0.1:8597', 'http://127.0.0.1:8602'];
const root = fileURLToPath(new URL('../..', import.meta.url));
const shots = process.argv[2] ?? `${root}web/dist-test/shots`;
const env = (n: string) => process.env[n] as Hex;

execFileSync('npm', ['run', 'build', '-w', '@farebox/web'], { cwd: root, stdio: 'ignore', env: { ...process.env, VITE_DIRECT: `${SITE}|${NODE}|${NODE}` } });
mkdirSync(shots, { recursive: true });

const anvil = spawn('anvil', ['--port', '8597', '--fork-url', FORK, '--hardfork', 'prague', '--silent', '--gas-price', '100000000', '--base-fee', '0'], { stdio: 'ignore' });
let miner: NodeJS.Timeout | undefined;
let failed = false;
try {
  const transport = http(NODE, { retryCount: 20, retryDelay: 300, timeout: 60_000 });
  const chain = createPublicClient({ chain: bscTestnet, transport });
  const test = createTestClient({ chain: bscTestnet, transport, mode: 'anvil' });
  const relayAccount = privateKeyToAccount(env('RELAY_KEY'));
  await chain.getBlockNumber();
  for (const a of [privateKeyToAccount(env('DEPLOYER_KEY')).address, relayAccount.address]) await test.setBalance({ address: a, value: parseEther('1') });
  await deploy(NODE);
  const firstBlock = await chain.getBlockNumber();
  await test.mine({ blocks: 70 });

  const db = new PGlite();
  await db.exec(readFileSync(`${root}gateway/schema.sql`, 'utf8'));
  const store = new Store(db);
  const keys = new Map([0, 1].map((e) => [e, BigInt(env(`EPOCH_SK_${e}`))]));
  const forward: Forward = async (_chain, calls) => {
    const res = await fetch(NODE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: '2.0', id: i + 1, method: c.method, params: c.params }))) });
    const got = (await res.json()) as RpcAnswer[];
    // anvil suggests 1 gwei; BSC testnet's nodes say 0.1 gwei (checked 23 Dec 2026), and the drip is sized for that.
    return calls.map((c, i) => ({ ...got.find((a) => a.id === i + 1)!, id: c.id, ...(c.method === 'eth_gasPrice' ? { result: '0x5f5e100' } : {}) }));
  };
  const issuer = new Issuer({ chain, wallet: createWalletClient({ chain: bscTestnet, transport, account: relayAccount }), account: relayAccount, contract: BOOKS, keys, store, now: Date.now });
  const relay = new Relay({ chain, account: relayAccount, send: (to, data, value) => issuer.send(to, data, value), contract: BOOKS, token: TOKEN, store, now: Date.now });
  const gateway = toNode(createGateway({ store, contract: BOOKS, genesis: Number(GENESIS), keys, forward, apiKeys: new Set(), issuer, relay, isExit: () => null, now: Date.now }));

  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
  const server = createServer((req, res) => {
    const path = new URL(req.url!, SITE).pathname;
    if (path.startsWith('/api/')) return void gateway(req, res);
    const file = path === '/' ? '/index.html' : extname(path) ? path : `${path}.html`;
    try {
      const body = readFileSync(`${root}web/dist-test${file}`);
      // The policy the site ships with, so that a page that only works without it fails here.
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'content-security-policy': file === '/baseline.html' ? BASELINE_POLICY : localPolicy([SITE, NODE]) });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(8602, '127.0.0.1');
  let mining = false;
  miner = setInterval(() => {
    if (mining) return;
    mining = true;
    void test.mine({ blocks: 70 }).finally(() => (mining = false));
  }, 400);

  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = async (p: Page, name: string) => void (await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true }));
  const check = (ok: boolean, what: string) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`);
    failed ||= !ok;
  };

  await page.goto(SITE);
  await page.waitForSelector('#hopper .stub');
  await page.waitForTimeout(2000);
  await shot(page, '01-home');
  await page.click('#stops li:nth-child(1)');
  await page.click('#pull');
  await page.waitForFunction(() => /named \d+ pairs/.test(document.querySelector('#verdict')!.textContent!) && !!document.querySelector('.pencil path'));
  const linked = await page.textContent('#verdict');
  check(/named 42 pairs\. 42 were right: 100%/.test(linked!), `lever, API key: ${linked!.split('Trace')[0]}`);
  await page.click('#stops li:nth-child(4)');
  await page.waitForFunction(() => !document.querySelector('#verdict')!.textContent!.includes('named 42 pairs'));
  await page.waitForTimeout(1500);
  check(await page.isVisible('#always'), 'stop 4 carries its always-line');
  console.log('     lever, farebox:', (await page.textContent('#verdict'))!.split('Trace')[0]);
  await page.locator('.lever').screenshot({ path: `${shots}/02-lever.png` });

  const started = Date.now();
  await page.click('#take');
  await page.waitForURL('**/counter');
  await page.waitForSelector('text=You hold 50 tickets.', { timeout: 90_000 });
  check(true, `counter: 50 tickets in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  await shot(page, '03-counter');
  check((await page.isVisible('#first')) && /^\d{3},\d{3},\d{3}$/.test((await page.textContent('#first-block .sr'))!), 'counter: a first answer from the chain while the book is made');
  check((await page.textContent('.steps'))!.includes('it names this gateway and this contract'), 'counter: the ERC-8004 record is checked before anything is ordered');
  await page.evaluate(() => sessionStorage.setItem('test-exit', '198.51.100.24'));
  console.log((await page.locator('.steps li').allInnerTexts()).map((t) => '     ' + t.replace(/\n+/g, ' | ')).join('\n'));
  await page.getByRole('link', { name: 'Board the bus' }).click();
  await page.waitForSelector('text=Send 0.000001 tBNB', { timeout: 60_000 }).catch(async (e: unknown) => {
    console.log(await page.innerText('main'), errors);
    throw e;
  });
  await page.click('text=Send 0.000001 tBNB');
  await page.waitForSelector('text=Now try it on me', { timeout: 60_000 }).catch(async (e: unknown) => {
    console.log('RIDE', await page.innerText('.ride > .side:first-child'), errors);
    throw e;
  });
  check((await page.textContent('.steps'))!.includes('confirmed'), 'ride: a transfer confirmed on the fork');
  check((await page.locator('#mine li').count()) >= 4, `ride: ${await page.locator('#mine li').count()} own rows read from the node`);
  await page.click('text=Now try it on me');
  check(await page.isVisible('text=It found you.'), 'alone on the bus, the node finds you, and the page says so');
  const listed = (await page.locator('#visit tbody').first().locator('tr').allInnerTexts()).join('\n');
  const wanted = ['order for a book', 'request to punch the book', 'ERC-8004 record', 'test gas for the new wallet', 'eth_getBalance', 'eth_sendRawTransaction', 'the public log'];
  check(wanted.every((w) => listed.includes(w)) && /from 2 exits\. None tried to go around it\./.test((await page.textContent('.visit-count'))!), `ride: the visit's own list holds every kind of request it made (${listed.split('\n').length} rows)`);
  await page.locator('#visit').screenshot({ path: `${shots}/04b-visit.png` });
  await page.click('#cheat');
  check((await page.textContent('#cheated'))!.includes('leak guard: WebSocket'), 'a planted WebSocket is stopped by the guard');
  check(await page.waitForSelector('#cheated :text("Nothing left this tab")', { timeout: 10_000 }).then(() => true, () => false), 'a planted request to a BSC node is stopped by the page policy');
  check(/2 tried to go around it and were stopped\./.test((await page.textContent('.visit-count'))!), 'ride: the two planted requests are counted');
  await shot(page, '04-ride');
  await page.evaluate(() => sessionStorage.setItem('test-exit', '198.51.100.25'));
  await page.getByRole('link', { name: 'Ride again as a second wallet' }).click();
  await page.waitForSelector('text=Send 0.000001 tBNB', { timeout: 60_000 });
  check(true, 'second wallet boards with the same book');

  for (const path of ['report', 'baseline']) {
    await page.goto(`${SITE}/${path}`);
    await page.waitForTimeout(500);
    await shot(page, `05-${path}`);
  }
  // E2E-10, the other verdict: somebody buys after you and before you board, so the newest book is not yours.
  {
    const open = async () => {
      const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(`${SITE}/counter`);
      await p.waitForSelector('text=You hold 50 tickets.', { timeout: 90_000 });
      return p;
    };
    const first = await open();
    await open();
    await first.evaluate(() => sessionStorage.setItem('test-exit', '198.51.100.24'));
    await first.getByRole('link', { name: 'Board the bus' }).click();
    await first.click('text=Send 0.000001 tBNB', { timeout: 60_000 });
    await first.waitForSelector('text=Now try it on me', { timeout: 60_000 });
    await first.click('text=Now try it on me');
    check(await first.isVisible('text=It picked another buyer.'), 'somebody bought after you: the guess is wrong, and the page says so');
    await first.waitForTimeout(800);
    await shot(first, '08-wrong-guess');
  }

  // E2E-12: try to tie the public log to the wallets the chain shows.
  {
    const published = (await (await fetch(`${SITE}/api/log`)).json()) as { rows: PublicRow[] };
    const riders: Seen[] = [];
    const relayAddress = relayAccount.address.toLowerCase();
    const head = await chain.getBlockNumber();
    const numbers = Array.from({ length: Number(head - firstBlock) + 1 }, (_, i) => firstBlock + BigInt(i));
    const blocks: { timestamp: bigint; transactions: { from: Hex; to: Hex | null; input: Hex; value: bigint }[] }[] = [];
    // Many at a time: the local chain is a few thousand blocks long by now, nearly all of them empty.
    for (let i = 0; i < numbers.length; i += 100) blocks.push(...(await Promise.all(numbers.slice(i, i + 100).map((blockNumber) => chain.getBlock({ blockNumber, includeTransactions: true })))));
    for (const block of blocks) {
      for (const tx of block.transactions) {
        const at = Number(block.timestamp) * 1000;
        if (tx.from.toLowerCase() === relayAddress && tx.input === '0x' && tx.to) riders.push({ wallet: tx.to.toLowerCase(), at, what: 'drip' });
        else if (tx.to?.toLowerCase() === relayAddress && tx.value > 0n) riders.push({ wallet: tx.from.toLowerCase(), at, what: 'transfer' });
      }
      // Blocks mined to move the chain on are empty; the walk skips nothing that holds a transfer.
    }
    const got = join(published.rows, riders);
    check(got.extraFields.length === 0 && got.assignedByContent === 0, `public log: ${got.rows} rows, nothing but minute, chain and method, none names a wallet`);
    console.log(`     by time alone: ${got.guessableByTime} of ${got.further} rider rows had one wallet in their minute, ${got.ambiguous} had several (${got.wallets} wallets)`);
  }

  // E2E-7: every state a visitor can meet, made on purpose in this test build and photographed.
  const state = async (name: string, path: string, set: Record<string, string>, wait: string, what: string) => {
    const fresh = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    fresh.on('pageerror', (e) => errors.push(e.message));
    await fresh.goto(SITE);
    await fresh.evaluate((entries) => entries.forEach(([k, v]) => sessionStorage.setItem(k!, v!)), Object.entries(set));
    await fresh.goto(`${SITE}/${path}`);
    const seen = await fresh.waitForSelector(wait, { timeout: 90_000 }).then(
      () => true,
      () => false,
    );
    check(seen, what);
    await fresh.waitForTimeout(800); // entries drop in: photograph them landed
    await shot(fresh, `07-state-${name}`);
    return fresh;
  };
  await state('slow', 'counter', { 'test-mixnet': 'slow' }, 'text=Still connecting', 'slow tunnel: says so and shows the dated recorded run');
  await state('retry', 'counter', { 'test-mixnet': 'down' }, 'text=Trying another way in: 2 of 3', 'dead way in: a visible retry');
  const down = await state('down', 'counter', { 'test-mixnet': 'down' }, 'text=The mixnet did not answer.', 'mixnet down: refuses and says why');
  check((await down.locator('.replay h3').innerText()).startsWith('Recorded run, not live'), 'mixnet down: the recorded run is on the page, labelled');
  const died = await state('exit-died', 'counter', { 'test-mixnet': 'die:2' }, 'text=The exit stopped answering.', 'exit dies before the order, with the package’s own error: the page says it starts again');
  check(await died.waitForSelector('text=You hold 50 tickets.', { timeout: 90_000 }).then(() => true, () => false), 'exit died, second try: 50 tickets');
  // Paid, then the answer to "issue" is lost: the same purchase is finished after a reload, never bought again.
  {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    let lost = 0;
    let orders = 0;
    p.on('request', (r) => r.url().endsWith('/api/order') && r.method() === 'POST' && orders++);
    await p.route('**/api/issue/**', (route) => (lost++ === 0 ? route.abort() : route.continue()));
    await p.goto(`${SITE}/counter`);
    const finish = await p.waitForSelector('text=Finish this book', { timeout: 90_000 }).catch(() => null);
    check(!!finish, 'answer lost after the purchase: the page offers to finish the same book');
    await shot(p, '07-state-paid-not-read');
    await finish?.click();
    check(await p.waitForSelector('text=You hold 50 tickets.', { timeout: 90_000 }).then(() => true, () => false), 'finished after a reload: 50 tickets');
    check(orders === 1, `finished after a reload: ${orders} order sent`);
    await p.context().close();
  }

  // The order arrives and its answer does not: the book is found by its points, and nothing is ordered twice.
  {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    let orders = 0;
    await p.route('**/api/order', async (route) => {
      orders++;
      await route.fetch({ timeout: 90_000 });
      await route.abort();
    });
    await p.goto(`${SITE}/counter`);
    await p.waitForSelector('text=Look for my book', { timeout: 120_000 });
    await shot(p, '07-state-order-lost');
    await p.click('text=Look for my book');
    let held = false;
    for (let i = 0; i < 12 && !held; i++) {
      held = await p.waitForSelector('text=You hold 50 tickets.', { timeout: 10_000 }).then(() => true, () => false);
      if (!held && (await p.isVisible('text=Look again'))) await p.click('text=Look again');
    }
    check(held, 'answer to the order lost: the book is found and opened');
    check(orders === 1, `answer to the order lost: ${orders} order sent`);
    await p.context().close();
  }

  await db.query("insert into counters (name, hour, n) values ('book', date_trunc('hour', now()), 20) on conflict (name, hour) do update set n = 20");
  const closed = await state('used-up', 'counter', {}, 'text=books were handed out this hour', 'books used up for the hour: says when the next one is');
  {
    // No books, but the timetable is free: the block turns up on the drums, and the row on the card is the one in the gateway's log.
    await closed.waitForSelector('#asked li:not(:empty)', { timeout: 60_000 });
    await closed.click('#again');
    const rides = await closed.waitForFunction(() => document.querySelectorAll('#asked li:not(:empty)').length === 2, null, { timeout: 60_000 }).then(() => true, () => false);
    check(rides, 'counter closed: the free block can be asked for again');
    const seen = JSON.parse((await closed.locator('#card pre').textContent())!) as LogRow;
    const logged = (await db.query<{ n: number }>('select count(*)::int as n from log where ref = $1 and api_key is null and ticket_serial is null', [seen.ref])).rows[0]!.n;
    check(logged === 1 && seen.api_key === null && seen.ticket_serial === null, 'counter closed: the row on the page is in the log, with no key and no ticket');
    check(/^\d{1,3}(,\d{3})+$/.test((await closed.locator('#block .sr').textContent())!), 'counter closed: a block number on the drums');
  }
  await db.query("delete from counters where name = 'book'");
  await test.setBalance({ address: relayAccount.address, value: 0n });
  await new Promise((r) => setTimeout(r, 61_000));
  await state('relay-empty', 'counter', {}, 'text=The test wallet that pays for you is empty.', 'empty relay: says so');
  await test.setBalance({ address: relayAccount.address, value: parseEther('1') });

  const phone = await (await browser.newContext({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 2 })).newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  for (const path of ['', 'counter', 'ride', 'report', 'pitch']) {
    await phone.goto(`${SITE}/${path}`);
    await phone.waitForTimeout(1500);
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
    check(wide <= 375, `375 px, /${path}: page is ${wide} px wide`);
    await shot(phone, `06-phone-${path || 'home'}`);
  }
  // Expected: no sw.js in the test build, 425 while a purchase is not final yet, and the planted request to a BSC node, which the policy refuses.
  const real = errors.filter((e) => !/425|fetching the script|ERR_FAILED/.test(e) && !/connect-src|bsc-testnet-dataseed\.bnbchain\.org/.test(e));
  check(real.length === 0, `no page errors${real.length ? `: ${real.slice(0, 4).join(' | ')}` : ''}`);
  await browser.close();
  server.close();
} finally {
  clearInterval(miner);
  anvil.kill();
}
process.exit(failed ? 1 : 0);
