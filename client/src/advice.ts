/** RIDE or WAIT, with the reason. Advice for a wallet the node has never seen; wallets it knows need no waiting. */
import type { StoredBook } from './books.ts';

/** Our own 24 test buyers. Their books hide nobody, so the client takes them out of the count. */
export { HOUSE } from './house.ts';

export interface Crowd {
  epoch: number;
  /** New buyers of each epoch, and how many of ours are among those served after a given number. */
  newBuyers: Record<number, number>;
  houseNumbers: Record<number, number[]>;
  epochStartedAt: number;
  keysAgree: boolean;
}
export interface Advice {
  verdict: 'RIDE' | 'WAIT';
  reasons: string[];
}
const WEEK = 7 * 86_400_000;

export function advise(o: { book: StoredBook | null; crowd: Crowd | null; crowdError?: string; sharedLaneReady: boolean; ticketsLeft: number; bypass: readonly string[]; now: number }): Advice {
  const reasons: string[] = [];
  if (o.bypass.length) reasons.push(`a connection went around the mixnet: ${o.bypass.join(', ')}`);
  if (o.ticketsLeft === 0) reasons.push('no tickets');
  if (!o.sharedLaneReady) reasons.push('the first tunnel is not up yet');
  if (!o.crowd) reasons.push(`the contract could not be read at two public nodes${o.crowdError ? `: ${o.crowdError}` : ''}`);
  else if (!o.crowd.keysAgree) reasons.push('two public nodes show different epoch keys. Do not ride');
  if (o.book && o.crowd) {
    const { book, crowd } = o;
    const total = crowd.newBuyers[book.epoch] ?? 0;
    // A book bought ahead starts together with everyone who holds tickets for that epoch, so all of them count.
    const from = book.epoch > 0 && book.notBefore !== null && book.notBefore < crowd.epochStartedAt ? 0 : (book.newBuyersAtIssue ?? 0);
    const ours = (crowd.houseNumbers[book.epoch] ?? []).filter((n) => n > from).length;
    const since = total - from - ours;
    if (book.epoch > crowd.epoch) reasons.push(`these tickets are good from epoch ${book.epoch} on`);
    if (since < book.waitFor) reasons.push(`${since} new buyers since you, at least 20 needed and a secret number more${ours ? `; our ${ours} test buyers are not counted` : ''}`);
    if (book.notBefore !== null && o.now < book.notBefore) reasons.push('issued less than an hour ago');
    if (book.epoch < crowd.epoch && o.now - crowd.epochStartedAt > WEEK) reasons.push('few people still hold tickets of the last epoch');
  }
  return { verdict: reasons.length ? 'WAIT' : 'RIDE', reasons };
}
