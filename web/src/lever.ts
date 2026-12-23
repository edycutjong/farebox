/** Four ways of asking, one attacker, the red pencil. Used by the front page and by the deck. */
import { el } from './dom.ts';
import { attack, scores, STOPS, type Named, type Stop } from './recorded.ts';

const NS = 'http://www.w3.org/2000/svg';
const pct = (n: number) => `${(n * 100).toFixed(1).replace('.0', '')}%`;
export const alwaysSay = scores.results.find((r) => r.mode === 'tickets-own-clock' && r.hour === 'busy')!.label ?? '';

/** The wallets as chips and every pair the node named as a pencil line. */
function draw(into: Element, { wallets, pairs, right }: Named): void {
  const grid = el('div', { class: 'wallets' }, ...wallets.map((w) => el('span', {}, w.slice(2, 7))));
  const board = el('div', { class: 'board' }, grid);
  into.replaceChildren(board);
  // Layout sizes, not sizes on the screen: the deck shows its slides scaled.
  const centre = wallets.map((_, i) => {
    const chip = grid.children[i] as HTMLElement;
    return [chip.offsetLeft + chip.offsetWidth / 2, chip.offsetTop + chip.offsetHeight / 2] as const;
  });
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'pencil');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${pairs.length} lines between ${wallets.length} wallets, ${right} of them right`);
  // Wrong lines first, so that the right ones lie on top.
  [...pairs].sort((a, b) => Number(a.right) - Number(b.right)).forEach((p, k) => {
    const [x1, y1] = centre[wallets.indexOf(p.a)]!;
    const [x2, y2] = centre[wallets.indexOf(p.b)]!;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', `M${x1},${y1 + 9}Q${(x1 + x2) / 2},${(y1 + y2) / 2 + 14 + ((k * 7) % 23)} ${x2},${y2 + 9}`);
    path.setAttribute('pathLength', '1');
    path.setAttribute('class', p.right ? 'right' : 'wrong');
    path.style.setProperty('--d', `${Math.min(k * 9, 900)}ms`);
    svg.append(path);
  });
  board.append(svg);
}

/** Runs the attacker in this tab and shows first what the node says, then the truth (`--truth` in the stylesheet). */
const NOTE = 'There were {n} to find. Trace 1 of 3, the node’s best, run here just now. Solid line: right. Broken: wrong. The table below adds up all three.';
export async function play(stop: Stop, board: Element, verdict: Element, current: () => boolean, note = NOTE): Promise<Named | undefined> {
  verdict.textContent = 'The node is reading its log…';
  const result = await attack(stop);
  if (!current()) return;
  draw(board, result);
  const guessing = pct(scores.results[0]!.regression.baseRate);
  verdict.replaceChildren(
    `The node named ${result.pairs.length} pairs. `,
    el('span', { class: 'truth' }, el('b', {}, `${result.right} were right`), `: ${pct(result.right / result.pairs.length)}, where guessing gets ${guessing}.`),
    el('span', { class: 'small truth' }, note.replace('{n}', String(result.truePairs))),
  );
  return result;
}

export function lever(): void {
  const range = document.querySelector<HTMLInputElement>('#stop')!;
  const labels = [...document.querySelectorAll<HTMLLIElement>('#stops li')];
  const [board, verdict, always] = ['#board', '#verdict', '#always'].map((s) => document.querySelector<HTMLElement>(s)!) as [HTMLElement, HTMLElement, HTMLElement];
  let run = 0;
  const select = () => {
    const i = Number(range.value);
    labels.forEach((l, k) => l.classList.toggle('now', k === i));
    range.setAttribute('aria-valuetext', labels[i]!.textContent!);
    document.querySelectorAll('#table tbody tr').forEach((tr) => tr.classList.toggle('now', (tr as HTMLElement).dataset.stop === STOPS[i]));
    always.hidden = STOPS[i] !== 'tickets-own-clock';
    always.textContent = alwaysSay;
  };
  const pull = () => {
    const mine = ++run;
    void play(STOPS[Number(range.value)]!, board, verdict, () => mine === run);
  };
  range.addEventListener('input', () => {
    select();
    if (board.childElementCount) pull();
  });
  labels.forEach((l, i) =>
    l.addEventListener('click', () => {
      range.value = String(i);
      range.dispatchEvent(new Event('input'));
    }),
  );
  document.querySelector('#pull')!.addEventListener('click', pull);
  select();
  // The first time the lever comes into view, the node shows what it can do.
  new IntersectionObserver((seen, watch) => {
    if (!seen.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    pull();
  }, { threshold: 0.6 }).observe(document.querySelector('.lever .track')!);
}
