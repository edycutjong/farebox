/**
 * Getting a tunnel, in the open. A page holds one Nym client for as long as it lives, so another way in means loading the page
 * again. Up to three are tried; while one is slow, or when all are gone, a dated recorded run is on the screen.
 */
import { MixnetDown } from './ask.ts';
import { openTunnel, type OnStep, type Tunnel } from './door.ts';
import { el, sleep, type Steps } from './dom.ts';
import { mixnetDown, notice } from './notices.ts';
import { replay } from './replay.ts';
import { again, settled, tried } from './session.ts';

const WAYS = 3;
const SHOW_RECORDING_MS = 12_000;

/** `null` means no way in: the page has said so, and offers another attempt. */
export async function connect(steps: Steps, after: HTMLElement, onStep: OnStep): Promise<Tunnel | null> {
  const box = el('div', {});
  after.replaceChildren(box);
  // One recorded run however often it is asked for: appending the same element again only moves it.
  let run: Promise<HTMLElement> | null = null;
  const record = () => void (run ??= replay()).then((r) => box.append(r));
  const before = tried('tunnel');
  if (before > 0) {
    box.append(notice(`Trying another way in: ${before + 1} of ${WAYS}.`, 'The last one did not answer, so nothing went to the node through it.'));
    record();
  } else if (tried('dead-exit') > 0) {
    box.append(notice('Going on through another exit.', 'The last one stopped answering.'));
    record();
  }
  const slow = window.setTimeout(() => {
    box.prepend(el('p', { class: 'small' }, 'Still connecting. A way in that stays silent for about a minute is dropped and another is tried. Meanwhile:'));
    record();
  }, SHOW_RECORDING_MS);
  try {
    const tunnel = await openTunnel(onStep);
    settled('tunnel');
    box.remove();
    return tunnel;
  } catch (e) {
    if (!(e instanceof MixnetDown)) throw e;
    if (again('tunnel', WAYS - 1)) {
      steps.fail(`This way in did not answer (${e.message}). Trying another.`);
      await sleep(2500);
      location.reload();
      return new Promise(() => {});
    }
    settled('tunnel');
    steps.fail('no tunnel');
    box.replaceChildren(mixnetDown());
    record();
    return null;
  } finally {
    window.clearTimeout(slow);
  }
}
