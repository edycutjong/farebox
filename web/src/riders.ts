/**
 * The people of the recorded run who own four wallets, once with an API key and once with tickets, and some strangers.
 * Cut from the node's own logs at build time, so that the front page can show them without loading a megabyte of log first.
 */
import { parseLog } from '../../report/src/linking/log.ts';
import { short, type Stub } from './paper.ts';

export interface Ride {
  /** UTC, as the node wrote it. */
  at: string;
  wallet: string;
  method: string;
  from: string;
}
export interface Rider {
  key: string;
  exit: string;
  /** The four wallets, in the order of the node's log: how each was asked about with the key, and later with a ticket. */
  keyed: Ride[];
  ticketed: (Ride & { serial: string })[];
  /** Every ticket these four wallets spent in that later run, and the exits they came from. */
  paid: number;
  exits: number;
}
export interface Riders {
  riders: Rider[];
  others: Stub[];
  paidRows: number;
  /** When each of the two runs started, UTC. */
  keyRun: string;
  ticketRun: string;
}

/** What a row asked: its first call, and how many more came with it. */
export const asks = (method: string) => {
  const calls = method.split('+');
  return calls.length > 1 ? `${calls[0]} +${calls.length - 1}` : method;
};

export function readRiders(keyLog: string, ticketLog: string, truthCsv: string): Riders {
  const who = new Map(truthCsv.split('\n').slice(1).filter(Boolean).map((l) => l.split(',') as [string, string]));
  const read = (text: string) =>
    parseLog(text).flatMap((r) => {
      const asked = JSON.stringify(r.calls).toLowerCase();
      const wallet = [...who.keys()].find((w) => asked.includes(w.slice(2)));
      const at = new Date(r.t_ms).toISOString();
      return wallet ? [{ at: at.slice(11, 19), day: at, wallet, method: asks(r.method), from: r.src_ip, key: r.api_key, serial: r.ticket_serial }] : [];
    });
  const keyed = read(keyLog).filter((r) => r.key);
  const ticketed = read(ticketLog).filter((r): r is typeof r & { serial: string } => !!r.serial);
  const owned = (key: string) => [...new Set(keyed.filter((r) => r.key === key).map((r) => r.wallet))];
  const ride = ({ at, wallet, method, from }: Ride): Ride => ({ at, wallet, method, from });

  const riders = [...new Set(keyed.map((r) => r.key!))]
    .map((key) => ({ key, wallets: owned(key) }))
    .filter(({ wallets }) => wallets.length === 4)
    .map(({ key, wallets }): Rider => {
      const exits = new Set(keyed.filter((r) => r.key === key).map((r) => r.from));
      if (exits.size !== 1) throw new Error(`${key} used ${exits.size} exits, the card has room for one`);
      const later = ticketed.filter((r) => wallets.includes(r.wallet));
      return {
        key,
        exit: [...exits][0]!,
        keyed: wallets.map((w) => ride(keyed.find((r) => r.wallet === w)!)),
        ticketed: wallets.map((w) => ticketed.find((r) => r.wallet === w)!).map((r) => ({ ...ride(r), serial: r.serial })),
        paid: later.length,
        exits: new Set(later.map((r) => r.from)).size,
      };
    });
  // Strangers: one stub for each wallet of somebody with fewer wallets, in the order of the log.
  const mine = new Set(riders.flatMap((r) => r.keyed.map((k) => k.wallet)));
  const others = ticketed.filter((r, i) => !mine.has(r.wallet) && ticketed.findIndex((x) => x.wallet === r.wallet) === i).map((r): Stub => ({ serial: r.serial, wallet: short(r.wallet), note: r.method }));
  return { riders, others: others.slice(0, 20), paidRows: ticketed.length, keyRun: keyed[0]!.day, ticketRun: ticketed[0]!.day };
}
