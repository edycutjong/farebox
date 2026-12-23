import './guard.ts';
import './home.css';
import { $, el } from './dom.ts';
import { lever } from './lever.ts';
import { machine } from './machine.ts';

/** Takes a copy of the site for the counter and the bus. The browser still asks our host for `sw.js` when one of them opens. */
$('#take').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('#take');
  button.disabled = true;
  button.textContent = 'Packing the bus…';
  if ('serviceWorker' in navigator) {
    await Promise.race([
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then(() => navigator.serviceWorker.ready)
        .catch(() => null),
      new Promise((r) => setTimeout(r, 8000)),
    ]);
  }
  for (const k of Object.keys(sessionStorage)) if (k.startsWith('farebox.')) sessionStorage.removeItem(k);
  location.assign('/counter');
});

const moving = !matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Once, when enough of it is on the screen. */
const whenSeen = (node: Element, threshold: number, then: () => void) =>
  new IntersectionObserver((seen, watch) => {
    if (!seen.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    then();
  }, { threshold }).observe(node);

/** Number drums, as in a streetcar's fare register. They hold the right number from the start; winding them back is the show. */
function drums(): void {
  const all = document.querySelectorAll<HTMLElement>('.drum');
  all.forEach((drum) => {
    const digits = [...drum.dataset.n!];
    drum.replaceChildren(
      el('span', { class: 'sr' }, drum.dataset.n!),
      ...digits.map((c) => {
        if (!/\d/.test(c)) return el('span', { class: 'sep', 'aria-hidden': 'true' }, c);
        const wheel = el('s', { 'aria-hidden': 'true' }, ...Array.from({ length: 10 }, (_, i) => el('i', {}, i)));
        wheel.style.setProperty('--d', c);
        return el('span', {}, wheel);
      }),
    );
    if (!moving) return;
    drum.classList.add('wound');
    whenSeen(drum, 0.6, () => drum.classList.remove('wound'));
  });
}

/** Each stop of the line uncovers what it can read, one after the other. */
function line(): void {
  const stops = $('.stops');
  if (moving) whenSeen(stops, 0.45, () => stops.classList.add('play'));
}

function terminal(): void {
  const term = $('#term');
  term.querySelectorAll<HTMLElement>('.l').forEach((l, i) => l.style.setProperty('--i', String(i)));
  if (moving) whenSeen(term, 0.4, () => term.classList.add('typing'));
}

machine();
lever();
drums();
line();
terminal();
