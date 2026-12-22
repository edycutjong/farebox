/** A door to this machine only, for runs on a local fork. It refuses every other host, so it can never replace a lane. */
import type { Door } from '@farebox/client/chain';

export const loopback: Door = {
  async fetch(url, init) {
    if (new URL(url).hostname !== '127.0.0.1') throw new Error('loopback only');
    const t = performance.now();
    const res = await fetch(url, init);
    return { status: res.status, body: await res.text(), ms: Math.round(performance.now() - t) };
  },
};
