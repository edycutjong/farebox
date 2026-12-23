/**
 * The farebox on the front page. A person of the recorded run has four wallets on the operator's card, because they used one API
 * key. Each ticket the visitor drops shows how the same wallet looked to the node in the other run, where it paid with a ticket.
 */
import data from 'virtual:riders';
import { $, el, short, sleep } from './dom.ts';
import { attack } from './recorded.ts';
import { NS, onTop } from './paper.ts';
import { drawn, slip } from './slip.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const COUNT = ['', 'one exit', 'two exits', 'three exits', 'four exits'];
const LEFT = ['', 'One wallet left on the card.', 'Two wallets left on the card.', 'Three wallets left on the card.', 'One wallet leaves the card with each ticket.'];

export function machine(): void {
  const [root, card, well, drop, left] = [$('#machine'), $('#card'), $('#well'), $<HTMLButtonElement>('#drop'), $('#left')];
  const rows = [...card.querySelectorAll('li')];
  const [who, count, key, exit, guess] = ['.who', '.n', '.key', '.exit', '.guess'].map((s) => card.querySelector<HTMLElement>(s)!) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const landing = $<SVGSVGElement>('#hopper .landing');
  const caption = $('#hopper-count').textContent;
  const above = $('#above');
  let person = 0;
  let dropped = 0;
  let busy = false;
  /** Somebody touched it: from then on it never moves by itself. */
  let touched = false;

  const line = () => card.style.setProperty('--ties', `${card.querySelector('ul')!.offsetTop}px`);
  const place = (n: number) => well.replaceChildren(slip({ serial: data.riders[person]!.ticketed[n]!.serial, punched: true }));

  /** The same people come up in the order of the node's log, whatever the attacker made of them. */
  function deal(): void {
    const rider = data.riders[person]!;
    dropped = 0;
    card.classList.remove('empty');
    guess.hidden = true;
    who.textContent = 'ONE CUSTOMER';
    above.textContent = 'With an API key';
    count.textContent = '4 wallets';
    key.textContent = rider.key;
    exit.textContent = `from ${rider.exit}`;
    rows.forEach((li, i) => {
      const r = rider.keyed[i]!;
      li.className = '';
      li.replaceChildren(el('span', {}, r.at), el('strong', {}, short(r.wallet)), el('span', {}, r.method));
    });
    card.querySelectorAll('.cut').forEach((p) => p.classList.remove('cut'));
    landing.replaceChildren();
    $('#hopper-count').textContent = caption;
    left.textContent = LEFT[4]!;
    drop.textContent = 'Drop a ticket';
    drop.hidden = false;
    well.hidden = false;
    place(0);
  }

  async function next(): Promise<void> {
    if (busy || dropped > 3) return;
    busy = true;
    const n = dropped++;
    const ride = data.riders[person]!.ticketed[n]!;
    const pause = (ms: number) => (calm.matches ? Promise.resolve() : sleep(ms));
    well.classList.remove('held', 'next', 'nudge');
    well.classList.add('in');
    rows[n]!.classList.add('going');
    await pause(170);
    $('.lid').classList.add('hit');
    // The stroke of this wallet breaks, and with it the line to the next one.
    card.querySelectorAll(`.t${n}`).forEach((p) => p.classList.add('cut'));
    const g = drawn(`<svg xmlns="${NS}">${onTop({ serial: ride.serial, wallet: short(ride.wallet), note: `from ${ride.from}` }, n)}</svg>`).firstElementChild!;
    landing.append(g);
    await pause(230);
    rows[n]!.className = 'gone';
    $('.lid').classList.remove('hit');
    count.textContent = `${3 - n} wallet${n === 2 ? '' : 's'}`;
    left.textContent = LEFT[3 - n] ?? '';
    well.style.removeProperty('--push');
    if (dropped < 4) {
      drop.textContent = 'Drop another';
      place(dropped);
      well.classList.remove('in');
      well.classList.add('next');
      await pause(280);
    } else await empty();
    busy = false;
  }

  /** The card is empty. What is left to the node is to guess, so it guesses: the frozen attacker, on the whole log, in this tab. */
  async function empty(): Promise<void> {
    well.hidden = true;
    drop.hidden = true;
    const wallets = new Set(data.riders[person]!.keyed.map((r) => r.wallet));
    const named = (await attack('tickets-own-clock')).pairs.filter((p) => wallets.has(p.a) || wallets.has(p.b));
    const right = named.filter((p) => p.right).length;
    const { paid, exits } = data.riders[person]!;
    card.classList.add('empty');
    who.textContent = 'NO CUSTOMER';
    above.textContent = 'Now only guesses';
    count.textContent = `${paid} tickets`;
    key.textContent = 'no key';
    exit.textContent = `from ${COUNT[exits] ?? `${exits} exits`}`;
    left.textContent = '';
    const again = el('button', { class: 'btn line' }, 'Again, as someone else');
    again.addEventListener('click', () => {
      person = (person + 1) % data.riders.length;
      deal();
      drop.focus({ preventScroll: true });
    });
    guess.replaceChildren(
      el('p', { class: 'sum' }, el('b', { class: 'linked' }, 'Our attacker found ', el('span', { class: 'nw' }, `${right} of 6 pairs,`)), ' ', el('b', { class: 'off' }, `among ${named.length - right} wrong guesses.`)),
      el('p', {}, 'The key gave away all 6. Same four wallets, minutes later: a new ticket for every ride, and each wallet on its own clock.'),
      el('p', { class: 'small' }, 'It was frozen before the runs, and ran here just now on trace 1 of 3. ', el('a', { href: '#lever' }, 'See it for all 48 wallets')),
    );
    guess.hidden = false;
    left.replaceChildren(again);
  }

  const mine = () => {
    touched = true;
    void next();
  };
  drop.addEventListener('click', mine);

  // The ticket can be pushed into the slot, too. A short push falls back.
  let from: number | null = null;
  well.addEventListener('pointerdown', (e) => {
    if (busy || dropped > 3) return;
    touched = true;
    from = e.clientY;
    well.setPointerCapture(e.pointerId);
    well.classList.add('held');
  });
  well.addEventListener('pointermove', (e) => {
    if (from !== null) well.style.setProperty('--push', `${Math.max(0, e.clientY - from)}px`);
  });
  const release = (e: PointerEvent) => {
    if (from === null) return;
    const moved = e.clientY - from;
    from = null;
    well.classList.remove('held');
    // A tap counts as a push.
    if (e.type === 'pointerup' && (moved > 50 || Math.abs(moved) < 6)) return void next();
    well.style.removeProperty('--push');
  };
  well.addEventListener('pointerup', release);
  well.addEventListener('pointercancel', release);

  addEventListener('resize', line);
  line();
  void document.fonts.ready.then(line);
  // The first ticket goes in by itself, once the machine is in view, so that nobody has to guess what it does.
  if (!calm.matches)
    new IntersectionObserver((seen, watch) => {
      if (!seen.some((e) => e.isIntersecting)) return;
      watch.disconnect();
      setTimeout(() => void (touched || next().then(() => setTimeout(() => touched || well.classList.add('nudge'), 1400))), 1300);
    }, { threshold: 0.45 }).observe(root);
}
