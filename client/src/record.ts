/** The gateway's public record on BSC (ERC-8004). It may add facts; it may not move you to another contract or host. */
import type { Hex } from 'viem';
import type { Chain } from './chain.ts';
import { BOOKS, CHAIN_ID, GATEWAY, REGISTRY } from './pinned.ts';

export interface GatewayRecord {
  name: string;
  chains: number[];
  /** Whether the gateway sells books at the moment. */
  open: boolean;
}

export function checkRecord(uri: string): GatewayRecord {
  const prefix = 'data:application/json;base64,';
  if (!uri.startsWith(prefix)) throw new Error('the record is not stored on chain');
  const r = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(uri.slice(prefix.length)), (c) => c.charCodeAt(0)))) as {
    name?: unknown;
    services?: { name?: unknown; endpoint?: unknown }[];
    farebox?: { books?: unknown; chains?: unknown; open?: unknown };
  };
  const books = `eip155:${CHAIN_ID}:${BOOKS}`;
  if (String(r.farebox?.books).toLowerCase() !== books) throw new Error(`the record names another contract: ${String(r.farebox?.books)}`);
  const rpc = r.services?.filter((s) => s.name === 'farebox-rpc') ?? [];
  // Host and path have to be exactly ours: a changed record could mark everyone who bought in that hour.
  if (rpc.length !== 1 || rpc[0]!.endpoint !== `${GATEWAY}/api/rpc`) throw new Error(`the record names another gateway: ${String(rpc[0]?.endpoint)}`);
  const chains = r.farebox?.chains;
  if (!Array.isArray(chains) || !chains.every((c) => Number.isInteger(c))) throw new Error('the record names no chains');
  return { name: String(r.name), chains: chains as number[], open: r.farebox?.open === true };
}

/** Read at two public nodes, through the purchase lane. */
export async function readRecord(chain: Chain, agentId: bigint): Promise<GatewayRecord> {
  return checkRecord(await chain.read<string>('tokenURI', [agentId], REGISTRY as Hex));
}
