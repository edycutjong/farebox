/**
 * The whole way with the local client, as a person without funds goes it, live: `farebox buy --test`, `farebox run`, then Foundry's
 * `cast` for the test gas, the balance and a transfer that is mined. One new wallet, no script of ours in between. Uses one of the
 * twenty test books of the hour and one drop of test gas; about five minutes. Writes evidence/journey.json.
 * node report/src/journey.ts
 */
import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const main = fileURLToPath(new URL('../../client/src/main.ts', import.meta.url));
const home = mkdtempSync(join(tmpdir(), 'farebox-journey-'));
const PORT = '18547';
const key = generatePrivateKey();
const wallet = privateKeyToAccount(key).address;
const friend = privateKeyToAccount(generatePrivateKey()).address;
const began = Date.now();
const since = () => Math.round((Date.now() - began) / 100) / 10;

interface Step {
  command: string;
  seconds: number;
  ok: boolean;
  output: string;
}
const steps: Step[] = [];
const tell = (file: string, args: string[]) =>
  new Promise<{ ok: boolean; output: string }>((done) => {
    execFile(file, args, { timeout: 400_000 }, (e, out, err) => done({ ok: !e, output: (out + err).trim() }));
  });
/** Runs what a person would type, and keeps it with the key left out. */
async function step(command: string, file: string, args: string[]): Promise<string> {
  const t = Date.now();
  const r = await tell(file, args);
  const output = r.output.replaceAll(key, 'TEST_KEY');
  steps.push({ command, seconds: Math.round((Date.now() - t) / 100) / 10, ok: r.ok, output });
  console.log(`${since()} s  ${r.ok ? 'ok' : 'FAILED'}  ${command}\n    ${output.replaceAll('\n', '\n    ').slice(0, 900)}`);
  if (!r.ok) throw new Error(`failed: ${command}`);
  return output;
}
const RPC = ['--rpc-url', `http://127.0.0.1:${PORT}`, '--rpc-timeout', '120'];
const typed = `--rpc-url http://127.0.0.1:${PORT}`;

let pass = false;
let status: { connectionsOfThisProcess: number; bypass: string[]; lanes: { lane: string; exit: string }[] } | null = null;
let sent: { transactionHash: string; status: string; blockNumber: string; from: string; to: string } | null = null;
const printed: string[] = [];
let child: ReturnType<typeof spawn> | null = null;
try {
  await step('farebox buy --test', process.execPath, [main, 'buy', '--test', '--home', home]);
  child = spawn(process.execPath, [main, 'run', '--home', home, '--port', PORT, '--address', wallet]);
  for (const s of [child.stdout!, child.stderr!]) s.on('data', (d) => printed.push(...String(d).trim().split('\n')));
  for (let i = 0; !printed.some((l) => l.includes('endpoint http')); i++) {
    if (i > 100) throw new Error(`farebox run did not start: ${printed.join(' | ')}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  await step(`cast balance ${wallet} ${typed}`, 'cast', ['balance', wallet, ...RPC]);
  await step(`cast rpc farebox_drip ${wallet} ${typed}`, 'cast', ['rpc', 'farebox_drip', wallet, ...RPC]);
  // The drop is a transaction of its own: ask until it is mined. Each question about the balance is a ticket.
  for (let i = 0; ; i++) {
    await new Promise((r) => setTimeout(r, 11_000)); // an answer about one wallet is reused for ten seconds
    if ((await step(`cast balance ${wallet} ${typed}`, 'cast', ['balance', wallet, ...RPC])) !== '0') break;
    if (i === 5) throw new Error('the test gas did not arrive');
  }
  const receipt = await step(`cast send ${friend} --value 1gwei --private-key TEST_KEY --json ${typed}`, 'cast', ['send', friend, '--value', '1gwei', '--private-key', key, '--json', ...RPC]);
  sent = JSON.parse(receipt.slice(receipt.indexOf('{'))) as typeof sent;
  status = JSON.parse((await tell(process.execPath, [main, 'status', '--home', home])).output) as typeof status;
  pass = sent!.status === '0x1' && status!.connectionsOfThisProcess === 0 && status!.bypass.length === 0;
} catch (e) {
  console.log(String(e), '\n', printed.join('\n '));
} finally {
  child?.kill('SIGTERM');
  rmSync(home, { recursive: true, force: true });
}
if (pass) {
  writeFileSync(
    fileURLToPath(new URL('../../evidence/journey.json', import.meta.url)),
    JSON.stringify({
      what: 'The whole way with the local client on live BSC testnet and the live mixnet: a free test book, the endpoint, test gas and a mined transfer, typed as a person types it. The wallet is a new throwaway one of ours; its key was never written down.',
      at: new Date(began).toISOString(),
      wallet,
      seconds: since(),
      transfer: { hash: sent!.transactionHash, block: Number(sent!.blockNumber), link: `https://testnet.bscscan.com/tx/${sent!.transactionHash}` },
      steps, status, fareboxRunPrinted: printed, pass,
    }, null, 1) + '\n',
  );
}
console.log(pass ? `PASS  ${since()} s  ${sent!.transactionHash}` : 'FAIL');
process.exit(pass ? 0 : 1);
