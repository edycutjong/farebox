/** How `farebox status` and friends talk to a running client: a socket file only you can open. Not a network socket. */
import { chmodSync, existsSync, unlinkSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { readText } from './endpoint.ts';

export function serveControl(path: string, commands: Record<string, (args: Record<string, string>) => unknown>): Server {
  if (existsSync(path)) unlinkSync(path);
  const server = createServer((req, res) => {
    void (async () => {
      try {
        const { command, args } = JSON.parse(await readText(req)) as { command: string; args: Record<string, string> };
        if (!Object.hasOwn(commands, command)) throw new Error(`no such command: ${command}`);
        res.end(JSON.stringify({ ok: await commands[command]!(args) }));
      } catch (e) {
        res.end(JSON.stringify({ error: e instanceof Error ? e.message : 'the command failed' }));
      }
    })();
  });
  return server.listen(path, () => chmodSync(path, 0o600));
}

export function callControl(path: string, command: string, args: Record<string, string> = {}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: path, method: 'POST', path: '/' }, (res) => {
      void readText(res).then((t) => {
        const r = JSON.parse(t) as { ok?: unknown; error?: string };
        if (r.error !== undefined) reject(new Error(r.error));
        else resolve(r.ok);
      }, reject);
    });
    req.on('error', () => reject(new Error('farebox is not running. Start it with: farebox run')));
    req.end(JSON.stringify({ command, args }));
  });
}
