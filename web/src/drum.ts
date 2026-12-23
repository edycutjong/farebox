/** Number drums, as in a streetcar's fare register: one wheel for each digit. */
import { el } from './dom.ts';

const digit = (c: string) => /\d/.test(c);

/** Turns the drums to `n`, written with its commas. `null` leaves the wheels blank, one for each digit of `shape`. */
export function drum(node: HTMLElement, n: string | null, shape = n ?? ''): void {
  if (node.querySelectorAll('s').length !== [...shape].filter(digit).length) {
    node.replaceChildren(
      el('span', { class: 'sr' }),
      ...[...shape].map((c) =>
        digit(c) ? el('span', {}, el('s', { 'aria-hidden': 'true' }, ...Array.from({ length: 10 }, (_, i) => el('i', {}, i)))) : el('span', { class: 'sep', 'aria-hidden': 'true' }, c),
      ),
    );
    // The wheels must have stood somewhere before they can roll.
    node.querySelectorAll('s').forEach((wheel) => wheel.style.setProperty('--d', '-1'));
    void node.offsetWidth;
  }
  node.querySelector('.sr')!.textContent = n ?? '';
  node.classList.toggle('blank', n === null);
  const digits = n === null ? null : [...n].filter(digit);
  node.querySelectorAll('s').forEach((wheel, i) => {
    wheel.style.setProperty('--i', String(i));
    wheel.style.setProperty('--d', digits?.[i] ?? '-1');
  });
}
