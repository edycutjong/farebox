import './guard.ts';
import './home.css';
import { $ } from './dom.ts';
import { drum } from './drum.ts';
import { lever } from './lever.ts';
import { machine } from './machine.ts';

/**
 * Takes a copy of the site for the counter and the bus, so that our web host does not hear from the visitor's own address when they
 * open. By itself a browser asks for `sw.js` again at every page open. With `updateViaCache: 'all'` it may use its own copy, which our
 * host says is good for an hour (gateway/build.ts).
 */
$('#take').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('#take');
  button.disabled = true;
  button.textContent = 'Packing the bus…';
  if ('serviceWorker' in navigator) {
    await Promise.race([
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'all' })
        // A visitor who comes back after the hour gets the new version here, on the front page, and not in the middle of a ride.
        .then((r) => r.update())
        .then(() => navigator.serviceWorker.ready)
        .catch(() => null),
      new Promise((r) => setTimeout(r, 8000)),
    ]);
  }
  for (const k of Object.keys(sessionStorage)) if (k.startsWith('farebox.')) sessionStorage.removeItem(k);
  location.assign('/counter');
});

// On a phone the recorded run is a screen and a half of small print: it opens on demand there. Without JavaScript it stays open.
if (matchMedia('(max-width: 700px)').matches) $<HTMLDetailsElement>('#termbox').open = false;
const moving = !matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Once, when enough of it is on the screen. */
const whenSeen = (node: Element, threshold: number, then: () => void) =>
  new IntersectionObserver((seen, watch) => {
    if (!seen.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    then();
  }, { threshold }).observe(node);

/** The drums hold the right number from the start; winding them back is the show. */
function drums(): void {
  document.querySelectorAll<HTMLElement>('.drum').forEach((node) => {
    drum(node, node.dataset.n!);
    if (!moving) return;
    node.classList.add('wound');
    whenSeen(node, 0.6, () => node.classList.remove('wound'));
  });
}

/** Each stop of the line uncovers what it can read, one after the other. */
function line(): void {
  const stops = $('.stops');
  if (moving) whenSeen(stops, 0.45, () => stops.classList.add('play'));
}

machine();
lever();
drums();
line();
