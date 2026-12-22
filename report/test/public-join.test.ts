import { expect, test } from 'vitest';
import { join } from '../src/public-join.ts';

const minute = (m: number) => `2026-12-24T10:0${m}`;
const at = (m: number) => Date.parse(`${minute(m)}:30Z`);

test('nothing published names a wallet, and time only points where one rider was alone', () => {
  const rows = [1, 1, 2].map((m) => ({ minute: minute(m), chain: 97, method: 'eth_getBalance' }));
  const seen = [
    { wallet: '0xa', at: at(1), what: 'drip' as const },
    { wallet: '0xb', at: at(1), what: 'transfer' as const },
    { wallet: '0xc', at: at(2), what: 'drip' as const },
  ];
  expect(join(rows, seen)).toMatchObject({ extraFields: [], assignedByContent: 0, further: 3, ambiguous: 2, guessableByTime: 1 });
});

test('a row that carried more than minute, chain and method is caught', () => {
  const leaky = [{ minute: minute(1), chain: 97, method: 'eth_call', to: `0x${'a'.repeat(40)}` }];
  expect(join(leaky, [])).toMatchObject({ extraFields: ['to'], assignedByContent: 1 });
});
