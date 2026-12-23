import { el } from './dom.ts';

type Cell = string | number | Node;
/** On a narrow screen each row becomes a card, with the column's name in front of each value (styles.css). */
export const table = (caption: string, head: string[], rows: Cell[][]) =>
  el(
    'div',
    { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': caption },
    el(
      'table',
      { role: 'table' },
      el('caption', {}, caption),
      el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, ...head.map((h) => el('th', { role: 'columnheader', scope: 'col' }, h)))),
      el('tbody', { role: 'rowgroup' }, ...rows.map((r) => el('tr', { role: 'row' }, ...r.map((c, i) => el('td', { role: 'cell', 'data-h': head[i]! }, c))))),
    ),
  );
