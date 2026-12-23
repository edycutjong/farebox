import './guard.ts';
import './styles.css';
import { $, el, short } from './dom.ts';
import { log, truth, attack, scores, STOPS } from './recorded.ts';
import longlog from '../../evidence/linking/longlog.json' with { type: 'json' };
import { opened, stub } from './slip.ts';

const NS = 'http://www.w3.org/2000/svg';
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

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

/** Each record starts to fill when it comes into view, not before. */
const watch = new IntersectionObserver((seen) => seen.forEach((e) => e.isIntersecting && (e.target.classList.add('seen'), watch.unobserve(e.target))), { threshold: 0.3 });
document.querySelectorAll('#how .side').forEach((side) => watch.observe(side));

/** The two records side by side, both cut from the recorded logs. */
async function sideBySide(): Promise<void> {
  const who = await truth();
  const keyed = await log('key-mixnet');
  const wallet = (calls: unknown) => {
    const text = JSON.stringify(calls).toLowerCase();
    for (const w of who.keys()) if (text.includes(w.slice(2))) return w;
    return null;
  };
  const byKey = new Map<string, { w: string; method: string; t: number }[]>();
  for (const r of keyed.rows) {
    const w = wallet(r.calls);
    if (!w || !r.api_key) continue;
    byKey.set(r.api_key, [...(byKey.get(r.api_key) ?? []), { w, method: r.method, t: r.t_ms }]);
  }
  const [key, rows] = [...byKey].find(([, list]) => new Set(list.map((x) => x.w)).size === 4) ?? [...byKey][0]!;
  const start = keyed.rows[0]!.t_ms;
  const distinct = [...new Set(rows.map((r) => r.w))];
  const shown = [...distinct.map((w) => rows.find((r) => r.w === w)!), ...distinct.map((w) => rows.filter((r) => r.w === w).at(-1)!)].sort((a, b) => a.t - b.t);
  const at = (t: number) => `+${((t - start) / 1000).toFixed(1)} s`;
  $('#card').replaceChildren(
    el('header', {}, el('b', {}, 'ONE CUSTOMER'), el('span', {}, el('b', {}, `${distinct.length} wallets`), `${key.slice(0, 10)}…`)),
    el('ul', {}, ...shown.map((r) => el('li', {}, el('span', {}, at(r.t)), el('strong', {}, short(r.w)), el('span', {}, r.method.split('+')[0]!)))),
  );
  const pencil = document.createElementNS(NS, 'svg');
  pencil.setAttribute('viewBox', '0 0 30 330');
  pencil.setAttribute('preserveAspectRatio', 'none');
  pencil.setAttribute('aria-hidden', 'true');
  pencil.innerHTML = '<path d="M22 8C2 26 3 96 5 164S6 300 22 318M7 50c8 2 11 1 17 0M5 130c7 2 12 1 19 0M5 210c7 2 12 1 19 0M8 290c5 1 9 1 16-1" fill="none" stroke="#B3231B" stroke-width="4.2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
  $('#card').append(pencil);
  $('#card').querySelectorAll<HTMLElement>('li').forEach((li, i) => li.style.setProperty('--i', String(i)));

  const ticketed = await log('tickets-own-clock');
  const stubs: SVGSVGElement[] = [];
  const serials: string[] = [];
  for (const r of ticketed.rows) {
    const w = wallet(r.calls);
    if (!w || !r.ticket_serial || stubs.length >= 24) continue;
    serials.push(r.ticket_serial);
    stubs.push(stub({ serial: r.ticket_serial, wallet: short(w), method: r.method.split('+')[0]! }));
  }
  stubs.forEach((s, i) => {
    const row = Math.floor(i / 4);
    // A heap, not a grid: three numbers from the stub's own serial, so it falls the same way every time.
    const [x, y, turn] = [0, 2, 4].map((k) => parseInt(serials[i]!.slice(k, k + 2), 16) / 255 - 0.5) as [number, number, number];
    s.style.left = `${(i % 4) * 21 + x * 17 + (row % 2) * 6 - 1}%`;
    s.style.bottom = `${row * 46 - 34 + y * 44}px`;
    s.style.rotate = `${(turn * (row > 3 ? 22 : 44)).toFixed(1)}deg`;
    s.style.animationDelay = `${i * 55}ms`;
  });
  $('#hopper').replaceChildren(...stubs);
  const paid = ticketed.rows.filter((r) => r.ticket_serial).length;
  $('#hopper-count').textContent = `${stubs.length} of the ${paid} paid rows of one recorded run. No row names a customer.`;

  const first = ticketed.rows.find((r) => r.ticket_serial)!.ticket_serial!;
  $('#hero-slip').replaceChildren(opened({ serial: first }));
}

