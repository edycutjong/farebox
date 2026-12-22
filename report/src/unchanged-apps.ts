/**
 * `farebox run` as a person starts it, used by Foundry's `cast` and by an ordinary viem script. Only the RPC address differs from
 * their normal use. Live gateway, live tunnels, about two minutes. Writes evidence/apps.json.
 * node report/src/unchanged-apps.ts FAREBOX_HOME     a folder with a bought book
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const home = process.argv[2];
if (!home) throw new Error('usage: unchanged-apps.ts FAREBOX_HOME');
const main = fileURLToPath(new URL('../../client/src/main.ts', import.meta.url));
const key = generatePrivateKey();
const [A, B] = [privateKeyToAccount(key).address, privateKeyToAccount(generatePrivateKey()).address];
const TOKEN = '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const names = (s: string) => s.replaceAll(new RegExp(A, 'gi'), 'WALLET_1').replaceAll(new RegExp(B, 'gi'), 'WALLET_2').replaceAll(key, 'TEST_KEY');

interface Step {
  app: string;
  command: string;
  seconds: number;
  ok: boolean;
  output: string;
}
const steps: Step[] = [];
const tell = (file: string, args: string[], env: Record<string, string> = {}) =>
  new Promise<{ ok: boolean; output: string }>((done) => {
    execFile(file, args, { env: { ...process.env, ...env }, timeout: 180_000 }, (e, out, err) => done({ ok: !e, output: names((out + err).trim()) }));
  });
async function step(app: string, file: string, args: string[], env: Record<string, string> = {}): Promise<Step> {
  const t = Date.now();
  const r = await tell(file, args, env);
  const s = { app, command: names([app === 'cast' ? 'cast' : 'node', ...args].join(' ')).replaceAll(/\/\S*\/(?=report|client)/g, ''), seconds: Math.round((Date.now() - t) / 100) / 10, ...r };
  steps.push(s);
  console.log(s.seconds, s.ok, s.command, '→', s.output.slice(0, 300));
  return s;
}
async function farebox(port: number, dir: string, addresses: string[]): Promise<{ child: ChildProcess; log: string[]; cli: (...a: string[]) => Promise<{ ok: boolean; output: string }> }> {
  const log: string[] = [];
  const child = spawn(process.execPath, [main, 'run', '--home', dir, '--port', String(port), ...addresses.flatMap((a) => ['--address', a])]);
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => log.push(...names(String(d)).trim().split('\n')));
  for (let i = 0; !log.some((l) => l.includes('endpoint http')); i++) {
    if (i > 100) throw new Error(`farebox did not start: ${log.join(' | ')}`);
    await sleep(100);
  }
  return { child, log, cli: (...a) => tell(process.execPath, [main, ...a, '--home', dir]) };
}

// ── one wallet ──
const one = await farebox(18545, home, [A]);
const rpc = ['--rpc-url', 'http://127.0.0.1:18545', '--rpc-timeout', '120'];
const good = [
  await step('cast', 'cast', ['chain-id', ...rpc]),
  await step('cast', 'cast', ['block-number', ...rpc]),
  await step('cast', 'cast', ['balance', A, ...rpc]),
  await step('cast', 'cast', ['nonce', A, ...rpc]),
  await step('cast', 'cast', ['call', TOKEN, 'balanceOf(address)(uint256)', A, ...rpc]),
  await step('viem script', process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('./apps/viem-script.ts', import.meta.url))], { RPC_URL: 'http://127.0.0.1:18545', TEST_KEY: key }),
];
const status = JSON.parse((await one.cli('status')).output) as { connectionsOfThisProcess: number; bypass: string[]; tickets: unknown };
one.child.kill('SIGTERM');

// ── two wallets: one request that names both ──
const two = await farebox(18546, mkdtempSync(join(tmpdir(), 'farebox-')), [A, B]);
const refused = await step('cast', 'cast', ['call', TOKEN, 'allowance(address,address)(uint256)', A, B, '--rpc-url', 'http://127.0.0.1:18546']);
two.child.kill('SIGTERM');

const pass = good.every((s) => s.ok) && !refused.ok && /-32053/.test(refused.output) && status.connectionsOfThisProcess === 0 && status.bypass.length === 0;
writeFileSync(
  fileURLToPath(new URL('../../evidence/apps.json', import.meta.url)),
  JSON.stringify({ what: 'farebox run, used by cast and by an ordinary viem script. Live gateway and mixnet. WALLET_1 and WALLET_2 are throwaway test addresses without funds, so the node refuses the transfer.', at: new Date().toISOString(), steps, status, fareboxPrinted: one.log, pass }, null, 1) + '\n',
);
console.log(JSON.stringify(status, null, 1), pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);
