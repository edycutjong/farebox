import { expect, test } from 'vitest';
import { BOOKS, GATEWAY } from '../src/pinned.ts';
import { checkRecord } from '../src/record.ts';

const uri = (over: object = {}, books = `eip155:97:${BOOKS}`, endpoint = `${GATEWAY}/api/rpc`) =>
  `data:application/json;base64,${btoa(JSON.stringify({ name: 'farebox', services: [{ name: 'farebox-rpc', endpoint }], farebox: { books, chains: [97, 5611], open: true }, ...over }))}`;

test('a record that names the pinned contract and gateway is read', () => expect(checkRecord(uri())).toEqual({ name: 'farebox', chains: [97, 5611], open: true }));
test.each([
  ['another contract', uri({}, `eip155:97:0x${'11'.repeat(20)}`)],
  ['the same contract on another chain', uri({}, `eip155:56:${BOOKS}`)],
  ['another host', uri({}, undefined, 'https://farebox-bnb.vercel.app.evil.example/api/rpc')],
  ['another path', uri({}, undefined, `${GATEWAY}/api/rpc/marked`)],
  ['a query', uri({}, undefined, `${GATEWAY}/api/rpc?buyer=1`)],
  ['user info', uri({}, undefined, GATEWAY.replace('https://', 'https://x@') + '/api/rpc')],
  ['plain http', uri({}, undefined, GATEWAY.replace('https', 'http') + '/api/rpc')],
  ['two gateways', uri({ services: [1, 2].map(() => ({ name: 'farebox-rpc', endpoint: `${GATEWAY}/api/rpc` })) })],
  ['no gateway', uri({ services: [] })],
  ['a link instead of data', 'https://evil.example/record.json'],
])('refused: %s', (_, u) => expect(() => checkRecord(u)).toThrow());