/** The lever: four ways of asking, the same attacker, the red pencil. */
function lever(): void {
  const range = $<HTMLInputElement>('#stop');
  const labels = [...document.querySelectorAll<HTMLLIElement>('#stops li')];
  let run = 0;
  const select = () => {
    const i = Number(range.value);
    labels.forEach((l, k) => l.classList.toggle('now', k === i));
    range.setAttribute('aria-valuetext', labels[i]!.textContent!);
    document.querySelectorAll('#table tbody tr').forEach((tr) => tr.classList.toggle('now', (tr as HTMLElement).dataset.stop === STOPS[i]));
    $('#always').hidden = STOPS[i] !== 'tickets-own-clock';
    $('#always').textContent = scores.results.find((r) => r.mode === 'tickets-own-clock' && r.hour === 'busy')!.label ?? '';
  };
  const pull = async () => {
    const mine = ++run;
    const stop = STOPS[Number(range.value)]!;
    $('#verdict').textContent = 'The node is reading its log…';
    const result = await attack(stop);
    if (mine !== run) return;
    const n = result.wallets.length;
    const grid = el('div', { class: 'wallets' }, ...result.wallets.map((w) => el('span', {}, w.slice(2, 7))));
    const board = el('div', { class: 'board' }, grid);
    $('#board').replaceChildren(board);
    const box = board.getBoundingClientRect();
    const centre = result.wallets.map((_, i) => {
      const r = grid.children[i]!.getBoundingClientRect();
      return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2] as const;
    });
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'pencil');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${result.pairs.length} lines between ${n} wallets, ${result.right} of them right`);
    // Wrong lines first, so that the right ones lie on top.
    [...result.pairs].sort((a, b) => Number(a.right) - Number(b.right)).forEach((p, k) => {
      const [x1, y1] = centre[result.wallets.indexOf(p.a)]!;
      const [x2, y2] = centre[result.wallets.indexOf(p.b)]!;
      const path = document.createElementNS(NS, 'path');
      const bend = 14 + ((k * 7) % 23);
      path.setAttribute('d', `M${x1},${y1 + 9}Q${(x1 + x2) / 2},${(y1 + y2) / 2 + bend} ${x2},${y2 + 9}`);
      path.setAttribute('pathLength', '1');
      path.setAttribute('class', p.right ? 'right' : 'wrong');
      path.style.setProperty('--d', `${Math.min(k * 9, 900)}ms`);
      svg.append(path);
    });
    board.append(svg);
    const base = scores.results[0]!.regression.baseRate;
    // First what the node says. The truth comes when all its lines are drawn (`--truth` in styles.css).
    $('#verdict').replaceChildren(`The node named ${result.pairs.length} pairs. `, el('span', { class: 'truth' }, el('b', {}, `${result.right} were right`), `, of ${result.truePairs} true pairs. Guessing gets ${pct(base)} right.`));
    $('#verdict').append(el('span', { class: 'small truth' }, 'Trace 1 of 3, the node’s best, run here just now. Solid line: right. Broken: wrong. The table below adds up all three.'));
  };
  range.addEventListener('input', () => {
    select();
    if ($('#board').childElementCount) void pull();
  });
  labels.forEach((l, i) =>
    l.addEventListener('click', () => {
      range.value = String(i);
      range.dispatchEvent(new Event('input'));
    }),
  );
  $('#pull').addEventListener('click', () => void pull());
  tables();
  select();
  // The first time the lever comes into view, the node shows what it can do.
  new IntersectionObserver((seen, watch) => {
    if (!seen.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    void pull();
  }, { threshold: 0.6 }).observe($('.lever .track'));
}

const NAMES: Record<string, string> = {
  'key-direct busy': 'API key, direct',
  'key-mixnet busy': 'API key, through the mixnet',
  'tickets-one-tunnel busy': 'Tickets, one tunnel',
  'tickets-own-lanes busy': 'Tickets, a person’s wallets never share a tunnel, no clock',
  'tickets-own-clock busy': 'The same, and each wallet has a clock (farebox)',
  'no-credential busy': 'Farebox’s log without the ticket (a keyless node)',
  'tickets-own-lanes quiet': 'Quiet hour: a person’s wallets never share a tunnel, no clock',
  'tickets-own-clock quiet': 'Quiet hour: farebox',
};
function table(caption: string, head: string[], rows: (string | number)[][], stops: (string | undefined)[] = []): HTMLTableElement {
  return el(
    'table',
    { role: 'table' },
    el('caption', {}, caption),
    el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, ...rows.map((r, i) => el('tr', { role: 'row', ...(stops[i] ? { 'data-stop': stops[i] } : {}) }, ...r.map((c, j) => el('td', { role: 'cell', 'data-head': head[j]! }, c))))),
  );
}
function tables(): void {
  const results = scores.results;
  $('#table').replaceChildren(
    table(
      'Measured. Three traces (quiet hour: six runs), pairs of wallets of one customer. The stronger of two attackers is quoted.',
      ['How the customers asked', 'Pairs found', 'Names that were right', 'AUC (0.5 = guessing)'],
      results.map((r) => {
        const s = r[r.strongest as 'regression' | 'ratios'];
        return [NAMES[`${r.mode} ${r.hour}`] ?? r.mode, `${s.right} of ${s.truePairs}`, pct(s.precision), s.auc.toFixed(2)];
      }),
      results.map((r) => (r.hour === 'busy' ? r.mode : undefined)),
    ),
    el('p', { class: 'small' }, `${results.find((r) => r.mode === 'tickets-own-clock' && r.hour === 'busy')!.label} Quiet hour: all 14 wallets on 5 exits.`),
  );
  const rules = results.find((r) => r.mode === 'tickets-own-clock' && r.hour === 'busy') as { rulesOnly?: { named: number; right: number } } | undefined;
  if (rules?.rulesOnly)
    $('#table').append(el('p', { class: 'small' }, `Also true: two rules about our own client alone, with no times and no tokens, find all ${rules.rulesOnly.right} pairs at about the same precision (${rules.rulesOnly.right} right of ${rules.rulesOnly.named.toLocaleString('en-US')} named). Tunnels were shared between customers in this test, never between two wallets of one customer.`));
  $('#longlog').replaceChildren(
    table(
      'Simulated from recorded delays, not measured: what a longer log does. The clocks help only while the client stays on.',
      ['Days', 'Client', 'Rule', 'F1', 'AUC'],
      longlog.settings.map((s) => [s.days, s.client, s.rule, s.f1.toFixed(2), s.auc.toFixed(2)]),
    ),
  );
}

lever();
const toHash = () => location.hash && document.getElementById(location.hash.slice(1))?.scrollIntoView();
toHash();
// The records above the lever are drawn late and push it down, so land again once they are in.
void sideBySide().then(toHash);
