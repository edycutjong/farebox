/**
 * `bnbchain-mcp` asking through farebox: an agent's BNB Chain tools, paid with tickets, over the mixnet.
 * The package has no setting for its node address, so one line of a copy is patched first (see docs/MCP.md).
 * node report/src/mcp-session.ts PATCHED/dist/index.js HOME_97 HOME_5611     two folders with bought books
 * Live gateway, live tunnels, a few minutes. Writes evidence/mcp-session.json.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const [server, home97, home5611] = process.argv.slice(2);
if (!server || !home97 || !home5611) throw new Error('usage: mcp-session.ts PATCHED_SERVER HOME_97 HOME_5611');
const main = fileURLToPath(new URL('../../client/src/main.ts', import.meta.url));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const children: ChildProcess[] = [];

async function farebox(chain: number, port: number, home: string): Promise<string[]> {
  const log: string[] = [];
  const child = spawn(process.execPath, [main, 'run', '--home', home, '--port', String(port), '--chain', String(chain)]);
  children.push(child);
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => log.push(...String(d).trim().split('\n')));
  for (let i = 0; !log.some((l) => l.includes('endpoint http')); i++) {
    if (i > 300 || child.exitCode !== null) throw new Error(`farebox did not start: ${log.join(' | ')}`);
    await sleep(100);
  }
  return log;
}

/** The smallest MCP client there is: one JSON message a line. */
function mcp(env: Record<string, string>) {
  const child = spawn(process.execPath, [server!], { env: { PATH: process.env.PATH ?? '', ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
  children.push(child);
  const waiting = new Map<number, (v: Record<string, unknown>) => void>();
  createInterface({ input: child.stdout! }).on('line', (line) => {
    if (!line.startsWith('{')) return;
    const m = JSON.parse(line) as { id?: number };
    if (m.id !== undefined) waiting.get(m.id)?.(m as Record<string, unknown>);
  });
  let id = 0;
  const say = (message: object) => child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  return {
    notify: (method: string) => say({ method }),
    ask(method: string, params: object): Promise<Record<string, unknown>> {
      const mine = ++id;
      return new Promise((done, fail) => {
        const timer = setTimeout(() => fail(new Error(`${method} did not answer in 200 s`)), 200_000);
        waiting.set(mine, (v) => (clearTimeout(timer), done(v)));
        say({ id: mine, method, params });
      });
    },
  };
}

// Its balance tools ask for a private key, so they stay out: the session gives the agent no key at all.
const calls = [
  ['get_latest_block', { network: 'opbnb-testnet' }],
  ['get_chain_info', { network: 'opbnb-testnet' }],
  ['get_erc20_token_info', { network: 'opbnb-testnet', tokenAddress: '0x4200000000000000000000000000000000000006' }],
  ['get_latest_block', { network: 'bsc-testnet' }],
  ['get_erc20_token_info', { network: 'bsc-testnet', tokenAddress: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd' }],
] as const;

/** One plain request first: a tunnel takes a while to start, longer than the ten seconds the server's library waits. */
async function warm(port: number) {
  const started = Date.now();
  const res = await fetch(`http://127.0.0.1:${port}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }), signal: AbortSignal.timeout(200_000) });
  const body = (await res.json()) as { result?: string; error?: object };
  return { port, seconds: Math.round((Date.now() - started) / 100) / 10, block: body.result ? Number(body.result) : null, error: body.error };
}

try {
  const logs = [await farebox(97, 18545, home97), await farebox(5611, 18546, home5611)];
  const firstReads = [await warm(18545), await warm(18546)];
  console.log(JSON.stringify(firstReads));
  const client = mcp({ RPC_URL_97: 'http://127.0.0.1:18545', RPC_URL_5611: 'http://127.0.0.1:18546' });
  const hello = (await client.ask('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'farebox-session', version: '1' } })) as { result: { serverInfo: object } };
  client.notify('notifications/initialized');
  const steps = [];
  for (const [name, args] of calls) {
    const started = Date.now();
    const reply = (await client.ask('tools/call', { name, arguments: args })) as { result?: { isError?: boolean; content: { text: string }[] }; error?: { message: string } };
    const text = reply.result?.content[0]?.text ?? reply.error?.message ?? '';
    const step = { tool: name, arguments: args, seconds: Math.round((Date.now() - started) / 100) / 10, ok: !!reply.result && !reply.result.isError && !/^Error/i.test(text), answer: text.slice(0, 4000) };
    console.log(JSON.stringify(step));
    steps.push(step);
  }
  const pass = steps.every((s) => s.ok) && firstReads.every((r) => r.block !== null);
  writeFileSync(
    fileURLToPath(new URL('../../evidence/mcp-session.json', import.meta.url)),
    JSON.stringify(
      {
        what: '@bnb-chain/mcp 1.6.0, one line patched to take its node address from the environment, pointed at two local farebox endpoints. Live gateway, live mixnet; tickets from books our test buyer bought on a local copy of BSC testnet.',
        at: new Date().toISOString(),
        server: hello.result.serverInfo,
        firstReads,
        steps,
        fareboxPrinted: logs.flat().filter((l) => !l.includes(home97) && !l.includes(home5611)),
        pass,
      },
      null,
      1,
    ) + '\n',
  );
  console.log(pass ? 'PASS' : 'FAIL');
  process.exitCode = pass ? 0 : 1;
} finally {
  for (const c of children) c.kill('SIGTERM');
}
