/** The local JSON-RPC endpoint. It only listens, on this machine, and only for programs you run and pages you allow. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { RpcAnswer } from './wire.ts';

type Incoming = { id: unknown; method: string; params: unknown[] };
export interface EndpointOptions {
  answer: (calls: Incoming[]) => Promise<RpcAnswer[]>;
  /** Web origins that may use the endpoint. Any other page could spend your tickets or learn your addresses. */
  origins: ReadonlySet<string>;
}
/** MetaMask's extension. Other wallets: --allow-origin. */
export const DEFAULT_ORIGINS = ['chrome-extension://nkbihfbeogaeaoehlefnkodbefgpgknn'];
const MAX_BODY = 1024 * 1024;

export async function readText(req: IncomingMessage): Promise<string> {
  let text = '';
  for await (const part of req) {
    text += String(part);
    if (text.length > MAX_BODY) throw new Error('too large');
  }
  return text;
}

export function createEndpoint(o: EndpointOptions): Server {
  return createServer((req, res) => void handle(o, req, res).catch(() => res.destroy()));
}

async function handle(o: EndpointOptions, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(body === null ? undefined : JSON.stringify(body));
  };
  const port = req.socket.localPort;
  // A page can point its own domain at 127.0.0.1, but it cannot change the Host header.
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) return reply(403, { error: 'wrong host' });
  const origin = req.headers.origin;
  if (origin !== undefined && !o.origins.has(origin)) return reply(403, { error: `${origin} may not use this endpoint; allow it with --allow-origin` });
  const cors: Record<string, string> = origin === undefined ? {} : { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', vary: 'origin' };
  if (req.method === 'OPTIONS') return reply(204, null, cors);
  if (req.method !== 'POST') return reply(405, { error: 'POST a JSON-RPC request' }, cors);

  const bad = (code: number, message: string, id: unknown = null) => ({ jsonrpc: '2.0', id, error: { code, message } });
  let body: unknown;
  try {
    body = JSON.parse(await readText(req));
  } catch {
    return reply(200, bad(-32700, 'not JSON'), cors);
  }
  const list = Array.isArray(body) ? body : [body];
  if (list.length === 0 || list.length > 100) return reply(200, bad(-32600, 'one to 100 calls'), cors);
  const calls = list.map((c: Partial<Incoming> | null) => ({ id: c?.id ?? null, method: String(c?.method), params: c?.params ?? [] }));
  const answers = await o.answer(calls);
  reply(200, Array.isArray(body) ? answers : answers[0], cors);
}
