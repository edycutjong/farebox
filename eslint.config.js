import js from '@eslint/js';
import ts from 'typescript-eslint';

const network = ['net', 'http', 'https', 'http2', 'tls', 'dgram', 'dns'].flatMap((m) => [m, `node:${m}`]);

export default ts.config(
  { ignores: ['**/node_modules', '**/dist', 'contracts/{out,cache,broadcast}'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { languageOptions: { globals: { process: 'readonly', setInterval: 'readonly' } } },
  {
    // Fail closed by design: only the lane worker may reach the network, and only through mixFetch.
    files: ['client/src/**/*.ts', 'report/src/**/*.ts'],
    ignores: ['client/src/lane-worker.ts', 'report/src/baseline.ts'],
    rules: {
      'no-restricted-globals': ['error', 'fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest'],
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { paths: [...network, 'undici'].map((name) => ({ name, allowTypeImports: true, message: 'Use a lane.' })) },
      ],
    },
  },
  {
    files: ['client/src/lane-worker.ts'],
    rules: { 'no-restricted-globals': ['error', 'fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest'] },
  },
);
