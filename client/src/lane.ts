/** The main process's handle on a lane. It speaks to the worker over IPC and opens no socket itself. */
import { fork, type ChildProcess } from 'node:child_process';
import type { BypassResult } from './bypass.ts';

export interface LaneInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}
export type ToWorker =
  | { type: 'fetch'; id: number; url: string; init: LaneInit; timeoutMs: number }
  | { type: 'probe'; id: number }
  | { type: 'bypass'; id: number };
export type Ready = { type: 'ready'; exitIp: string; exitAddress: string | null; setupMs: number; readyMs: number; options: unknown };
type Reply =
  | { type: 'response'; id: number; status: number; body: string; ms: number; ref: string | null }
  | { type: 'probe'; id: number; exitIp: string }
  | { type: 'error'; id: number; reason: string; state: string; ms: number }
  | { type: 'bypass'; id: number; result: BypassResult };
export type FromWorker = Ready | { type: 'failed'; reason: string; ms: number } | Reply;

const GRACE_MS = 2_000;
export const PROBE_MS = 20_000;

export class LaneError extends Error {
  override name = 'LaneError';
}

export class Lane {
  readonly #child: ChildProcess;
  readonly #waiting = new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>();
  #next = 1;
  #dead = false;
  /** Resolves when the exit has answered a request. Rejects when the tunnel fails, is silent or takes too long. */
  readonly ready: Promise<Ready>;

  constructor(startTimeoutMs = 60_000, worker: URL = new URL('./lane-worker.ts', import.meta.url)) {
    this.#child = fork(worker, { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new LaneError('start timed out'));
        this.close();
      }, startTimeoutMs);
      this.#child.on('message', (m: FromWorker) => {
        if (m.type === 'ready') resolve(m);
        else if (m.type === 'failed') reject(new LaneError(m.reason));
        else {
          const w = this.#waiting.get(m.id);
          this.#waiting.delete(m.id);
          if (m.type === 'error') w?.reject(new LaneError(`${m.reason} (tunnel ${m.state})`));
          else w?.resolve(m);
        }
        if (m.type === 'ready' || m.type === 'failed') clearTimeout(timer);
      });
      this.#child.on('exit', () => {
        clearTimeout(timer);
        this.#dead = true;
        reject(new LaneError('lane died'));
        for (const w of this.#waiting.values()) w.reject(new LaneError('lane died'));
        this.#waiting.clear();
      });
    });
    this.ready.catch(() => {}); // a caller that never waits for it must not crash the process
  }

  async #ask(m: { type: 'bypass' | 'probe' } | { type: 'fetch'; url: string; init: LaneInit; timeoutMs: number }): Promise<Reply> {
    // There is no fallback: without a lane there is no request.
    await this.ready; // the deadline below must not run while the tunnel still starts
    if (this.#dead) throw new LaneError('lane died');
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      // The worker keeps the real deadline. If it hangs so badly that it misses it, the whole lane is closed.
      const limit = (m.type === 'fetch' ? m.timeoutMs : m.type === 'probe' ? PROBE_MS : 0) + GRACE_MS;
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new LaneError('lane does not answer'));
        this.close();
      }, limit);
      const settle =
        <T>(f: (value: T) => void) =>
        (value: T) => {
          clearTimeout(timer);
          f(value);
        };
      this.#waiting.set(id, { resolve: settle(resolve), reject: settle(reject) });
      this.#child.send({ ...m, id }, (error) => {
        const w = this.#waiting.get(id);
        if (error && this.#waiting.delete(id)) w?.reject(new LaneError('lane died'));
      });
    });
  }

  async fetch(url: string, init: LaneInit = {}, timeoutMs = 30_000): Promise<{ status: number; body: string; ms: number; ref: string | null }> {
    const r = await this.#ask({ type: 'fetch', url, init, timeoutMs });
    if (r.type !== 'response') throw new LaneError('unexpected reply');
    return { status: r.status, body: r.body, ms: r.ms, ref: r.ref };
  }

  /** Asks an echo service through the tunnel. Rejects when the exit has gone silent. */
  async probe(): Promise<string> {
    const r = await this.#ask({ type: 'probe' });
    if (r.type !== 'probe') throw new LaneError('unexpected reply');
    return r.exitIp;
  }

  async bypass(): Promise<BypassResult> {
    const r = await this.#ask({ type: 'bypass' });
    if (r.type !== 'bypass') throw new LaneError('unexpected reply');
    return r.result;
  }

  close(): void {
    this.#child.kill('SIGKILL');
  }
}
