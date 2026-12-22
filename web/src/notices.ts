/** The pages never give an empty answer: what went wrong, in words, with a way on. */
import { el } from './dom.ts';

export function notice(title: string, text: string, ...acts: (Node | null)[]): HTMLElement {
  return el('div', { class: 'notice', role: 'status' }, el('h3', {}, title), el('p', {}, text), el('div', { class: 'acts' }, ...acts.filter((a): a is Node => a !== null)));
}
export const act = (href: string, text: string, style = '') => el('a', { class: `btn ${style}`, href }, text);
export function button(text: string, onClick: () => void, style = ''): HTMLButtonElement {
  const b = el('button', { class: `btn ${style}`, type: 'button' }, text);
  b.addEventListener('click', onClick);
  return b;
}
export const recorded = () => act('/#lever', 'Watch the recorded run', 'line');
export const mixnetDown = () =>
  notice('The mixnet did not answer.', 'No mixnet, no request: this attempt sent nothing to the node. A new attempt picks another way in.', button('Try again', () => location.reload()), recorded());
/** The exit died after something had left: say so, never "nothing was sent". */
export const lostAnswer = (what: string, ...acts: Node[]) => notice('The exit stopped answering.', what, ...acts, recorded());
