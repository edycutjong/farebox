/** The gateway's ticket check. It holds the secret key, so one multiplication replaces the pairing. */
import { timingSafeEqual } from 'node:crypto';
import { decodeHeader, hashTicket, splitHeader, type Domain, type Ticket } from '@farebox/client/tickets';

export type Verdict = { ok: true; ticket: Ticket } | { ok: false; status: 401 | 410 };
export type Keys = ReadonlyMap<number, bigint>;

/** Everything that can be refused without curve work. @param current the epoch of the latest finalized block */
export function precheck(header: string, keys: Keys, current: number): { ok: true; epoch: number; serial: Uint8Array } | { ok: false; status: 401 | 410 } {
  // An epoch that could not be read must never let a ticket through.
  if (!Number.isInteger(current) || current < 0) return { ok: false, status: 401 };
  let split;
  try {
    split = splitHeader(header);
  } catch {
    return { ok: false, status: 401 };
  }
  // Good in its own epoch and the next one, never before its epoch opens.
  if (current > split.epoch + 1) return { ok: false, status: 410 };
  if (current < split.epoch || !keys.has(split.epoch)) return { ok: false, status: 401 };
  return { ok: true, epoch: split.epoch, serial: split.serial };
}

/** The curve check: decode, subgroup, then a constant-time compare with the signature the key would give. */
export function checkTicket(header: string, domain: Omit<Domain, 'epoch'>, keys: Keys, current: number): Verdict {
  const pre = precheck(header, keys, current);
  if (!pre.ok) return pre;
  let ticket: Ticket;
  try {
    ticket = decodeHeader(header);
  } catch {
    return { ok: false, status: 401 };
  }
  const expected = hashTicket({ ...domain, epoch: ticket.epoch }, ticket.serial).multiply(keys.get(ticket.epoch)!);
  if (!timingSafeEqual(expected.toBytes(true), ticket.signature.toBytes(true))) return { ok: false, status: 401 };
  return { ok: true, ticket };
}
