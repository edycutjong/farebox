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
  | { type: 'bypass'; id: number };
export type Ready = { type: 'ready'; exitIp: string; exitAddress: string | null; setupMs: number; readyMs: number };
type Reply =
  | { type: 'response'; id: number; status: number; body: string; ms: number }
  | { type: 'error'; id: number; reason: string; state: string; ms: number }
  | { type: 'bypass'; id: number; result: BypassResult };
export type FromWorker = Ready | { type: 'failed'; reason: string; ms: number } | Reply;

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

  #ask(m: { type: 'bypass' } | { type: 'fetch'; url: string; init: LaneInit; timeoutMs: number }): Promise<Reply> {
    // There is no fallback: without a lane there is no request.
    if (this.#dead) return Promise.reject(new LaneError('lane died'));
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#child.send({ ...m, id }, (error) => {
        if (error && this.#waiting.delete(id)) reject(new LaneError('lane died'));
      });
    });
  }

  async fetch(url: string, init: LaneInit = {}, timeoutMs = 30_000): Promise<{ status: number; body: string; ms: number }> {
    const r = await this.#ask({ type: 'fetch', url, init, timeoutMs });
    if (r.type !== 'response') throw new LaneError('unexpected reply');
    return { status: r.status, body: r.body, ms: r.ms };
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
