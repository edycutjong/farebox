/** Writes `.vercel/output`: the static page and one function. `vercel deploy --prebuilt` uploads exactly this. */
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}.vercel/output`;
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/functions/api.func`, { recursive: true });
cpSync(`${root}web/dist`, `${out}/static`, { recursive: true });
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
const config = { runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 120 };
writeFileSync(`${out}/functions/api.func/.vc-config.json`, JSON.stringify(config));
writeFileSync(`${out}/config.json`, JSON.stringify({ version: 3, routes: [{ src: '^/api/(.*)$', dest: '/api?__path=$1' }, { handle: 'filesystem' }] }));
console.log('built', out);
