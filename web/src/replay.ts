/** A recorded run, dated and labelled, for every moment the live one is slow or gone. Real rows of the node's log. */
import { el, short } from './dom.ts';
import { log } from './recorded.ts';
import { asks } from './riders.ts';

const SHOWN = 5;

export async function replay(): Promise<HTMLElement> {
  const { rows } = await log('tickets-own-clock');
  const paid = rows.filter((r) => r.ticket_serial);
  const when = new Date(paid[0]!.t_ms);
  const day = when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return el(
    'div',
    { class: 'replay' },
    el('h3', {}, `Recorded run, not live: ${day}, ${when.toISOString().slice(11, 16)} UTC`),
    el('p', { class: 'small' }, 'Our own test wallets rode through the real mixnet to this gateway. Their tickets were bought on a local copy of BSC testnet. This is what the node wrote down.'),
    el(
      'ul',
      { class: 'rows' },
      ...paid.slice(0, SHOWN).map((r) =>
        el(
          'li',
          {},
          el('span', {}, new Date(r.t_ms).toISOString().slice(11, 19)),
          el('strong', {}, asks(r.method)),
          el('span', {}, `exit ${r.src_ip}`),
          el('span', { class: 'rest' }, `ticket ${short(`0x${String(r.ticket_serial).replace(/^0x/, '')}`, 6)} · no field says who bought it`),
        ),
      ),
    ),
    el('p', { class: 'small' }, el('a', { href: '/#lever' }, 'Try to link the whole recording yourself')),
  );
}
