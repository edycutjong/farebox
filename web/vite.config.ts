import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (name: string) => fileURLToPath(new URL(`./${name}.html`, import.meta.url));

export default defineConfig({
  build: {
    // The local test build goes elsewhere, so that it can never be uploaded by mistake.
    outDir: process.env.VITE_DIRECT ? 'dist-test' : 'dist',
    target: 'es2022',
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 20_000,
    rollupOptions: { input: { index: page('index'), counter: page('counter'), ride: page('ride'), report: page('report'), baseline: page('baseline') } },
  },
  server: { fs: { allow: ['..'] } },
});
