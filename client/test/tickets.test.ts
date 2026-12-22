import { bls12_381 } from '@noble/curves/bls12-381.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { describe, expect, test } from 'vitest';
import * as t from '../src/tickets.ts';

const domain: t.Domain = { chainId: 97, contract: '0x00000000000000000000000000000000000000Fb', epoch: 0 };
const sk = t.randomScalar();
const pk = bls12_381.G2.Point.BASE.multiply(sk);
const G1 = bls12_381.G1.Point;

function book() {
  const { sealed, blinded } = t.sealTicket(domain);
  return { sealed, blinded, signed: t.blindSign(blinded, sk) };
}

/** The first curve point, by x, that is outside the prime-order subgroup. */
function outsideSubgroup() {
  const Fp = bls12_381.fields.Fp;
  for (let x = 1n; ; x++) {
    let y: bigint;
    try {
      y = Fp.sqrt(Fp.add(Fp.pow(x, 3n), 4n));
    } catch {
      continue;
    }
    const p = G1.fromAffine({ x, y });
    if (!p.isTorsionFree()) return p;
  }
}

describe('tickets', () => {
  test('fixed vector: message and hash to curve never change', () => {
    const serial = new Uint8Array(32).fill(7);
    expect(bytesToHex(t.ticketMessage(domain, serial))).toBe(
      '61'.padStart(64, '0') + 'fb'.padStart(40, '0') + '00000000' + '07'.repeat(32),
    );
    expect(bytesToHex(t.hashTicket(domain, serial).toBytes(true))).toMatchInlineSnapshot(`"91d35f11e56ec0aed011380fd48b2f0d292ea6a70c3f0c2fefd501b7ec7eb5d0c970fedd32cb8a6b7620717cc9db9cb7"`);
  });

  test('blind, sign, open, verify', () => {
    const { sealed, signed } = book();
    const ticket = t.openTicket(domain, sealed, signed, pk);
    expect(t.verifyTicket(domain, ticket, pk)).toBe(true);
    // the opened signature is the plain BLS signature, so the gateway can recompute it
    expect(ticket.signature.equals(t.hashTicket(domain, sealed.serial).multiply(sk))).toBe(true);
  });

  test('the same serial blinded twice gives unrelated points', () => {
    const h = t.hashTicket(domain, new Uint8Array(32));
    expect(h.multiply(t.randomScalar()).equals(h.multiply(t.randomScalar()))).toBe(false);
  });

  test('a signature by another key is refused when the ticket is opened', () => {
    const { sealed, blinded } = book();
    expect(() => t.openTicket(domain, sealed, t.blindSign(blinded, sk + 1n), pk)).toThrow('does not verify');
  });

  test('a ticket is bound to chain, contract, epoch and serial', () => {
    const { sealed, signed } = book();
    const ticket = t.openTicket(domain, sealed, signed, pk);
    expect(t.verifyTicket({ ...domain, chainId: 56 }, ticket, pk)).toBe(false);
    expect(t.verifyTicket({ ...domain, contract: `0x${'11'.repeat(20)}` }, ticket, pk)).toBe(false);
    expect(t.verifyTicket({ ...domain, epoch: 1 }, { ...ticket, epoch: 1 }, pk)).toBe(false);
    expect(t.verifyTicket(domain, { ...ticket, serial: new Uint8Array(32) }, pk)).toBe(false);
  });

  test('the operator refuses infinity and points outside the subgroup', () => {
    expect(() => t.blindSign(G1.ZERO, sk)).toThrow('bad point');
    expect(() => t.blindSign(outsideSubgroup(), sk)).toThrow('bad point');
  });

  test('precompile encoding round-trips and refuses bad points', () => {
    const { blinded } = book();
    expect(t.encodeG1(blinded)).toHaveLength(128);
    expect(t.encodeG2(pk)).toHaveLength(256);
    expect(t.decodeG1(t.encodeG1(blinded)).equals(blinded)).toBe(true);
    expect(() => t.decodeG1(t.encodeG1(outsideSubgroup()))).toThrow();
    expect(() => t.decodeG1(new Uint8Array(128))).toThrow();
    expect(() => t.decodeG1(new Uint8Array(127))).toThrow();
  });
});

describe('ticket header', () => {
  const { sealed, signed } = book();
  const ticket = t.openTicket(domain, sealed, signed, pk);
  const header = t.encodeHeader(ticket);

  test('round-trips and always has the same length', () => {
    expect(header).toHaveLength('Farebox '.length + 114);
    const back = t.decodeHeader(header);
    expect(back.epoch).toBe(0);
    expect(back.serial).toEqual(ticket.serial);
    expect(back.signature.equals(ticket.signature)).toBe(true);
  });

  test.each([
    ['another scheme', header.replace('Farebox', 'Bearer')],
    ['cut short', header.slice(0, -4)],
    ['padding added', header + '=='],
    ['spare bits set', header.slice(0, -1) + (header.endsWith('B') ? 'C' : 'B')],
    ['another version', 'Farebox Ag' + header.slice('Farebox AQ'.length)],
    ['empty', ''],
  ])('refuses: %s', (_name, bad) => {
    expect(() => t.decodeHeader(bad)).toThrow();
  });

  test('refuses an infinity signature', () => {
    const raw = Buffer.from(header.slice(8), 'base64url');
    raw.fill(0, 37);
    raw[37] = 0xc0;
    expect(() => t.decodeHeader('Farebox ' + raw.toString('base64url'))).toThrow('infinity');
  });
});
