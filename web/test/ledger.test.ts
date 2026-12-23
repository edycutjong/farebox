import { describe as group, expect, test } from 'vitest';
import { BOOKS, REGISTRY } from '@farebox/client/pinned';
import { describe } from '../src/ledger.ts';

const gate = 'https://farebox-bnb.vercel.app';
const node = 'https://bsc-testnet-dataseed.bnbchain.org';
const call = (method: string, params: unknown[] = []) => ({ jsonrpc: '2.0', id: 1, method, params });

group('the visit list names what each request asks', () => {
  test('by path, at our gateway', () => {
    expect(describe(`${gate}/api/order`, '{"buyer":"0x"}')).toBe('order for a book, signed by a throwaway wallet');
    expect(describe(`${gate}/api/issue/7`)).toBe('request to punch the book');
    expect(describe(`${gate}/api/head/97?seen=1`)).toBe('latest block, free');
    expect(describe(`${gate}/api/log/row`)).toBe('the row our gateway wrote about you');
  });
  test('by method, with its ticket', () => {
    expect(describe(`${gate}/api/rpc/97`, JSON.stringify(call('eth_getBalance')))).toBe('eth_getBalance, one ticket');
    expect(describe(`${gate}/api/rpc/97`, JSON.stringify(call('farebox_drip')))).toBe('test gas for the new wallet, one ticket');
  });
  test('a batch of contract reads at a public node, by contract', () => {
    const batch = [REGISTRY, BOOKS, BOOKS].map((to) => call('eth_call', [{ to, data: '0x' }, '0x1']));
    expect(describe(node, JSON.stringify(batch))).toBe('eth_call of the ERC-8004 record of the gateway and the ticket contract');
    expect(describe(node, JSON.stringify(call('eth_getBlockByNumber', ['finalized', false])))).toBe('eth_getBlockByNumber');
  });
  test('an address question has no body', () => expect(describe('https://api.ipify.org')).toBe('which address do you see?'));
});
