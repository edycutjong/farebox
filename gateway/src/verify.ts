/** The gateway's ticket check. It holds the secret key, so one multiplication replaces the pairing. */
import { timingSafeEqual } from 'node:crypto';
import { decodeHeader, hashTicket, type Domain, type Ticket } from '@farebox/client/tickets';

export type Verdict = { ok: true; ticket: Ticket } | { ok: false; status: 401 | 410 };

/** @param keys secret keys by epoch @param current the epoch of the latest finalized block */
export function checkTicket(
  header: string,
  domain: Omit<Domain, 'epoch'>,
  keys: ReadonlyMap<number, bigint>,
  current: number,
): Verdict {
  // An epoch that could not be read must never let a ticket through.
  if (!Number.isInteger(current) || current < 0) return { ok: false, status: 401 };
  let ticket: Ticket;
  try {
    ticket = decodeHeader(header);
  } catch {
    return { ok: false, status: 401 };
  }
  // Good in its own epoch and the next one, never before its epoch opens.
  if (current > ticket.epoch + 1) return { ok: false, status: 410 };
  const key = keys.get(ticket.epoch);
  if (current < ticket.epoch || key === undefined) return { ok: false, status: 401 };
  const expected = hashTicket({ ...domain, epoch: ticket.epoch }, ticket.serial).multiply(key);
  if (!timingSafeEqual(expected.toBytes(true), ticket.signature.toBytes(true))) return { ok: false, status: 401 };
  return { ok: true, ticket };
}
