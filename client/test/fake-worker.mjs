// Stands in for lane-worker.ts so the lane handle can be tested without the mixnet. Never used by the product.
const mode = process.env.FAKE_LANE;
if (mode === 'silent') setInterval(() => {}, 1000);
else if (mode === 'failed') process.send({ type: 'failed', reason: 'exit forwards nothing', ms: 1 });
else process.send({ type: 'ready', exitIp: '198.51.100.24', exitAddress: null, setupMs: 1, readyMs: 2 });
process.on('message', (m) => {
  if (m.url === 'die') process.exit(1);
  if (m.url === 'error') process.send({ type: 'error', id: m.id, reason: 'timeout', state: 'ready', ms: 1 });
  else if (m.url !== 'hang') process.send({ type: 'response', id: m.id, status: 200, body: m.url, ms: 1 });
});
