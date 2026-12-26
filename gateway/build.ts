/** Writes `.vercel/output`: the static page and one function. `vercel deploy --prebuilt` uploads exactly this. */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { BASELINE_POLICY, DRAWING_POLICY, PAGE_POLICY } from './policy.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}.vercel/output`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/functions/api.func`, { recursive: true });
cpSync(`${root}web/dist`, `${out}/static`, { recursive: true });

// The local test build talks to a local fork without the mixnet. It must never be uploaded.
const built = readdirSync(`${out}/static`, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const names = built.map((f) => `/${relative(`${out}/static`, join(f.parentPath, f.name))}`);
if (names.some((n) => n.endsWith('.js') && readFileSync(`${out}/static${n}`, 'utf8').includes('127.0.0.1:86'))) throw new Error('this is the local test build');

// The architecture page of docs/, opened from the picture in the README. Its links to the code point into the repository there, and to GitHub here.
const drawing = readFileSync(`${root}docs/architecture.html`, 'utf8')
  .replaceAll('href="../', 'href="https://github.com/edycutjong/farebox/blob/main/')
  .replace(/href="(?=[A-Z-]+\.md)/g, 'href="https://github.com/edycutjong/farebox/blob/main/docs/');
if (/<script/i.test(drawing)) throw new Error('the architecture page has a script now: its policy allows none');
writeFileSync(`${out}/static/architecture.html`, drawing);

// The offline copy: the pages and what they need to run. Of the recorded logs only the one the ride page works with: fetched there, it
// would show our web host the visitor's own address in the middle of a ride. The others are fetched when somebody pulls the lever at home.
const atHome = (n: string) => /\/(node-log|lane0-tags)-/.test(n) && !n.includes('-tickets-own-clock-');
const cached = names.filter((n) => !atHome(n) && !n.endsWith('.html') && !n.endsWith('.txt') && !n.includes('baseline'));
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
const headers = (policy: string) => ({ 'content-security-policy': policy, 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' });
const page = (name: string) => ({ src: `^/${name}$`, dest: `/${name}.html`, headers: headers(name === 'baseline' ? BASELINE_POLICY : name === 'architecture' ? DRAWING_POLICY : PAGE_POLICY) });
const config = {
  version: 3,
  // The issuer's sweep for books nobody asked about, and the 7-day purge of the log.
  crons: [{ path: '/api/issue-sweep', schedule: '*/10 * * * *' }],
  routes: [
    { src: '^/api/(.*)$', dest: '/api?__path=$1' },
    // An hour in the browser's own cache: opening the counter and the bus after the first click then asks nobody (web/src/home.ts).
    { src: '^/sw\\.js$', headers: { 'content-security-policy': "default-src 'none'; connect-src 'self'", 'cache-control': 'public, max-age=3600' }, continue: true },
    { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable', ...headers(PAGE_POLICY) }, continue: true },
    { src: '^/$', headers: headers(PAGE_POLICY), continue: true },
    { src: '^/(index|counter|ride|report|pitch)\\.html$', headers: headers(PAGE_POLICY), continue: true },
    { src: '^/baseline\\.html$', headers: headers(BASELINE_POLICY), continue: true },
    { src: '^/architecture\\.html$', headers: headers(DRAWING_POLICY), continue: true },
    ...['counter', 'ride', 'report', 'pitch', 'baseline', 'architecture'].map(page),
    { handle: 'filesystem' },
  ],
};
writeFileSync(`${out}/config.json`, JSON.stringify(config));
console.log('built', out);
