import { createSocket } from 'node:dgram';
import { lookup, Resolver } from 'node:dns/promises';
import { createServer, type AddressInfo } from 'node:net';
import { afterEach, expect, test } from 'vitest';
import { BypassCheck, supportsBypassCheck } from '../src/bypass.ts';

let check: BypassCheck | undefined;
afterEach(() => check?.stop());

async function local(run: (port: number) => Promise<void>) {
  const server = createServer((s) => s.end('HTTP/1.1 200 OK\r\ncontent-length: 0\r\nconnection: close\r\n\r\n')).listen(0);
  try {
    await run((server.address() as AddressInfo).port);
  } finally {
    server.close();
  }
}

test('a direct fetch after setup is caught, with its host name', async () => {
  await local(async (port) => {
    check = new BypassCheck();
    check.phase = 'app';
    await fetch(`http://localhost:${port}`).catch(() => {});
    expect(check.result().bypass).toEqual([`localhost:${port}`]);
  });
});

test('hosts of the setup phase stay allowed, the baseline phase is not counted', async () => {
  await local(async (port) => {
    check = new BypassCheck();
    await fetch(`http://localhost:${port}`).catch(() => {});
    check.phase = 'app';
    await fetch(`http://localhost:${port}`).catch(() => {});
    check.phase = 'baseline';
    await fetch(`http://127.0.0.1:${port}`).catch(() => {});
    expect(check.result()).toMatchObject({ tunnelHosts: [`localhost:${port}`], bypass: [] });
    expect(check.connections).toHaveLength(3);
  });
});

test('another port of a tunnel host, and any UDP socket, is a bypass', async () => {
  await local(async (port) => {
    check = new BypassCheck();
    await fetch(`http://localhost:${port}`).catch(() => {});
    createSocket('udp4').close();
    check.phase = 'app';
    await fetch('http://localhost:59999').catch(() => {});
    createSocket('udp4').close();
    expect(check.result().bypass).toEqual(['localhost:59999', 'udp:0']);
  });
});

test('an attempt that is refused still counts', async () => {
  check = new BypassCheck('app');
  await fetch('http://127.0.0.1:59999').catch(() => {});
  expect(check.result().bypass).toContain('127.0.0.1:59999');
});

test('a name lookup without a connection is caught: through the system, and past it with a query of its own', async () => {
  check = new BypassCheck();
  await lookup('tunnel.invalid').catch(() => {});
  check.phase = 'app';
  await lookup('tunnel.invalid').catch(() => {}); // the tunnel looks its own hosts up again when it reconnects
  await lookup('wallet.invalid').catch(() => {});
  const resolver = new Resolver({ timeout: 50, tries: 1 });
  resolver.setServers(['127.0.0.1:59998']); // nobody listens there: the attempt is what counts
  await resolver.resolve4('tunnel.invalid').catch(() => {});
  expect(check.result().bypass).toEqual(['name lookup of wallet.invalid', 'name lookup of tunnel.invalid']);
  expect(check.result().lookups.map((l) => l.by)).toEqual(['system', 'system', 'system', 'query']);
});

test('knows which Node versions hide sockets', () => {
  expect(['22.16.0', '24.1.0', '23.9.0', '20.19.0'].map(supportsBypassCheck)).toEqual([false, false, false, false]);
  expect(['22.17.0', '24.2.0', '25.0.0'].map(supportsBypassCheck)).toEqual([true, true, true]);
});
