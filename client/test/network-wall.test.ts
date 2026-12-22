/** The lint wall is part of the fail-closed design, so it has tests of its own. */
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

const eslint = new ESLint({ cwd: new URL('../..', import.meta.url).pathname });
async function rules(code: string, file = 'client/src/probe.ts') {
  const [r] = await eslint.lintText(code, { filePath: file });
  return r!.messages.map((m) => m.ruleId).filter((id) => id?.includes('restricted'));
}

test.each([
  `await fetch('https://x');`,
  `await globalThis.fetch('https://x');`,
  `new self.WebSocket('wss://x');`,
  `navigator.sendBeacon('https://x');`,
  `import net from 'node:net'; net.connect(1);`,
  `import https from 'https'; https.get('https://x');`,
  `import { resolve } from 'node:dns/promises'; await resolve('x');`,
  `import { exec } from 'node:child_process'; exec('curl x');`,
  `import { Worker } from 'node:worker_threads'; new Worker('x');`,
  `const n = await import('node:net'); n.connect(1);`,
  `process.getBuiltinModule('node:net').connect(1);`,
  `import { http } from 'viem'; http('https://x');`,
  `import { webSocket as w } from 'viem'; w('wss://x');`,
  `import * as v from 'viem'; v.http('https://x');`,
  `import { createRequire as c } from 'node:module'; c('/')('node:net');`,
  `const g = globalThis; g.fetch('https://x');`,
  `Reflect.get(globalThis, 'fetch')('https://x');`,
  `new Function('return fetch')()('https://x');`,
  `import { fetch as f } from 'undici'; await f('https://x');`,
])('refuses %s', async (code) => {
  expect(await rules(code)).not.toEqual([]);
  expect(await rules(code, 'web/src/probe.ts')).not.toEqual([]);
  expect(await rules(code, 'report/src/probe.mts')).not.toEqual([]);
});

test('the lane worker has no native fetch either, and types may be imported', async () => {
  expect(await rules(`await fetch('https://x');`, 'client/src/lane-worker.ts')).not.toEqual([]);
  expect(await rules(`import { custom } from 'viem'; custom({ request: async () => null });`)).toEqual([]);
  expect(await rules(`import type { Socket } from 'node:net'; export type S = Socket;`)).toEqual([]);
});
