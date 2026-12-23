/** One blind signature, made in this tab with a practice key: the same code the counter uses, with both sides on one screen. */
import './guard.ts';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { blindSign, encodeG1, openTicket, randomScalar, sealTicket, type Domain } from '@farebox/client/tickets';
import { BOOKS, CHAIN_ID } from './config.ts';
import { $, breathe, el, sleep } from './dom.ts';
import { emptied, envelopeFront, press, slip } from './slip.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
/** A number as a person would compare it: the start, in groups of four. */
const grouped = (h: string) => `${h.slice(0, 32).replace(/(.{4})(?=.)/g, '$1 ')} …`;

const stage = $('#stage');
const button = $<HTMLButtonElement>('#punch');
const lines = [...document.querySelectorAll<HTMLOutputElement>('#tape output')];
const envelope = el('div', { class: 'envelope' });
envelope.append(envelopeFront(), el('p', {}, 'The operator punches it without seeing the number inside.'));

function lay(serial: string): void {
  stage.querySelector('.slip')?.remove();
  stage.append(slip({ serial }));
}
lay('0'.repeat(64));
const [back, front] = emptied();
stage.prepend(el('div', { class: 'torn' }, back));
stage.append(el('div', { class: 'torn front' }, front), envelope, ...press());
stage.dataset.at = 'sealed';

const step = (at: string, ms: number) => {
  stage.dataset.at = at;
  return calm.matches ? Promise.resolve() : sleep(ms);
};

/** While it works the button says so and does nothing, but it keeps the keyboard's focus. */
let busy = false;
async function once(): Promise<void> {
  busy = true;
  button.setAttribute('aria-disabled', 'true');
  lines.forEach((l) => l.replaceChildren());
  const domain: Domain = { chainId: CHAIN_ID, contract: BOOKS as `0x${string}`, epoch: 0 };
  // The operator's key, for practice. The real one never leaves the operator.
  const secret = randomScalar();
  const key = bls12_381.G2.Point.BASE.multiply(secret);
  await breathe();

  const { sealed, blinded } = sealTicket(domain);
  stage.dataset.at = '';
  lay(hex(sealed.serial));
  lines[0]!.append(el('span', { class: 'strip' }, grouped(hex(sealed.serial))));
  await step('', 700);
  await step('sealed', 420);
  lines[1]!.textContent = grouped(hex(encodeG1(blinded)).replace(/^0+/, ''));
  await breathe();
  const punched = blindSign(blinded, secret);
  await step('punched', 640);
  lines[2]!.textContent = grouped(hex(encodeG1(punched)).replace(/^0+/, ''));
  await step('punched', 420);
  const started = performance.now();
  // Throws if the signature does not hold under the key.
  const ticket = openTicket(domain, sealed, punched, key);
  const took = performance.now() - started;
  stage.dataset.at = 'open';
  lines[3]!.append(el('span', { class: 'strip' }, grouped(hex(sealed.serial))), ` + punch ${hex(ticket.signature.toBytes(true)).slice(0, 8)}… `, el('strong', {}, `valid, checked in ${took.toFixed(0)} ms`));
  button.removeAttribute('aria-disabled');
  busy = false;
  button.textContent = 'Punch another';
}
button.addEventListener('click', () => {
  if (!busy) void once();
});
// It punches one by itself when the counter comes into view.
if (!calm.matches)
  new IntersectionObserver((seen, watch) => {
    if (!seen.some((e) => e.isIntersecting)) return;
    watch.disconnect();
    if (!busy && button.textContent === 'Punch one here') void once();
  }, { threshold: 0.7 }).observe(stage);
