import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { facts } from './facts.ts';
import { riders, slots } from './static.ts';

const PAGES = ['index', 'counter', 'ride', 'report', 'baseline', 'pitch'];

/** Fills the pages from the evidence: `<!--name-->` with a drawn part, `{{name}}` with a number. An unknown name stops the build. */
const fromEvidence = (): Plugin => {
  const known = facts();
  return {
    name: 'from-evidence',
    resolveId: (id) => (id === 'virtual:riders' ? '\0riders' : undefined),
    load: (id) => (id === '\0riders' ? `export default ${JSON.stringify(riders)}` : undefined),
    transformIndexHtml: {
      order: 'pre',
      handler: (html, { filename }) => {
        const page = filename.replace(/^.*\/|\.html$/g, '');
        const filled = html.replace(/<!--([a-z-]+)-->/g, (_, name: string) => {
          if (!slots[name]) throw new Error(`${page}: no part called ${name}`);
          return slots[name](page);
        });
        return filled.replace(/\{\{([\w.]+)\}\}/g, (_, name: string) => {
          if (known[name] === undefined) throw new Error(`${page}: no fact called ${name}`);
          return known[name];
        });
      },
    },
  };
};

export default defineConfig({
  plugins: [fromEvidence()],
  build: {
    // The local test build goes elsewhere, so that it can never be uploaded by mistake.
    outDir: process.env.VITE_DIRECT ? 'dist-test' : 'dist',
    target: 'es2022',
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 20_000,
    rollupOptions: { input: Object.fromEntries(PAGES.map((name) => [name, fileURLToPath(new URL(`./${name}.html`, import.meta.url))])) },
  },
  server: { fs: { allow: ['..'] } },
});
