/** "Every connection of this visit": what went through Nym, from the list the tunnel kept, and what did not, with the reason. */
import { el } from './dom.ts';
import { attempts } from './guard.ts';
import { sent, watch, type Sent } from './ledger.ts';
import { table } from './table.ts';

/** The page's security policy (gateway/policy.ts) allows these hosts and no others. */
const OUTSIDE: [string, string, string][] = [
  ['The files of these pages', 'farebox-bnb.vercel.app', 'A page has to come from somewhere. Our web host saw your own address when you pressed “Try it live”. The counter and this page then opened from the copy your browser took.'],
  ['The check for a newer version', 'farebox-bnb.vercel.app/sw.js', 'Your browser asks by itself when a page opens, but at most once an hour.'],
  ['Nym’s list of nodes', 'validator.nymtech.net', 'The tunnel needs it before it can start.'],
  ['Mixnet packets', 'one entry gateway for each tunnel', 'This is the tunnel. The entry gateway sees your address, not where a request goes.'],
  ['Links you follow', 'testnet.bscscan.com, github.com', 'Only if you open one. It leaves from your own address.'],
];

export function connections(box: HTMLElement): void {
  const count = el('p', { class: 'visit-count', 'aria-live': 'polite' });
  const through = el('div', {});
  box.append(
    count,
    through,
    table('Outside the tunnel, and why', ['What', 'Host', 'Why'], OUTSIDE),
    el('p', { class: 'small' }, 'The first list is kept in this tab only. The second is written by hand: a page cannot see what the browser and the tunnel open for it. The page’s security policy lets nothing else out, except WebSockets, because the names of entry gateways are only known at run time.'),
  );
  const show = () => {
    const rows = sent().filter((s) => s.page !== 'report');
    const lost = rows.filter((s) => s.status === null).length;
    const exits = new Set(rows.map((s) => s.exit).filter(Boolean)).size;
    count.replaceChildren(
      el('strong', {}, `${rows.length} request${rows.length === 1 ? '' : 's'} left through Nym, from ${exits} exit${exits === 1 ? '' : 's'}.`),
      ` ${attempts.length === 0 ? 'None tried to go around it.' : `${attempts.length} tried to go around it and ${attempts.length === 1 ? 'was' : 'were'} stopped.`}${lost ? ` ${lost} got no answer.` : ''}`,
    );
    // The same question at the same host is one line here; the whole list is a click further down.
    const kinds = new Map<string, Sent[]>();
    for (const s of rows) {
      const kind = [s.page, s.what, s.host, s.exit].join('|');
      kinds.set(kind, [...(kinds.get(kind) ?? []), s]);
    }
    const open = through.querySelector('details')?.open ?? false;
    const all = el(
      'details',
      {},
      el('summary', {}, `All ${rows.length}, one by one`),
      table(
        'In the order they finished',
        ['UTC', 'Page', 'Asked', 'Host', 'Answer'],
        rows.map((s) => [new Date(s.at).toISOString().slice(11, 19), s.page, s.what, s.host, s.status === null ? 'none' : `${s.status}, ${(s.ms / 1000).toFixed(1)} s`]),
      ),
    );
    all.open = open;
    through.replaceChildren(
      table(
        'Through the mixnet',
        ['Page', 'Asked', 'Host', 'It saw this address, not yours', 'Times', 'Typical wait'],
        [...kinds.values()].map((k) => {
          const waits = k.filter((s) => s.status !== null).map((s) => s.ms).sort((a, b) => a - b);
          return [k[0]!.page, k[0]!.what, k[0]!.host, k[0]!.exit || 'no answer, so not known', k.length, waits.length ? `${(waits[waits.length >> 1]! / 1000).toFixed(1)} s` : 'no answer'];
        }),
      ),
      all,
    );
  };
  watch(show);
  document.addEventListener('farebox:attempt', show);
  show();
}
