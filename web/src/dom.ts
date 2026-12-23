/** Small helpers. Text from outside only ever goes in through textContent. */
import { EXPLORER } from './config.ts';
type Child = Node | string | number | null | undefined | false;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const c of children) if (c !== null && c !== undefined && c !== false) node.append(typeof c === 'number' ? String(c) : c);
  return node;
}
export const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
export { short } from './paper.ts';
export const link = (href: string, text: string) => el('a', { href, target: '_blank', rel: 'noreferrer noopener' }, text);
/** The explorer is an ordinary web page: following the link leaves from the visitor's own address, so it says so. */
export const explorer = (tx: string, text: string) => link(`${EXPLORER}/tx/${tx}`, `${text} (opens outside the mixnet)`);
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Lets the browser paint between pieces of curve work. */
export const breathe = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** A printed list that fills in: each line gets its seconds when it finishes. Announced politely. */
export class Steps {
  readonly list = el('ol', { class: 'steps', 'aria-live': 'polite' });
  /** Told about the step that runs, every half second: its label and its seconds. */
  tick: (label: string, seconds: string) => void = () => {};
  readonly #rows = new Map<string, { li: HTMLLIElement; time: HTMLSpanElement; note: HTMLSpanElement; from: number; timer: number }>();
  constructor(labels: Record<string, string>) {
    this.add(labels);
  }
  add(labels: Record<string, string>): void {
    for (const [key, label] of Object.entries(labels)) {
      const time = el('span', { class: 'time' });
      const note = el('span', { class: 'note' });
      const li = el('li', { 'data-state': 'wait' }, el('span', { class: 'label' }, label), time, note);
      this.list.append(li);
      this.#rows.set(key, { li, time, note, from: 0, timer: 0 });
    }
  }
  /** Takes lines off the list that are not going to happen. */
  drop(keys: string[]): void {
    for (const key of keys) {
      const r = this.#rows.get(key);
      window.clearInterval(r?.timer);
      r?.li.remove();
      this.#rows.delete(key);
    }
  }
  run(key: string): void {
    const r = this.#rows.get(key)!;
    if (r.li.dataset.state === 'run') return;
    r.li.dataset.state = 'run';
    r.from = performance.now();
    const label = r.li.querySelector('.label')!.textContent!;
    const show = () => {
      r.time.textContent = `${((performance.now() - r.from) / 1000).toFixed(0)} s`;
      this.tick(label, r.time.textContent);
    };
    r.timer = window.setInterval(show, 500);
    show();
  }
  done(key: string, note?: Child): void {
    const r = this.#rows.get(key)!;
    window.clearInterval(r.timer);
    if (r.li.dataset.state === 'run') r.time.textContent = `${((performance.now() - r.from) / 1000).toFixed(1)} s`;
    r.li.dataset.state = 'done';
    if (note !== undefined && note !== null && note !== false) r.note.replaceChildren(typeof note === 'number' ? String(note) : note);
  }
  fail(why: string): void {
    for (const r of this.#rows.values())
      if (r.li.dataset.state === 'run') {
        window.clearInterval(r.timer);
        r.li.dataset.state = 'fail';
        r.note.textContent = why;
      }
  }
}
