import { afterEach, expect, test, vi } from 'vitest';
import { forward } from '../src/nodes.ts';

afterEach(() => vi.unstubAllGlobals());

test('a read the node could not answer yet is asked once more, alone; a transaction never is', async () => {
  const sent: { method: string }[][] = [];
  vi.stubGlobal('fetch', async (_: string, init: { body: string }) => {
    const calls = JSON.parse(init.body) as { id: number; method: string }[];
    sent.push(calls);
    const early = sent.length === 1;
    return Response.json(calls.map((c) => ({ jsonrpc: '2.0', id: c.id, ...(early && c.method !== 'eth_blockNumber' ? { error: { code: -32000, message: 'missing trie node abc' } } : { result: '0x7' }) })));
  });
  const answers = await forward(97, [
    { id: 'a', method: 'eth_blockNumber', params: [] },
    { id: 'b', method: 'eth_getBalance', params: ['0x1', 'latest'] },
    { id: 'c', method: 'eth_sendRawTransaction', params: ['0x2'] },
  ]);
  expect(sent.map((s) => s.map((c) => c.method))).toEqual([['eth_blockNumber', 'eth_getBalance', 'eth_sendRawTransaction'], ['eth_getBalance']]);
  expect(answers.map((a) => [a.id, a.result ?? a.error?.message])).toEqual([['a', '0x7'], ['b', '0x7'], ['c', 'missing trie node abc']]);
});
