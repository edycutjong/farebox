import { bls12_381 } from '@noble/curves/bls12-381.js';
import { blindSign, encodeHeader, openTicket, randomScalar, sealTicket } from '@farebox/client/tickets';
import { expect, test } from 'vitest';
import { checkTicket } from '../src/verify.ts';

const domain = { chainId: 97, contract: `0x${'fb'.repeat(20)}` as const };
const keys = new Map([0, 1].map((e) => [e, randomScalar()]));

function ticket(epoch: number, sk = keys.get(epoch)!) {
  const d = { ...domain, epoch };
  const { sealed, blinded } = sealTicket(d);
  return openTicket(d, sealed, blindSign(blinded, sk), bls12_381.G2.Point.BASE.multiply(sk));
}

test('accepts a good ticket in its own epoch and in the next', () => {
  const h = encodeHeader(ticket(0));
  expect(checkTicket(h, domain, keys, 0).ok).toBe(true);
  expect(checkTicket(h, domain, keys, 1).ok).toBe(true);
  expect(checkTicket(h, domain, keys, 2)).toEqual({ ok: false, status: 410 });
});

test('refuses a ticket before its epoch opens', () => {
  expect(checkTicket(encodeHeader(ticket(1)), domain, keys, 0)).toEqual({ ok: false, status: 401 });
});

test.each([NaN, -1, undefined as unknown as number])('refuses everything when the current epoch is %s', (current) => {
  expect(checkTicket(encodeHeader(ticket(0)), domain, keys, current)).toEqual({ ok: false, status: 401 });
});

test('refuses another key, another contract, a changed serial and noise', () => {
  const no = { ok: false, status: 401 };
  const good = ticket(0);
  expect(checkTicket(encodeHeader(ticket(0, randomScalar())), domain, keys, 0)).toEqual(no);
  expect(checkTicket(encodeHeader(good), { ...domain, contract: `0x${'aa'.repeat(20)}` }, keys, 0)).toEqual(no);
  expect(checkTicket(encodeHeader({ ...good, serial: new Uint8Array(32) }), domain, keys, 0)).toEqual(no);
  expect(checkTicket('Farebox AAAA', domain, keys, 0)).toEqual(no);
  expect(checkTicket('', domain, keys, 0)).toEqual(no);
});
