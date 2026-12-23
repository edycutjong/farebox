/** Builds the gateway from environment variables. Secrets stay in here. */
import { Pool } from 'pg';
import { createPublicClient, createWalletClient, http, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import type { Env } from './app.ts';
import { TOKEN } from '@farebox/client/pinned';
import { Issuer } from './issuer.ts';
import { Relay } from './relay.ts';
import { forward } from './nodes.ts';
import { Store, type Db } from './store.ts';

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
};

/** Addresses of Nym exits, from the network's own list. Unknown until the list is there; only a visitor who wants to see the row waits for it. */
export function exitList(now: () => number): Pick<Env, 'isExit' | 'exitsRead'> {
  let list: Set<string> | null = null;
  let asked = -Infinity;
  let reading: Promise<unknown> = Promise.resolve();
  const isExit = (ip: string) => {
    if (now() - asked > 3_600_000) {
      asked = now();
      reading = fetch('https://validator.nymtech.net/api/v1/nym-nodes/described?per_page=2000', { signal: AbortSignal.timeout(20_000) })
        .then((r) => r.json() as Promise<{ data: { description: { host_information: { ip_address: string[] }; declared_role: { exit_ipr: boolean } } }[] }>)
        .then(({ data }) => (list = new Set(data.filter((n) => n.description.declared_role.exit_ipr).flatMap((n) => n.description.host_information.ip_address))))
        .catch(() => (asked = now() - 3_540_000)); // again in a minute
    }
    return list ? list.has(ip) : null;
  };
  return { isExit, exitsRead: () => reading };
}

export function envFromProcess(db: Db = new Pool({ connectionString: need('DATABASE_URL'), max: 5 })): Env {
  const now = Date.now;
  const store = new Store(db);
  const contract = need('BOOKS_ADDRESS').toLowerCase() as Hex;
  const keys = new Map([0, 1].map((e) => [e, BigInt(need(`EPOCH_SK_${e}`))]));
  let issuer: Issuer | null = null;
  let relay: Relay | null = null;
  // The node for the issuer has to keep event logs; the BNB Chain testnet nodes do not serve them.
  if (process.env.BOOKS_RPC) {
    const transport = http(process.env.BOOKS_RPC);
    const account = privateKeyToAccount(need('RELAY_KEY') as Hex);
    const chain = createPublicClient({ chain: bscTestnet, transport, ccipRead: false });
    issuer = new Issuer({ chain, wallet: createWalletClient({ chain: bscTestnet, transport, account }), account, contract, keys, store, now });
    relay = new Relay({ chain, account, send: (to, data, value) => issuer!.send(to, data, value), contract, token: TOKEN as Hex, store, now, pass: process.env.JUDGE_PASS });
  }
  const sweepSecret = process.env.CRON_SECRET;
  return {
    store,
    contract,
    genesis: Number(need('GENESIS')),
    keys,
    forward,
    apiKeys: new Set((process.env.TEST_API_KEYS ?? '').split(',').filter(Boolean)),
    issuer,
    relay,
    ...exitList(now),
    now,
    ...(sweepSecret ? { sweepSecret } : {}),
  };
}
