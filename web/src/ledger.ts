/**
 * Every request this visit sent through the tunnel, kept in this tab only (sessionStorage) and never sent anywhere. The tunnel in
 * door.ts is the only way out of a page, so nothing our code asks can be missing here. What the tunnel itself and the browser
 * open is not in it: connections.ts lists those beside it, with the reason.
 */
import { BOOKS, REGISTRY } from '@farebox/client/pinned';

export interface Sent {
  /** The page it left from: `counter`, `ride` or `report`. */
  page: string;
  at: number;
  host: string;
  what: string;
  /** The address the other end saw. Empty: it was asked for exactly that, and did not say. */
  exit: string;
  /** `null`: no answer came back. */
  status: number | null;
  ms: number;
}

const PATHS: [RegExp, string][] = [
  [/^\/api\/health$/, 'are books on sale?'],
  [/^\/api\/order$/, 'order for a book, signed by a throwaway wallet'],
  [/^\/api\/issue\//, 'request to punch the book'],
  [/^\/api\/head\//, 'latest block, free'],
  [/^\/api\/log\/row$/, 'the row our gateway wrote about you'],
  [/^\/api\/log$/, 'the public log'],
];
const CONTRACTS: Record<string, string> = { [BOOKS]: 'the ticket contract', [REGISTRY]: 'the ERC-8004 record of the gateway' };

/** What a request asks, in plain words, from the request itself. */
export function describe(url: string, body?: string): string {
  const { pathname } = new URL(url);
  const known = PATHS.find(([p]) => p.test(pathname))?.[1];
  if (known) return known;
  if (!body) return 'which address do you see?';
  const calls = [JSON.parse(body) as unknown].flat() as { method: string; params?: [{ to?: string }?] }[];
  const reads = [...new Set(calls.map((c) => CONTRACTS[c.params?.[0]?.to?.toLowerCase() ?? ''] ?? ''))].filter(Boolean);
  const methods = [...new Set(calls.map((c) => c.method))].map((m) => (m === 'farebox_drip' ? 'test gas for the new wallet' : m)).join(', ');
  const paid = pathname.startsWith('/api/rpc/') ? ', one ticket' : '';
  return `${methods}${reads.length ? ` of ${reads.join(' and ')}` : ''}${paid}`;
}

const KEY = 'farebox.sent';
const watchers = new Set<() => void>();

export function sent(): Sent[] {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as Sent[];
  } catch {
    return [];
  }
}
export function keep(s: Sent): void {
  sessionStorage.setItem(KEY, JSON.stringify([...sent(), s].slice(-300)));
  for (const w of watchers) w();
}
export const startOver = (): void => sessionStorage.removeItem(KEY);
export const watch = (seen: () => void): void => void watchers.add(seen);
