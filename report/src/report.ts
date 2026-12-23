/**
 * npm run report -- BOOKFILE [KEYFILE]   measures everything again (about six minutes, live) and writes docs/ROUTING-REPORT.md
 *                                With the key of a wallet that holds test BNB and test dollars, the purchase in it is a real one.
 * npm run report                 writes the document again from the evidence that is here; no network
 * The direct baseline runs last, in a process of its own. Your own address is replaced before anything is written.
 */
import { fork, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Timed } from './calls.ts';
import { render } from './render.ts';

const file = (f: string) => fileURLToPath(new URL(f, import.meta.url));
const evidence = (f: string) => file(`../../evidence/${f}`);
const DOCUMENTATION_ADDRESS = '203.0.113.7';

const run = (script: string, ...args: string[]) =>
  new Promise<void>((ok, bad) => {
    spawn(process.execPath, [file(script), ...args], { stdio: ['ignore', 'inherit', 'inherit'] }).on('exit', (code) => (code === 0 ? ok() : bad(new Error(`${script} ended with ${code}`))));
  });
interface Direct {
  ip: string;
  timed: Timed[];
  connections: string[];
}

const [book, key] = process.argv.slice(2).map((f) => resolve(process.env.INIT_CWD ?? '.', f));
if (book) {
  const temp = mkdtempSync(join(tmpdir(), 'farebox-'));
  try {
    // Six tunnels at most: these two together use five, the next one five.
    await Promise.all([run('./flows.ts', book, join(temp, 'flows.json'), ...(key ? [key] : [])), run('./planted.ts')]);
    await run('./client-run.ts', book);
    const flows = JSON.parse(readFileSync(join(temp, 'flows.json'), 'utf8')) as { echo: { service: string; viaMixnet: string } };
    const direct = await new Promise<Direct>((ok, bad) => {
      const child = fork(file('./baseline.ts'), [book, flows.echo.service]);
      child.on('message', (m) => ok(m as Direct));
      child.on('exit', (code) => code && bad(new Error(`baseline ended with ${code}`)));
    });
    if (!/^[\d.]+$|:/.test(direct.ip)) throw new Error('the echo service did not answer with an address');
    const out = {
      ...flows,
      echo: { ...flows.echo, direct: DOCUMENTATION_ADDRESS, different: direct.ip !== flows.echo.viaMixnet, note: 'The direct address is ours. It is replaced with an address reserved for documentation; the comparison was made with the real one.' },
      baseline: { timed: direct.timed, connections: direct.connections },
    };
    const text = JSON.stringify(out, null, 1) + '\n';
    if (text.includes(direct.ip)) throw new Error('our own address is in the output; nothing written');
    writeFileSync(evidence('routing-report.json'), text);
  } finally {
    rmSync(temp, { recursive: true });
  }
}
const { report, study } = render(evidence(''));
writeFileSync(file('../../docs/ROUTING-REPORT.md'), report);
writeFileSync(file('../../docs/LINKING-STUDY.md'), study);
console.log('docs/ROUTING-REPORT.md and docs/LINKING-STUDY.md written');
