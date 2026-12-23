/**
 * The farebox gateway: takes one ticket per request, burns it, forwards the question, writes down everything it saw.
 * One function from Request to Response, so the same code runs on the host and on a laptop.
 */
import { randomUUID } from 'node:crypto';
import { SERVED } from '@farebox/client/methods';
import type { Call } from '@farebox/client/names';
import type { Issuer } from './issuer.ts';
import { CapReached, type Relay } from './relay.ts';
import { ask, NODES, READ_ONLY, type Forward, type RpcAnswer } from './nodes.ts';
import type { NewRow, Store } from './store.ts';
import { checkTicket, precheck, type Keys } from './verify.ts';

export interface Env {
  store: Store;
  contract: `0x${string}`;
  genesis: number;
  keys: Keys;
  forward: Forward;
  /** Keys of the linking test's baseline. Empty outside a test run. */
  apiKeys: ReadonlySet<string>;
  issuer: Issuer | null;
  /** Pays for visitors with test money. Absent where nothing can be sent. */
  relay?: Relay | null;
  isExit: (ip: string) => boolean | null;
  /** Settles when the list of exits that is being read has arrived, or has failed to. */
  exitsRead?: () => Promise<unknown>;
  now: () => number;
  sweepSecret?: string;
}
const CONTRACT_CHAIN = 97;
const EPOCH_S = 60 * 86_400;
const MAX_BODY = 128 * 1024;
const MAX_CALLS = 5;
export const FEE_PERCENTILES = [5, 10, 20, 25, 30, 50, 60, 75, 90, 95];

class Refused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

/** Headers the host adds are the host's words, not the caller's. The credential has columns of its own. */
const HOST_HEADERS = /^(x-vercel-|x-forwarded-|x-real-ip$|x-invocation-id$|x-.*-projects$|forwarded$|authorization$|x-api-key$|cookie$)/;

function readBody(text: string): { calls: (Call & { id: unknown })[]; single: boolean } {
  if (text.length > MAX_BODY) throw new Refused(413, 'request too large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Refused(400, 'not JSON');
  }
  const single = !Array.isArray(body);
  const list = (single ? [body] : body) as (Call & { id: unknown })[];
  if (list.length < 1 || list.length > MAX_CALLS) throw new Refused(400, `one to ${MAX_CALLS} calls`);
  for (const c of list) {
    if (typeof c !== 'object' || c === null || typeof c.method !== 'string' || !Array.isArray(c.params)) throw new Refused(400, 'not a JSON-RPC call');
    if (!SERVED.has(c.method)) throw new Refused(400, `method not served: ${c.method.slice(0, 60)}`);
  }
  return { calls: list.map(({ id, method, params }) => ({ id, method, params })), single };
}

