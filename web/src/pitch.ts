import './guard.ts';
import './pitch.css';
import { $, el } from './dom.ts';
import { play } from './lever.ts';
import { DIE, NS } from './paper.ts';
import { STOPS } from './recorded.ts';

/** Ten slides of 1920 x 1080, scaled to the window. One of them has steps: the lever, with the attacker running behind it. */
const root = document.documentElement;
const frames = [...document.querySelectorAll<HTMLElement>('.frame')];
const LEVER = frames.findIndex((f) => f.classList.contains('f-attack'));
const LAST = STOPS.length - 1;
let at = -1;
let step = LAST;
let run = 0;

function fit(): void {
  root.style.setProperty('--k', String(Math.min(root.clientWidth / 1920, $('#house').clientHeight / 1080)));
}

const stops = [...document.querySelectorAll<HTMLLIElement>('#levers li')];
async function pull(n: number): Promise<void> {
  step = n;
  const mine = ++run;
  stops.forEach((li, i) => {
    li.classList.toggle('now', i === n);
    li.classList.toggle('ahead', i > n);
  });
  $('#handle').style.setProperty('--at', String(n));
  $('#says').textContent = stops[n]!.dataset.says!;
  const found = await play(STOPS[n]!, $('#board'), $('#verdict'), () => mine === run, 'Trace 1 of 3, the node’s best, run in this tab just now. Solid line: right. Broken: wrong.');
  const { named, right } = stops[n]!.dataset;
  if (found && (found.pairs.length !== Number(named) || found.right !== Number(right))) $('#verdict').append(` The recorded result was ${named} lines, ${right} right.`);
}

// The strip on top is a book of ten tickets. Each one is punched when its slide has been shown.
const strip = frames.map((f, i) => {
  const a = el('a', { href: `#${i + 1}` });
  a.innerHTML = `<svg xmlns="${NS}" viewBox="-16 -16 32 32" aria-hidden="true"><circle r="13"/><path d="${DIE}" transform="rotate(45)"/></svg>`;
  a.append(f.dataset.name!);
  return a;
});
$('#book').append(...strip);

function go(n: number, back = false): void {
  n = Math.max(0, Math.min(frames.length - 1, n));
  if (n === at) return;
  frames.forEach((f, i) => f.classList.toggle('now', i === n));
  at = n;
  strip.forEach((a, i) => {
    a.classList.toggle('used', i <= n);
    if (i === n) a.setAttribute('aria-current', 'step');
    else a.removeAttribute('aria-current');
  });
  $('#floor').classList.toggle('on-dark', frames[n]!.classList.contains('dark'));
  $('#count').textContent = `${n + 1} / ${frames.length}`;
  $<HTMLButtonElement>('#back').disabled = n === 0;
  $<HTMLButtonElement>('#on').disabled = n === frames.length - 1;
  $('#say').replaceChildren(...[...frames[n]!.querySelector('.notes')!.children].map((p) => p.cloneNode(true)));
  history.replaceState(null, '', `#${n + 1}`);
  if (n === LEVER) void pull(back ? LAST : 0);
}
const on = () => (at === LEVER && step < LAST ? void pull(step + 1) : go(at + 1));
const back = () => (at === LEVER && step > 0 ? void pull(step - 1) : go(at - 1, true));
$('#on').addEventListener('click', on);
$('#back').addEventListener('click', back);
stops.forEach((li, i) => li.addEventListener('click', () => void pull(i)));

/** Esc lays all slides out side by side. A click or Enter picks one. */
function overview(show: boolean): void {
  root.classList.toggle('all', show);
  frames.forEach((f) => (show ? (f.tabIndex = 0) : f.removeAttribute('tabindex')));
  if (show) frames[at]!.focus();
  else fit();
}
frames.forEach((f, i) => {
  const pick = () => {
    if (!root.classList.contains('all')) return;
    overview(false);
    go(i);
  };
  f.addEventListener('click', pick);
  f.addEventListener('keydown', (e) => e.key === 'Enter' && pick());
});

const keys: Record<string, () => void> = {
  ArrowRight: on, PageDown: on, ' ': on, ArrowLeft: back, PageUp: back,
  Home: () => go(0), End: () => go(frames.length - 1),
  Escape: () => overview(!root.classList.contains('all')),
  p: () => { root.classList.toggle('notes-on'); fit(); },
  c: () => root.classList.toggle('contrast'),
  f: () => void (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()),
};
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const control = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement;
  if (e.key === ' ' && control) return;
  const does = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!does || (root.classList.contains('all') && e.key !== 'Escape')) return;
  e.preventDefault();
  does();
});

// Fingers: a swipe turns the slide.
let touched = 0;
addEventListener('touchstart', (e) => (touched = e.touches.length === 1 ? e.touches[0]!.clientX : 0), { passive: true });
addEventListener('touchend', (e) => {
  const moved = e.changedTouches[0]!.clientX - touched;
  if (touched && Math.abs(moved) > 45 && !root.classList.contains('all')) (moved < 0 ? on : back)();
  touched = 0;
}, { passive: true });

let idle = 0;
addEventListener('mousemove', () => {
  root.classList.remove('idle');
  clearTimeout(idle);
  idle = window.setTimeout(() => root.classList.add('idle'), 2000);
});

const wanted = () => Number(location.hash.slice(1)) - 1 || 0;
addEventListener('hashchange', () => {
  if (root.classList.contains('all')) overview(false);
  go(wanted());
});
addEventListener('resize', fit);
addEventListener('beforeprint', () => overview(false));
fit();
go(wanted());
// On paper and in the overview the lever slide shows its last stop.
if (at !== LEVER) void pull(LAST);
