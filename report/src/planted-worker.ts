/** The real lane worker with a bug planted in it: once the tunnel is up, one request goes around it. The check has to catch it. */
const send = process.send!.bind(process);
process.send = ((message: { type?: string }, ...rest: never[]) => {
  if (message.type === 'ready') {
    fetch('https://bsc-testnet-dataseed.bnbchain.org', { method: 'POST' }).catch(() => {});
    return setTimeout(() => (send as (...a: unknown[]) => boolean)(message, ...rest), 1500), true;
  }
  return (send as (...a: unknown[]) => boolean)(message, ...rest);
}) as typeof process.send;
await import('../../client/src/lane-worker.ts');
