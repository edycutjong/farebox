/** The first live ride: one JSON-RPC request, one blind ticket, through the mixnet to the gateway and a real BSC testnet node. */
import { Books } from '@farebox/client/books';
import { BypassCheck } from '@farebox/client/bypass';
import { systemRandom } from '@farebox/client/clock';
import { Farebox } from '@farebox/client/farebox';
import { Lane } from '@farebox/client/lane';
import { Lanes } from '@farebox/client/lanes';
import { GATEWAY, PUBLIC_NODES } from '@farebox/client/pinned';
import { Rules } from '@farebox/client/rules';

const [path] = process.argv.slice(2);
if (!path) throw new Error('usage: first-ride.ts BOOKFILE');
const main = new BypassCheck('app');
const lanes = new Lanes({ spawn: () => new Lane(), random: systemRandom, onEvent: (e) => console.log(JSON.stringify(e)) });
const rules = new Rules({ declared: ['0x1111111111111111111111111111111111111111'], chain: 97, now: Date.now, recover: async () => '0x' });
const farebox = new Farebox({ chain: 97, gateway: GATEWAY, publicNode: PUBLIC_NODES[0], rules, lanes, books: new Books(path), now: Date.now, random: systemRandom });
for (let i = 0; i < 3; i++) {
  const t = performance.now();
  const a = await farebox.answer([{ id: 1, method: 'eth_getBalance', params: ['0x1111111111111111111111111111111111111111', `latest`] }, { id: 2, method: 'eth_blockNumber', params: [] }]);
  console.log(Math.round(performance.now() - t), JSON.stringify(a));
  await new Promise((r) => setTimeout(r, 10_500));
}
console.log(JSON.stringify({ mainSockets: main.connections.length, bypass: (await lanes.bypassNow()).map((b) => [b.tunnelHosts, b.bypass]) }));
lanes.closeAll();
process.exit(0);
