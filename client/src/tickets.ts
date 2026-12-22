/**
 * Blind BLS tickets (Boldyreva 2003) on BLS12-381, signatures in G1, keys in G2.
 *
 * The buyer hashes a secret serial to a point, hides it with a random factor and lets the operator sign the hidden point.
 * The operator sees only a uniformly random point, so it cannot match a ticket to a purchase by the ticket itself.
 */
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { bytesToHex, concatBytes, hexToBytes, randomBytes } from '@noble/hashes/utils.js';

const G1 = bls12_381.G1.Point;
const G2 = bls12_381.G2.Point;
const Fr = bls12_381.fields.Fr;
export type G1Point = InstanceType<typeof G1>;
export type G2Point = InstanceType<typeof G2>;

export const TICKETS_PER_BOOK = 50;
export const DST = 'FAREBOX-V01-CS01-with-BLS12381G1_XMD:SHA-256_SSWU_RO_';
const VERSION = 1;
const HEADER_BYTES = 1 + 4 + 32 + 48;
const SCHEME = 'Farebox ';

/** What a ticket is bound to: the chain the contract lives on, the contract, and the epoch. */
export interface Domain {
  chainId: number;
  contract: `0x${string}`;
  epoch: number;
}
export interface SealedTicket {
  serial: Uint8Array;
  /** The blinding factor. Whoever holds it can match the ticket to the purchase, so it never leaves the client. */
  r: bigint;
}
export interface Ticket {
  epoch: number;
  serial: Uint8Array;
  signature: G1Point;
}

/** n as `size` big-endian bytes. */
function be(n: number | bigint, size: number): Uint8Array {
  const hex = n.toString(16);
  if (n < 0 || hex.length > size * 2) throw new RangeError(`${n} does not fit in ${size} bytes`);
  return hexToBytes(hex.padStart(size * 2, '0'));
}

/** uint256(chainId) ‖ address ‖ uint32(epoch) ‖ serial: 88 bytes. */
export function ticketMessage(d: Domain, serial: Uint8Array): Uint8Array {
  if (!/^0x[0-9a-fA-F]{40}$/.test(d.contract)) throw new TypeError('contract is not an address');
  if (serial.length !== 32) throw new RangeError('a serial has 32 bytes');
  return concatBytes(be(d.chainId, 32), hexToBytes(d.contract.slice(2)), be(d.epoch, 4), serial);
}

export function hashTicket(d: Domain, serial: Uint8Array): G1Point {
  // Through toAffine: the hasher returns its own point type.
  return G1.fromAffine(bls12_381.G1.hashToCurve(ticketMessage(d, serial), { DST }).toAffine());
}

/** A uniform scalar in 1…q−1. 48 random bytes keep the bias of the reduction below 2^-128. */
export function randomScalar(): bigint {
  for (;;) {
    const k = Fr.create(BigInt('0x' + bytesToHex(randomBytes(48))));
    if (k !== 0n) return k;
  }
}

/** What the operator signs without learning the serial. */
export const blindTicket = (d: Domain, { serial, r }: SealedTicket): G1Point => hashTicket(d, serial).multiply(r);

export function sealTicket(d: Domain): { sealed: SealedTicket; blinded: G1Point } {
  const sealed = { serial: randomBytes(32), r: randomScalar() };
  return { sealed, blinded: blindTicket(d, sealed) };
}

/** Operator side. Refuses infinity and points outside the subgroup, which would leak bits of the key. */
export function blindSign(blinded: G1Point, secretKey: bigint): G1Point {
  if (blinded.is0() || !blinded.isTorsionFree()) throw new Error('refusing to sign: bad point');
  return blinded.multiply(secretKey);
}

/** Removes the blinding and checks the result under the epoch key read from the contract. */
export function openTicket(d: Domain, t: SealedTicket, blindSignature: G1Point, publicKey: G2Point): Ticket {
  const signature = blindSignature.multiply(Fr.inv(t.r));
  const ticket = { epoch: d.epoch, serial: t.serial, signature };
  if (!verifyTicket(d, ticket, publicKey)) throw new Error('the operator returned a signature that does not verify');
  return ticket;
}

/** Anyone can check a ticket: e(S, G2) == e(H(m), PK). */
export function verifyTicket(d: Domain, t: Ticket, publicKey: G2Point): boolean {
  if (t.epoch !== d.epoch || t.signature.is0() || publicKey.is0()) return false;
  const product = bls12_381.pairingBatch([
    { g1: t.signature, g2: G2.BASE.negate() },
    { g1: hashTicket(d, t.serial), g2: publicKey },
  ]);
  return bls12_381.fields.Fp12.eql(product, bls12_381.fields.Fp12.ONE);
}

// ── encodings ──

/** Uncompressed, 64 bytes per coordinate, as the EIP-2537 precompiles take it. Infinity has no place here. */
export function encodeG1(p: G1Point): Uint8Array {
  const { x, y } = p.toAffine();
  return concatBytes(be(x, 64), be(y, 64));
}

export function decodeG1(b: Uint8Array): G1Point {
  if (b.length !== 128) throw new RangeError('a G1 point has 128 bytes');
  const n = (from: number) => BigInt('0x' + bytesToHex(b.subarray(from, from + 64)));
  const p = G1.fromAffine({ x: n(0), y: n(64) });
  p.assertValidity(); // on the curve and in the subgroup
  if (p.is0()) throw new Error('infinity');
  return p;
}

export function encodeG2(p: G2Point): Uint8Array {
  const { x, y } = p.toAffine();
  return concatBytes(be(x.c0, 64), be(x.c1, 64), be(y.c0, 64), be(y.c1, 64));
}

// btoa and atob, because this file also runs in the browser.
function toBase64Url(b: Uint8Array): string {
  return btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function fromBase64Url(s: string): Uint8Array {
  return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
}

/** version ‖ epoch ‖ serial ‖ compressed signature: always 85 bytes, so the length says nothing. */
export function encodeHeader(t: Ticket): string {
  const raw = concatBytes(be(VERSION, 1), be(t.epoch, 4), t.serial, t.signature.toBytes(true));
  return SCHEME + toBase64Url(raw);
}

/** The cheap part of reading a header: length, version, epoch and serial, with no curve work. */
export function splitHeader(header: string): { epoch: number; serial: Uint8Array; point: Uint8Array } {
  if (!header.startsWith(SCHEME)) throw new Error('not a Farebox ticket');
  const raw = fromBase64Url(header.slice(SCHEME.length));
  if (raw.length !== HEADER_BYTES || raw[0] !== VERSION) throw new Error('wrong length or version');
  if (SCHEME + toBase64Url(raw) !== header) throw new Error('not the canonical encoding');
  return { epoch: new DataView(raw.buffer, raw.byteOffset).getUint32(1), serial: raw.slice(5, 37), point: raw.slice(37) };
}

/** Refuses anything that does not encode back to itself, so one ticket has exactly one spelling. */
export function decodeHeader(header: string): Ticket {
  const { epoch, serial, point } = splitHeader(header);
  const signature = G1.fromBytes(point);
  signature.assertValidity();
  if (signature.is0()) throw new Error('infinity');
  const ticket = { epoch, serial, signature };
  if (encodeHeader(ticket) !== header) throw new Error('not the canonical encoding');
  return ticket;
}
