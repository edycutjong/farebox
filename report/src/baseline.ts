/** The same questions without the mixnet, in a process of its own that runs last. Prints JSON; the direct address never leaves this file. */
import { Books } from '@farebox/client/books';
import { BypassCheck } from '@farebox/client/bypass';
import { flows, time } from './calls.ts';

const [bookFile, echo] = process.argv.slice(2) as [string, string];
const check = new BypassCheck('baseline');
const ip = (await (await fetch(echo)).text()).trim();
const timed = await time(
  flows(new Books(bookFile)),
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
