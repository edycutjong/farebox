/** The clearnet path of the baseline mode. The only place in the linking test that does not use a tunnel. */
export async function direct(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  return { status: res.status, body: await res.text(), ref: res.headers.get('x-request-id') };
}
