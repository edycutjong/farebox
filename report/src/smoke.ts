/** Live check, about half a minute: two lanes come up on two exits, each reads BSC testnet, nothing goes around the mixnet. */
import { BypassCheck } from '@farebox/client/bypass';
import { Lane } from '@farebox/client/lane';

const NODE = 'https://bsc-testnet-dataseed.bnbchain.org';
const main = new BypassCheck('app'); // this process must open no socket at all

async function lane() {
  for (let attempt = 1; ; attempt++) {
    const l = new Lane();
    try {
      return { l, info: await l.ready, attempt };
    } catch (error) {
      l.close();
      if (attempt === 4) throw error;
    }
  }
}

const results = await Promise.all(
  [1, 2].map(async (n) => {
    const { l, info, attempt } = await lane();
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] });
    const res = await l.fetch(NODE, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    const { tunnelHosts, bypass } = await l.bypass();
    l.close();
    const block = Number((JSON.parse(res.body) as { result: string }).result);
    return { lane: n, attempt, exit: info.exitIp, setupMs: info.setupMs, readyMs: info.readyMs, block, ms: res.ms, tunnelHosts, bypass };
  }),
);
console.log(JSON.stringify({ lanes: results, mainProcessSockets: main.connections.length }, null, 2));
const pass = results.every((r) => r.block > 0 && r.bypass.length === 0) && main.connections.length === 0;
console.log(pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);
