/**
 * Do BSC's BLS12-381 precompiles (EIP-2537) check a batch of blind tickets, and refuse a forged one? Asked at live public nodes with eth_call: free, no key.
 * node report/src/precompiles.ts      writes evidence/precompiles.json
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bls12_381 } from '@noble/curves/bls12-381.js';
import { bytesToHex, concat, type Hex } from 'viem';
import { BOOKS } from '@farebox/client/pinned';
import { blindSign, encodeG1, encodeG2, hashTicket, openTicket, randomScalar, sealTicket, verifyTicket } from '@farebox/client/tickets';

const NODES = [
  { chain: 'BSC testnet (97)', url: 'https://bsc-testnet-dataseed.bnbchain.org' },
  { chain: 'BSC mainnet (56), read only', url: 'https://bsc-dataseed.bnbchain.org' },
];
/** Where the page says that they are missing. A chain without a precompile answers `0x`: nothing lives at that address. */
const WITHOUT = [
  { chain: 'opBNB testnet (5611)', url: 'https://opbnb-testnet-rpc.bnbchain.org' },
  { chain: 'opBNB mainnet (204), read only', url: 'https://opbnb-mainnet-rpc.bnbchain.org' },
];
const AT = { G1ADD: '0x000000000000000000000000000000000000000b', G1MSM: '0x000000000000000000000000000000000000000c', PAIRING: '0x000000000000000000000000000000000000000f' } as const;
const TICKETS = 50;
const { G1, G2 } = bls12_381;
const [g1, g2] = [(p: Parameters<typeof encodeG1>[0]) => bytesToHex(encodeG1(p)), (p: Parameters<typeof encodeG2>[0]) => bytesToHex(encodeG2(p))];

// A key made for this check and thrown away after it.
const sk = randomScalar();
const pk = G2.Point.BASE.multiply(sk);
const domain = { chainId: 97, contract: BOOKS as Hex, epoch: 0 };
const tickets = Array.from({ length: TICKETS }, () => {
  const { sealed, blinded } = sealTicket(domain);
  return { sealed, blinded, signature: blindSign(blinded, sk) };
});
const weights = tickets.map(() => BigInt(bytesToHex(crypto.getRandomValues(new Uint8Array(16)))));
const word = (n: bigint) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const msm = (points: (typeof tickets)[number]['blinded'][]) => concat(points.flatMap((p, i) => [g1(p), word(weights[i]!)]));
const sum = (points: (typeof tickets)[number]['blinded'][]) => points.reduce((a, p, i) => a.add(p.multiply(weights[i]!)), G1.Point.ZERO);
// e(sum of signatures, -G2) * e(sum of blinded points, key) = 1, the check the contract makes before it pays the operator.
const pairing = (signatures: typeof tickets) => concat([g1(sum(signatures.map((t) => t.signature))), g2(G2.Point.BASE.negate()), g1(sum(signatures.map((t) => t.blinded))), g2(pk)]);
const forged = tickets.map((t, i) => (i === 7 ? { ...t, signature: hashTicket(domain, crypto.getRandomValues(new Uint8Array(32))) } : t));

const ask = async (url: string, to: Hex, data: Hex) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }), signal: AbortSignal.timeout(20_000) });
  const a = (await r.json()) as { result?: Hex; error?: { message: string } };
  return a.result ?? `error: ${a.error?.message}`;
};
const yes = word(1n);
const no = word(0n);
const results = await Promise.all(
  NODES.map(async ({ chain, url }) => {
    const [add, multi, good, bad] = await Promise.all([
      ask(url, AT.G1ADD, concat([g1(tickets[0]!.blinded), g1(tickets[1]!.blinded)])),
      ask(url, AT.G1MSM, msm(tickets.map((t) => t.blinded))),
      ask(url, AT.PAIRING, pairing(tickets)),
      ask(url, AT.PAIRING, pairing(forged)),
    ]);
    return {
      chain,
      node: url,
      G1ADD: { address: AT.G1ADD, returned: add, asExpected: add === g1(tickets[0]!.blinded.add(tickets[1]!.blinded)) },
      G1MSM: { address: AT.G1MSM, points: TICKETS, returned: multi, asExpected: multi === g1(sum(tickets.map((t) => t.blinded))) },
      PAIRING: { address: AT.PAIRING, signatures: TICKETS, allGenuine: { returned: good, asExpected: good === yes }, oneForged: { returned: bad, asExpected: bad === no } },
    };
  }),
);
const missing = await Promise.all(
  WITHOUT.map(async ({ chain, url }) => {
    const [add, pair] = await Promise.all([ask(url, AT.G1ADD, concat([g1(tickets[0]!.blinded), g1(tickets[1]!.blinded)])), ask(url, AT.PAIRING, pairing(tickets))]);
    return { chain, node: url, G1ADD: { address: AT.G1ADD, returned: add }, PAIRING: { address: AT.PAIRING, returned: pair }, asExpected: add === '0x' && pair === '0x' };
  }),
);
const allAsExpected = missing.every((m) => m.asExpected) && results.every((r) => r.G1ADD.asExpected && r.G1MSM.asExpected && r.PAIRING.allGenuine.asExpected && r.PAIRING.oneForged.asExpected);
const opened = openTicket(domain, tickets[0]!.sealed, tickets[0]!.signature, pk);
const out = {
  what: `eth_call to the EIP-2537 precompiles on live nodes: ${TICKETS} blind signatures checked in one pairing with 128-bit weights, then the same with one forged. This is the check FareboxBooks makes; the contract has its own transactions on testnet (live-books.json). Each run uses a new random key.`,
  at: new Date().toISOString(),
  results,
  chainsWithout: missing,
  aTicketOpenedByTheBuyerVerifies: verifyTicket(domain, opened, pk),
  allAsExpected,
};
writeFileSync(fileURLToPath(new URL('../../evidence/precompiles.json', import.meta.url)), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1).replace(/0x[0-9a-f]{100,}/g, (h) => `${h.slice(0, 20)}…`));
process.exit(allAsExpected ? 0 : 1);
