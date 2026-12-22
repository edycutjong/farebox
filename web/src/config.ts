/** Where the page sends things. The local test build replaces the tunnel with direct calls to a local fork; `build.ts` refuses to ship it. */
import { BOOKS, CHAIN_ID, GATEWAY, PUBLIC_NODES, TOKEN } from '@farebox/client/pinned';

/** "gateway|node1|node2", only in the local test build. */
const direct = import.meta.env.VITE_DIRECT as string | undefined;
const parts = direct?.split('|');

export const LOCAL_TEST = !!parts;
export const gateway = parts?.[0] ?? GATEWAY;
export const nodes: readonly string[] = parts ? [parts[1]!, parts[2]!] : PUBLIC_NODES;
export { BOOKS, CHAIN_ID, TOKEN };
/** The gateway's cap, as `relay.ts` sets it. */
export const BOOKS_AN_HOUR = 20;
export const EXPLORER = 'https://testnet.bscscan.com';
export const REPO = 'https://github.com/edycutjong/farebox';
