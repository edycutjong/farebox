/** The EIP-712 order a buyer signs so that somebody else can pay for the book. Same words as `ORDER_TYPEHASH` in the contract. */
import { CHAIN_ID } from './pinned.ts';

export const ORDER_DOMAIN = (contract: `0x${string}`) => ({ name: 'Farebox', version: '1', chainId: CHAIN_ID, verifyingContract: contract }) as const;
export const ORDER_TYPES = {
  BookOrder: [
    { name: 'buyer', type: 'address' },
    { name: 'epoch', type: 'uint32' },
    { name: 'pointsHash', type: 'bytes32' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
} as const;
