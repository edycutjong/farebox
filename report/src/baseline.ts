/** The same questions without the mixnet, in a process of its own that runs last. Prints JSON; the direct address never leaves this file. */
import { Books } from '@farebox/client/books';
import { BypassCheck } from '@farebox/client/bypass';
import { gatewayRpc, rpcRequest } from '@farebox/client/wire';
import { CHAIN_ID, GATEWAY } from '@farebox/client/pinned';
import { askForGas, flows, time } from './calls.ts';

const [bookFile, echo] = process.argv.slice(2) as [string, string];
const check = new BypassCheck('baseline');
const ip = (await (await fetch(echo)).text()).trim();
const books = new Books(bookFile);
// The same test gas as the wallet of the mixnet half, so that both halves send transfers the node takes.
const gas = rpcRequest([askForGas], { authorization: books.spend()! });
if (gas.read(await (await fetch(gatewayRpc(GATEWAY, CHAIN_ID), gas.init)).text())[0]!.error) throw new Error('no test gas for the direct half');
await new Promise((r) => setTimeout(r, 6000));
const timed = await time(
  flows(books),
  async (url, init) => {
    const t = performance.now();
    const res = await fetch(url, init);
    return { status: res.status, body: await res.text(), ms: Math.round(performance.now() - t) };
  },
  async () => {},
);
const out = { ip, timed, connections: [...new Set(check.connections.map((c) => `${c.phase} ${c.host}:${c.port}`))] };
process.send?.(out);
if (!process.send) console.log(JSON.stringify({ ...out, ip: '203.0.113.7' }, null, 1));
setTimeout(() => process.exit(0), 200);