export function createGateway(env: Env): (req: Request) => Promise<Response> {
  let epoch: { value: number; at: number } | null = null;
  /** The epoch comes from the time of the latest finalized block, not from this machine's clock. */
  async function currentEpoch(): Promise<number> {
    if (!epoch || env.now() - epoch.at > 30_000) {
      const block = await ask<{ timestamp: string }>(CONTRACT_CHAIN, 'eth_getBlockByNumber', ['finalized', false], env.forward);
      epoch = { value: Math.floor((Number(block.timestamp) - env.genesis) / EPOCH_S), at: env.now() };
    }
    return epoch.value;
  }

  const heads = new Map<number, { at: number; body: Promise<unknown> }>();
  function head(chain: number): Promise<unknown> {
    const old = heads.get(chain);
    if (old && env.now() - old.at < 3000) return old.body;
    const calls = [
      ['eth_getBlockByNumber', ['latest', false]],
      ['eth_gasPrice', []],
      ['eth_feeHistory', ['0x14', 'latest', FEE_PERCENTILES]],
    ].map(([method, params], id) => ({ id, method, params }) as Call & { id: unknown });
    const body = env.forward(chain, calls).then(([block, gasPrice, feeHistory]) => {
      if (block!.error || gasPrice!.error) throw new Error('head failed');
      return { chain, block: block!.result, gasPrice: gasPrice!.result, feeHistory: feeHistory!.result ?? null };
    });
    heads.set(chain, { at: env.now(), body });
    body.catch(() => heads.delete(chain));
    return body;
  }

  let publicCopy: { at: number; body: Promise<unknown> } | null = null;

  return async (req) => {
    const t = env.now();
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '');
    const h = req.headers;
    const ip = h.get('x-real-ip') ?? '';
    const ref = randomUUID();
    const row: NewRow = {
      ref,
      t_ms: t,
      src_ip: ip,
      is_exit: env.isExit(ip),
      country: h.get('x-vercel-ip-country'),
      as_number: Number(h.get('x-vercel-ip-as-number')) || null,
      ja4: h.get('x-vercel-ja4-digest'),
      headers: Object.fromEntries([...h].filter(([k]) => !HOST_HEADERS.test(k))),
      body_bytes: 0,
      chain: 0,
      method: '',
      calls: [],
      auth: 'none',
      api_key: null,
      ticket_epoch: null,
      ticket_serial: null,
      ticket_sig: null,
      status: 0,
      upstream_ms: null,
    };
    const answer = async (status: number, body: unknown) => {
      row.status = status;
      row.is_exit ??= env.isExit(ip); // the list may have arrived meanwhile
      // The answer exists by now: a log that will not write must not be reported as a node that did not answer.
      await env.store.log(row).catch((e: unknown) => console.error(ref, 'log write failed', e instanceof Error ? e.message : e));
      return json(status, body, { 'x-request-id': ref });
    };

    try {
      const rpc = /^\/api\/rpc\/(\d+)$/.exec(path);
      const headOf = /^\/api\/head\/(\d+)$/.exec(path);
      row.chain = Number(rpc?.[1] ?? headOf?.[1] ?? 0);
      if ((rpc || headOf) && !Object.hasOwn(NODES, row.chain)) throw new Refused(404, 'chain not served');

      if (headOf && req.method === 'GET') {
        row.method = 'head';
        const block = (await head(row.chain)) as object;
        if (!url.searchParams.has('seen')) return await answer(200, block);
        // `?seen`: the caller also gets the row about this very request, the same object that goes into the log. A gateway that has just
        // started waits for its list of exits first, three seconds at most, or the row would say that it does not know.
        if (row.is_exit === null && env.exitsRead) await Promise.race([env.exitsRead(), new Promise((r) => setTimeout(r, 3000))]);
        return await answer(200, { ...block, seen: row });
      }
      if (rpc && req.method === 'POST') return await ride(req, row, answer);

      const issue = /^\/api\/issue\/(\d{1,18})$/.exec(path);
      if (issue && req.method === 'POST') {
        row.method = 'issue';
        row.chain = CONTRACT_CHAIN;
        if (!env.issuer || (env.relay && !(await env.relay.onSale()))) throw new Refused(503, 'the contract is not on this chain yet');
        const { status, ...body } = await env.issuer.issue(BigInt(issue[1]!));
        return await answer(status, body);
      }
      if (path === '/api/order' && req.method === 'POST') {
        row.method = 'order';
        row.chain = CONTRACT_CHAIN;
        if (!env.relay) throw new Refused(503, 'the contract is not on this chain yet');
        const text = await req.text();
        row.body_bytes = Buffer.byteLength(text);
        if (text.length > MAX_BODY) throw new Refused(413, 'request too large');
        const { status, ...body } = await env.relay.order(text);
        return await answer(status, body);
      }
      if (path === '/api/issue-sweep' && req.method === 'GET') {
        if (!env.sweepSecret || h.get('authorization') !== `Bearer ${env.sweepSecret}`) return json(401, { error: 'not for you' });
        // Before the contract is on the chain there are no books to read, and the purge still has to run.
        if (!env.issuer || (env.relay && !(await env.relay.onSale()))) {
          await env.store.purge(t);
          return json(200, { issued: [] });
        }
        return json(200, await env.issuer.sweep());
      }
      if (path === '/api/log/row' && req.method === 'GET') {
        // Only the holder of a spent ticket can name its serial. The full ticket is checked, not just the number.
        const v = checkTicket(h.get('authorization') ?? '', { chainId: CONTRACT_CHAIN, contract: env.contract }, env.keys, await currentEpoch());
        const found = v.ok ? await env.store.rowOf(v.ticket.serial) : null;
        return found ? json(200, found) : json(404, { error: 'no ride with this ticket' });
      }
      if (path === '/api/log' && req.method === 'GET') {
        if (!publicCopy || t - publicCopy.at > 60_000) publicCopy = { at: t, body: env.store.publicLog(t - 86_400_000) };
        return json(200, { fields: 'minute, chain, method; nothing else is published', rows: await publicCopy.body });
      }
      if (path === '/api/health' && req.method === 'GET') {
        const current = await currentEpoch();
        const onSale = env.relay ? await env.relay.onSale() : false;
        return json(200, { epoch: current, contract: env.contract, contractChain: CONTRACT_CHAIN, chains: Object.keys(NODES).map(Number), issuing: env.issuer !== null, onSale, ...(onSale ? { funded: await env.relay!.funded(), left: await env.relay!.left() } : {}) });
      }
      return json(404, { error: 'not found' });
    } catch (e) {
      const status = e instanceof Refused ? e.status : 502;
      const message = e instanceof Refused ? e.message : 'the node behind the gateway did not answer';
      if (!(e instanceof Refused)) console.error(ref, e instanceof Error ? e.message : e);
      return answer(status, { error: message }).catch(() => json(503, { error: 'the store did not answer' }));
    }
  };

  async function ride(req: Request, row: NewRow, answer: (status: number, body: unknown) => Promise<Response>): Promise<Response> {
    const text = await req.text();
    row.body_bytes = Buffer.byteLength(text);
    const header = req.headers.get('authorization') ?? '';
    const apiKey = req.headers.get('x-api-key');
    let ticket: { epoch: number; serial: Uint8Array } | null = null;

    if (apiKey !== null) {
      if (!env.apiKeys.has(apiKey)) throw new Refused(401, 'unknown key');
      row.auth = 'key';
      row.api_key = apiKey;
    } else {
      const current = await currentEpoch();
      const pre = precheck(header, env.keys, current);
      if (!pre.ok) throw new Refused(pre.status, pre.status === 410 ? 'epoch over' : 'bad ticket');
      if (await env.store.isSpent(pre.epoch, pre.serial)) throw new Refused(409, 'ticket already used');
      const v = checkTicket(header, { chainId: CONTRACT_CHAIN, contract: env.contract }, env.keys, current);
      if (!v.ok) throw new Refused(v.status, 'bad ticket');
      ticket = v.ticket;
      row.auth = 'ticket';
      row.ticket_epoch = v.ticket.epoch;
      row.ticket_serial = v.ticket.serial;
      row.ticket_sig = v.ticket.signature.toBytes(true);
    }
    // The body is read before the ticket burns, so a malformed request costs nothing.
    const { calls, single } = readBody(text);
    row.calls = calls;
    row.method = calls.map((c) => c.method).join('+');
    if (READ_ONLY.has(row.chain) && calls.some((c) => c.method === 'eth_sendRawTransaction')) throw new Refused(403, 'this chain is served for reading only');
    // Test gas: refused, when it can be, before the ticket burns.
    const drip = calls.find((c) => c.method === 'farebox_drip');
    if (drip) {
      if (!env.relay || !(await env.relay.onSale())) throw new Refused(503, 'this gateway gives no gas at the moment');
      if (row.chain !== CONTRACT_CHAIN || calls.length !== 1 || !ticket) throw new Refused(400, 'farebox_drip goes alone, with a ticket, on chain 97');
      const refusal = await env.relay.dripRefusal((drip.params as unknown[])[0]);
      if (refusal) throw new Refused(refusal.status, refusal.error);
    }
    if (ticket && !(await env.store.burn(ticket.epoch, ticket.serial))) throw new Refused(409, 'ticket already used');
    if (drip) {
      try {
        const result = await env.relay!.drip((drip.params as `0x${string}`[])[0]!);
        const a = { jsonrpc: '2.0', id: drip.id, result };
        return await answer(200, single ? a : [a]);
      } catch (e) {
        if (e instanceof CapReached) throw new Refused(429, e.message);
        throw new Refused(502, 'the test gas was not sent; the ticket is spent');
      }
    }

    const t = performance.now();
    let answers: RpcAnswer[];
    try {
      answers = await env.forward(row.chain, calls);
    } catch {
      row.upstream_ms = Math.round(performance.now() - t);
      throw new Refused(502, 'the node behind the gateway did not answer; the ticket is spent');
    }
    row.upstream_ms = Math.round(performance.now() - t);
    return answer(200, single ? answers[0] : answers);
  }
}
