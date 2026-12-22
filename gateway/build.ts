/** Writes `.vercel/output`: the static page and one function. `vercel deploy --prebuilt` uploads exactly this. */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}.vercel/output`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/functions/api.func`, { recursive: true });
cpSync(`${root}web/dist`, `${out}/static`, { recursive: true });

// The local test build talks to a local fork without the mixnet. It must never be uploaded.
const built = readdirSync(`${out}/static`, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const names = built.map((f) => `/${relative(`${out}/static`, join(f.parentPath, f.name))}`);
if (names.some((n) => n.endsWith('.js') && readFileSync(`${out}/static${n}`, 'utf8').includes('127.0.0.1:86'))) throw new Error('this is the local test build');

// The offline copy: the pages and what they need to run. The recorded logs are fetched only when somebody pulls the lever.
const cached = names.filter((n) => !n.includes('/node-log-') && !n.includes('/lane0-tags-') && !n.endsWith('.html') && !n.endsWith('.txt') && !n.includes('baseline'));
const version = createHash('sha256').update(names.sort().join()).update(readFileSync(`${out}/static/index.html`)).digest('hex').slice(0, 12);
const sw = readFileSync(`${root}web/sw.template.js`, 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(['/', '/counter', '/ride', '/report', ...cached.sort()]));
writeFileSync(`${out}/static/sw.js`, sw);
await build({
  entryPoints: [`${root}gateway/src/vercel.ts`],
  outfile: `${out}/functions/api.func/index.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['pg-native'],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
const functionConfig = { runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 120 };
writeFileSync(`${out}/functions/api.func/.vc-config.json`, JSON.stringify(functionConfig));
/** `wss:` has to stay open: gateway names come from the network at run time. No `'self'`: the page cannot call our host at all. */
const PAGE_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  'connect-src wss: https://validator.nymtech.net',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
const BASELINE_POLICY = PAGE_POLICY.replace('connect-src wss: https://validator.nymtech.net', 'connect-src https://api.ipify.org');
const headers = (policy: string) => ({ 'content-security-policy': policy, 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' });
const page = (name: string) => ({ src: `^/${name}$`, dest: `/${name}.html`, headers: headers(name === 'baseline' ? BASELINE_POLICY : PAGE_POLICY) });
const config = {
  version: 3,
  // The issuer's sweep for books nobody asked about, and the 7-day purge of the log.
  crons: [{ path: '/api/issue-sweep', schedule: '*/10 * * * *' }],
  routes: [
    { src: '^/api/(.*)$', dest: '/api?__path=$1' },
    { src: '^/sw\\.js$', headers: { 'content-security-policy': "default-src 'none'; connect-src 'self'", 'cache-control': 'no-cache' }, continue: true },
    { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable', ...headers(PAGE_POLICY) }, continue: true },
    { src: '^/$', headers: headers(PAGE_POLICY), continue: true },
    { src: '^/(index|counter|ride|report)\\.html$', headers: headers(PAGE_POLICY), continue: true },
    { src: '^/baseline\\.html$', headers: headers(BASELINE_POLICY), continue: true },
    ...['counter', 'ride', 'report', 'baseline'].map(page),
    { handle: 'filesystem' },
  ],
};
writeFileSync(`${out}/config.json`, JSON.stringify(config));
console.log('built', out);
