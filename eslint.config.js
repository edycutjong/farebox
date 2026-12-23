import js from '@eslint/js';
import ts from 'typescript-eslint';

const code = '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}';
const network = ['net', 'http', 'https', 'http2', 'tls', 'dgram', 'dns', 'dns/promises', 'inspector', 'worker_threads'];
const processes = ['child_process', 'cluster', 'module', 'vm'];
const senders = ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest', 'RTCPeerConnection', 'WebTransport'];
const modules = (names) => names.flatMap((m) => [m, `node:${m}`]);

/** Fail closed by design: product code has no way to the network except a lane. */
const wall = ({ allow = [], dynamicImport = false } = {}) => ({
  'no-restricted-globals': ['error', ...senders, 'require', 'eval', 'Function', 'Reflect'],
  'no-restricted-properties': [
    'error',
    ...['globalThis', 'self', 'window', 'global'].flatMap((object) => senders.map((property) => ({ object, property }))),
    { property: 'sendBeacon' },
    { property: 'getBuiltinModule' },
    { property: 'createRequire' },
    { property: 'binding' },
    { property: 'mainModule' },
  ],
  'no-restricted-syntax': [
    'error',
    ...(dynamicImport ? [] : [{ selector: 'ImportExpression', message: 'Use a static import.' }]),
    // globalThis under another name would get around the property rule above.
    { selector: ':not(MemberExpression) > Identifier[name=/^(globalThis|self|window|global)$/]', message: 'Name the global you need.' },
  ],
  '@typescript-eslint/no-restricted-imports': [
    'error',
    {
      paths: [...modules([...network, ...processes].filter((m) => !allow.includes(m))), 'undici', 'ws', 'axios', 'node-fetch'].map(
        (name) => ({ name, allowTypeImports: true, message: 'Use a lane.' }),
      ).concat({
        // viem's own transports call the native fetch. Only `custom` over a lane is allowed.
        name: 'viem',
        importNames: ['http', 'webSocket', 'fallback', 'default'],
        message: 'Use custom() over a lane.',
      }),
    },
  ],
});

export default ts.config(
  { ignores: ['web/sw.template.js', '**/node_modules', '**/dist', '**/dist-test', '.vercel', 'contracts/{out,cache,broadcast}'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { languageOptions: { globals: { process: 'readonly', setInterval: 'readonly' } } },
  { files: ['client', 'report', 'web'].map((d) => `${d}/src/${code}`), rules: wall() },
  { files: ['client/src/lane.ts'], rules: wall({ allow: ['child_process'] }) },
  // These two listen on this machine; the second one also talks to the first through a socket file.
  { files: ['client/src/{endpoint,control}.ts'], rules: wall({ allow: ['http'] }) },
  // Runs on a local fork, and the direct half of the comparison. Not part of the client; nothing in client/ may import them.
  {
    files: ['report/src/{unchanged-apps,journey,fee-history,apps/viem-script,behind-firewall,bsc-nodes,live-books,report,loopback,baseline,fork-books,fork-buyer,web-e2e,web-live,browser-report,precompiles,linking/direct,planted,planted-worker,public-join,mcp-session}.ts'],
    rules: { 'no-restricted-globals': 'off', 'no-restricted-properties': 'off', 'no-restricted-syntax': 'off', '@typescript-eslint/no-restricted-imports': 'off' },
  },
  { files: ['report/src/linking/longlog.ts'], rules: wall({ allow: ['child_process'] }) },
  // Loads the attacker of whoever runs it.
  { files: ['report/src/linking/attack.ts'], rules: wall({ dynamicImport: true }) },
  // The page has no lane; its one way out is the tunnel in door.ts, which loads the Nym package when it is needed.
  { files: ['web/src/door.ts'], rules: wall({ dynamicImport: true }) },
  // The leak guard has to name what it replaces, and /baseline is the one page that shows the direct address, on a click.
  { files: ['web/src/{guard,baseline}.ts'], rules: { 'no-restricted-globals': 'off', 'no-restricted-properties': 'off', 'no-restricted-syntax': 'off' } },
  // Loads the Nym package only after the bypass check is on. It has no native fetch either.
  { files: ['client/src/lane-worker.ts'], rules: wall({ dynamicImport: true }) },
);
