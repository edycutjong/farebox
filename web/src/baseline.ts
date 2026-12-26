/** The one page that may talk directly, and only to show the visitor their own address. No leak guard here, by design. */
import './counter.css';
import { $, el } from './dom.ts';
import { gateway } from './config.ts';
import { sent } from './ledger.ts';

// If this tab has been to the counter, its exits are still in it: the two answers belong side by side.
const seen = [...new Map(sent().filter((s) => s.host !== new URL(gateway).host || s.status === 200).map((s) => [s.exit, s])).values()].slice(-3);
if (seen.length)
  $('#before').append(
    el('h2', {}, 'The same tab, through Nym'),
    el('ul', {}, ...seen.map((s) => el('li', {}, el('span', {}, `${new Date(s.at).toISOString().slice(11, 19)} UTC`), el('strong', {}, s.exit), el('span', {}, s.page === 'ride' ? 'on the bus' : s.page === 'counter' ? 'at the counter' : 'report')))),
    el('p', { class: 'small' }, 'What the servers saw instead of your address, from the list this tab kept.'),
  );

const card = $('#card');
const say = (who: string, key: string, ...from: (Node | string)[]) => {
  card.querySelector('.who')!.textContent = who;
  card.querySelector('.key')!.textContent = key;
  card.querySelector('.from')!.replaceChildren(...from);
};

$('#show').addEventListener('click', async () => {
  say('WHO IS ASKING?', 'asking directly…');
  const [at, started] = [new Date(), performance.now()];
  try {
    const res = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(15_000) });
    const address = (await res.text()).trim();
    if (!res.ok) throw new Error(String(res.status));
    say('YOUR ADDRESS', 'no mixnet', 'from ', el('strong', {}, address), '. A server you call directly sees an address like this one.');
    $('#asked').prepend(el('li', {}, el('span', {}, `${at.toISOString().slice(11, 19)} UTC`), el('strong', {}, 'who am I'), el('span', {}, `${((performance.now() - started) / 1000).toFixed(1)} s`)));
    $('#asked').lastElementChild!.remove();
  } catch {
    say('WHO IS ASKING?', 'no answer', 'The echo service did not answer. Nothing else was sent.');
  }
});
