import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (name: string) => fileURLToPath(new URL(`./${name}.html`, import.meta.url));

interface Score { mode: string; hour: string; label: string | null; strongest: 'regression' | 'ratios'; regression: Count; ratios: Count }
interface Count { named: number; right: number; truePairs: number }

/** Without JavaScript the recorded run is still there, as words and numbers: written from the scores at build time. */
function recordedRun() {
  const { results } = JSON.parse(readFileSync(new URL('../evidence/linking/scores.json', import.meta.url), 'utf8')) as { results: Score[] };
  const stops = [['key-direct', 'API key, direct'], ['key-mixnet', 'API key, mixnet'], ['tickets-one-tunnel', 'Tickets, one tunnel'], ['tickets-own-clock', 'Tickets, own clock']] as const;
  const rows = stops.map(([mode, name]) => {
    const r = results.find((x) => x.mode === mode && x.hour === 'busy')!;
    const c = r[r.strongest];
    return `<tr><th scope="row">${name}</th><td>${c.named}</td><td>${c.right} of ${c.truePairs}</td></tr>`;
  });
  return `<p><strong>The recorded run, 22 Dec 2026.</strong> 24 test customers of ours, 48 wallets, through the real mixnet. An attacker frozen beforehand named pairs of wallets that share a customer. Guessing gets 3.7% right.</p><table><thead><tr><th scope="col">How they asked</th><th scope="col">Pairs named</th><th scope="col">Real pairs found</th></tr></thead><tbody>${rows.join('')}</tbody></table><p>With tickets and own clocks, 5 exits carried all 48 wallets, and the client never switched off.</p>`;
}

export default defineConfig({
  plugins: [{ name: 'recorded-run', transformIndexHtml: (html) => html.replace('<!--recorded-run-->', recordedRun) }],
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
