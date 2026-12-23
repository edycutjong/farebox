/** "Try to go around the mixnet": two direct requests planted on purpose. One runs into our own guard, the other goes past it and has to be stopped by the browser. */
import { PUBLIC_NODES } from '@farebox/client/pinned';
import { sleep } from './dom.ts';
import { attempts, untouched } from './guard.ts';

export interface Planted {
  guard: string;
  policy: string | null;
  leaked: boolean;
}
export async function plant(say: (text: string) => void): Promise<Planted> {
  const result: Planted = { guard: '', policy: null, leaked: false };
  try {
    // eslint-disable-next-line no-restricted-globals -- planted on purpose, to show the guard stopping it
    new WebSocket('wss://example.invalid');
  } catch (e) {
    result.guard = `${(e as Error).message}. Recorded attempts: ${attempts.join(', ')}.`;
    say(result.guard);
  }
  document.addEventListener('securitypolicyviolation', (e) => {
    result.policy = `The browser refused it: its security policy (${e.effectiveDirective}) blocked a direct request to ${e.blockedURI}.`;
    say(result.policy);
  }, { once: true });
  // A question to a BSC node, as a careless library would send it, past our own guard on purpose.
  const left = await untouched.fetch(PUBLIC_NODES[0], { method: 'POST', cache: 'no-store' }).then(
    () => true,
    () => false,
  );
  await sleep(150); // the browser reports the violation a moment after it refuses
  result.leaked = left || result.policy === null;
  say(left ? 'LEAK: that request left this tab outside the mixnet.' : result.policy ? 'Nothing left this tab.' : 'It failed, but not by the security policy: it may have left this tab.');
  return result;
}
