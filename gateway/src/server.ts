/** Runs the gateway function behind Node's own server: on the host and on a laptop. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createGateway } from './app.ts';
import { envFromProcess } from './env.ts';

export function toNode(handler: (req: Request) => Promise<Response>) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const url = new URL(req.url ?? '/', 'http://gateway');
    const original = url.searchParams.get('__path');
    if (original !== null) url.pathname = `/api/${original}`;
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const out = await handler(new Request(url, { method: req.method ?? 'GET', headers, ...(hasBody ? { body: Buffer.concat(chunks) } : {}) }));
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(await out.text());
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8600);
  createServer(toNode(createGateway(envFromProcess()))).listen(port, '127.0.0.1', () => console.log(`gateway on http://127.0.0.1:${port}`));
}
