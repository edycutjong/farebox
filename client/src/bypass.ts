/**
 * Records every TCP connection attempt and UDP socket of this process. Start it before the Nym package loads.
 * Node publishes all sockets on these channels from 22.17 (22.x) and 24.2 (24.x) on. The check sees one thread, so every
 * process runs its own and the results are merged. It detects; it does not block.
 */
import dc from 'node:diagnostics_channel';
import type { Socket } from 'node:net';

export type Phase = 'setup' | 'app' | 'baseline';
export interface Connection {
  phase: Phase;
  host: string;
  port: number;
}
export interface BypassResult {
  tunnelHosts: string[];
  bypass: string[];
  connections: Connection[];
  /** Hosts the lane reached inside its tunnel, from the package's own trace. */
  tunnelled?: string[];
}

export function supportsBypassCheck(version = process.versions.node): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  return major === 22 ? minor >= 17 : major === 24 ? minor >= 2 : major >= 25;
}

export class BypassCheck {
  phase: Phase;
  readonly connections: Connection[] = [];
  readonly #onSocket = (message: unknown): void => {
    const { socket } = message as { socket: Socket };
    const phase = this.phase;
    let host: string | undefined;
    let seen = false;
    socket.once('lookup', (_error: unknown, _address: unknown, _family: unknown, name: string) => (host = name));
    socket.on('connectionAttempt', (ip: string, port: number) => {
      if (seen) return; // one socket tries several addresses
      seen = true;
      this.connections.push({ phase, host: host ?? ip, port });
    });
  };
  readonly #onUdp = (): void => void this.connections.push({ phase: this.phase, host: 'udp', port: 0 });

  /** A process that never opens a tunnel starts in phase `app`: then every connection is a bypass. */
  constructor(phase: Phase = 'setup') {
    if (!supportsBypassCheck()) throw new Error(`Node ${process.versions.node} hides sockets from the bypass check`);
    this.phase = phase;
    dc.subscribe('net.client.socket', this.#onSocket);
    dc.subscribe('udp.socket', this.#onUdp);
  }

  result(): BypassResult {
    const name = (c: Connection) => `${c.host}:${c.port}`;
    // Mixnet traffic uses no UDP, so a UDP socket never counts as part of the tunnel.
    const tunnel = new Set(this.connections.filter((c) => c.phase === 'setup' && c.host !== 'udp').map(name));
    const bypass = this.connections.filter((c) => c.phase === 'app' && !tunnel.has(name(c)));
    return {
      tunnelHosts: [...tunnel],
      bypass: [...new Set(bypass.map(name))],
      connections: [...this.connections],
    };
  }

  stop(): void {
    dc.unsubscribe('net.client.socket', this.#onSocket);
    dc.unsubscribe('udp.socket', this.#onUdp);
  }
}
