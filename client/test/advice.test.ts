import { expect, test } from 'vitest';
import { advise, type Crowd } from '../src/advice.ts';
import type { StoredBook } from '../src/books.ts';
import { crowdToWaitFor, waitAfterIssue } from '../src/clock.ts';

const now = 1_800_000_000_000;
const book: StoredBook = { epoch: 0, buyer: '0x', id: '1', buyTx: null, issueTx: null, status: 'good', newBuyersAtIssue: 5, waitFor: 26, notBefore: now - 1, tickets: [] };
const crowd = (n: number, house: number[] = []): Crowd => ({ epoch: 0, newBuyers: { 0: n }, houseNumbers: { 0: house }, epochStartedAt: now - 1e9, keysAgree: true });
const ask = (over: Partial<Parameters<typeof advise>[0]> = {}) => advise({ book, crowd: crowd(40), sharedLaneReady: true, ticketsLeft: 50, bypass: [], now, ...over });

test('RIDE when enough new people were served after you', () => expect(ask()).toEqual({ verdict: 'RIDE', reasons: [] }));
test.each([
  ['too few people', { crowd: crowd(30) }, '25 new buyers since you'],
  ['our own test buyers do not count', { crowd: crowd(40, Array.from({ length: 24 }, (_, i) => i + 1)) }, '16 new buyers since you'],
  ['just issued', { book: { ...book, notBefore: now + 1 } }, 'issued less than an hour ago'],
  ['no tickets', { ticketsLeft: 0 }, 'no tickets'],
  ['no tunnel', { sharedLaneReady: false }, 'tunnel'],
  ['a bypass', { bypass: ['x:443'] }, 'around the mixnet: x:443'],
  ['nodes disagree', { crowd: { ...crowd(40), keysAgree: false } }, 'different epoch keys'],
  ['unreadable contract', { crowd: null, crowdError: 'nothing answers' }, 'nothing answers'],
  ['next epoch', { book: { ...book, epoch: 1 } }, 'good from epoch 1'],
  ['leftovers', { crowd: { ...crowd(40), epoch: 1 } }, 'last epoch'],
])('WAIT: %s', (_, over, reason) => {
  const a = ask(over);
  expect(a.verdict).toBe('WAIT');
  expect(a.reasons.join()).toContain(reason);
});
test('the secret part is 0 to 20 people, and 10 to 60 minutes', () => {
  expect([crowdToWaitFor(() => 0), crowdToWaitFor(() => 0.9999)]).toEqual([20, 40]);
  expect([waitAfterIssue(() => 0), waitAfterIssue(() => 1)]).toEqual([600_000, 3_600_000]);
});
