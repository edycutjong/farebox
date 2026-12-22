/** Writes one signed book for the contract tests. The key is thrown away. */
import { writeFileSync } from 'node:fs';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { bytesToHex, concatBytes } from '@noble/hashes/utils.js';
import * as t from '../src/tickets.ts';

const sk = t.randomScalar();
const domain = { chainId: 97, contract: `0x${'fb'.repeat(20)}`, epoch: 0 } as const;
const points = Array.from({ length: t.TICKETS_PER_BOOK }, () => t.sealTicket(domain).blinded);
const hex = (b: Uint8Array) => '0x' + bytesToHex(b);
const book = {
  publicKey: hex(t.encodeG2(bls12_381.G2.Point.BASE.multiply(sk))),
  blinded: hex(concatBytes(...points.map(t.encodeG1))),
  signatures: hex(concatBytes(...points.map((p) => t.encodeG1(t.blindSign(p, sk))))),
};
writeFileSync(new URL('../../contracts/test/fixtures/book.json', import.meta.url), JSON.stringify(book, null, 2) + '\n');
