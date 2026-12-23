/** Chromium's own network log (`--log-net-log`): everything the whole browser asked for, whatever a page says about itself. */
import { readFileSync } from 'node:fs';

interface Entry { type: number; phase: number; time: string; source: { id: number }; params?: Record<string, unknown> }
export interface Asked {
  /** Milliseconds, on the clock of `Date.now()`. */
  at: number;
  url: URL;
  /** False when the browser took the answer from its own cache and nothing left the machine. */
  left: boolean;
}

export function readNetlog(file: string): { asked: Asked[]; lookups: string[]; sockets: number; udp: number } {
  // A browser that is still closing leaves the list open.
  const log = JSON.parse(readFileSync(file, 'utf8').replace(/,\s*$/, ']}')) as { constants: { logEventTypes: Record<string, number>; timeTickOffset: string }; events: Entry[] };
  const names = Object.fromEntries(Object.entries(log.constants.logEventTypes).map(([k, v]) => [v, k]));
  const of = (n: string) => log.events.filter((e) => names[e.type] === n && e.params);
  // The headers go out on HTTP/1, HTTP/2 or QUIC; each writes a line of its own, under the request it belongs to. A WebSocket has its handshake there.
  const sent = new Set(log.events.filter((e) => /^HTTP_TRANSACTION_(HTTP2_|QUIC_)?SEND_REQUEST_HEADERS$/.test(names[e.type] ?? '')).map((e) => e.source.id));
  // The same request can appear under both names, with one number.
  const asked = [...new Map([...of('URL_REQUEST_START_JOB'), ...of('CORS_REQUEST')].map((e) => [`${e.source.id} ${String(e.params!.url)}`, e])).values()]
    .filter((e) => /^(https?|wss?):/.test(String(e.params!.url)))
    .map((e) => ({ at: Number(log.constants.timeTickOffset) + Number(e.time), url: new URL(String(e.params!.url)), left: sent.has(e.source.id) }));
  return {
    asked,
    lookups: [...new Set(log.events.filter((e) => e.params?.host && names[e.type]?.startsWith('HOST_RESOLVER')).map((e) => String(e.params!.host).replace(/^\w+:\/\//, '')))].sort(),
    // Phase 1 is the start of an event. UDP "connects" only pick a route; what counts there is whether a byte was sent.
    sockets: of('TCP_CONNECT_ATTEMPT').filter((e) => e.phase === 1).length,
    udp: of('UDP_BYTES_SENT').length,
  };
}
