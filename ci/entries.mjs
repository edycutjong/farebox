/* global fetch, console */
// Before the firewall closes: Nym's API address and a few entry gateways that offer WebSocket over TLS. One "key host port address" per line.
import { lookup } from 'node:dns/promises';
const API = 'validator.nymtech.net';
const { address } = await lookup(API, { family: 4 });
console.log(`api ${API} 443 ${address}`);
const nodes = [];
for (let page = 0; ; page++) {
  const r = await (await fetch(`https://${API}/api/v1/nym-nodes/described?page=${page}&per_page=500`)).json();
  nodes.push(...r.data);
  if (nodes.length >= r.pagination.total || r.data.length === 0) break;
}
const usable = nodes
  .map((n) => ({ key: n.description.host_information.keys.ed25519, host: n.description.host_information.hostname, port: n.description.mixnet_websockets?.wss_port, ip: n.description.host_information.ip_address.find((a) => a.includes('.')), entry: n.description.declared_role.entry }))
  .filter((n) => n.entry && n.host && n.port && n.ip)
  .sort(() => Math.random() - 0.5);
let found = 0;
for (const n of usable) {
  if (found === 5) break;
  try {
    if ((await lookup(n.host, { family: 4 })).address !== n.ip) continue;
    console.log(`${n.key} ${n.host} ${n.port} ${n.ip}`);
    found++;
  } catch {
    // a name that does not resolve; the next one
  }
}
