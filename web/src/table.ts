import { el } from './dom.ts';

type Cell = string | number | Node;
/** A table that scrolls sideways on its own when the screen is narrow. */
export const table = (caption: string, head: string[], rows: Cell[][]) =>
  el(
    'div',
    { class: 'scroll' },
    el(
      'table',
      {},
      el('caption', {}, caption),
      el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c))))),
    ),
  );
