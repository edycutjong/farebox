/**
 * One ticket, twenty requests at the same moment, against the live gateway and its real database. Exactly one may ride.
 * node report/src/double-spend.ts BOOKFILE     Goes directly: a tunnel sends one request at a time, which would make it too easy.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Books } from '@farebox/client/books';
import { CHAIN_ID, GATEWAY } from '@farebox/client/pinned';
import { gatewayRpc, rpcRequest } from '@farebox/client/wire';
import { direct } from './linking/direct.ts';

const store = new Books(process.argv[2]!);
const rounds = [];
for (let round = 0; round < 5; round++) {
  const ticket = store.spend();
  if (ticket === null) throw new Error('no tickets left');
  const answers = await Promise.all(Array.from({ length: 20 }, () => direct(gatewayRpc(GATEWAY, CHAIN_ID), rpcRequest([{ method: 'eth_blockNumber', params: [] }], { authorization: ticket }).init)));
  const later = await direct(gatewayRpc(GATEWAY, CHAIN_ID), rpcRequest([{ method: 'eth_blockNumber', params: [] }], { authorization: ticket }).init);
  const count: Record<string, number> = {};
  for (const a of answers) count[a.status] = (count[a.status] ?? 0) + 1;
  rounds.push({ sentAtOnce: 20, statuses: count, onceMoreAfterwards: later.status, says: later.body.slice(0, 120) });
}
const pass = rounds.every((r) => r.statuses[200] === 1 && r.statuses[409] === 19 && r.onceMoreAfterwards === 409);
writeFileSync(fileURLToPath(new URL('../../evidence/double-spend.json', import.meta.url)), JSON.stringify({ what: 'One ticket in 20 simultaneous requests, five times, live gateway and database. 200: it rode; 409: already used.', at: new Date().toISOString(), rounds, pass }, null, 1) + '\n');
console.log(JSON.stringify(rounds), pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);
