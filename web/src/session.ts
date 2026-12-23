/** What one visit keeps: the book and the throwaway wallets. In this tab only (sessionStorage), gone when it closes. */
import type { Hex } from 'viem';

export interface Book {
  /** The 50 `Authorization` headers. `next` is the first one that has not left this tab. */
  headers: string[];
  next: number;
  id: string;
  epoch: number;
  buyTx: Hex;
  issueTx: Hex;
  counterExit: string;
}
/** A purchase that is on the chain and not yet a book here: enough to finish it after a reload. The blinding numbers stay in this tab. */
export interface Pending {
  /** Unknown while the answer to the order has not arrived: the book is then looked up by the hash of its points. */
  id?: string;
  epoch: number;
  buyTx?: Hex;
  pointsHash: Hex;
  /** The order's own deadline, in seconds: after it (and a margin) an order that bought nothing never will. */
  deadline: number;
  /** Set once the operator has said it issued. */
  issueTx: Hex | null;
  counterExit: string;
  sealed: { serial: Hex; r: string }[];
}
export interface Seat {
  key: Hex;
  dripped: boolean;
  sent: Hex | null;
  /** The signed transfer, kept before it leaves. Sending the same bytes again cannot pay twice. */
  raw?: Hex;
  done: boolean;
  /** What the chain said about the transfer, once it said something. */
  outcome?: 'confirmed' | 'reverted';
  /** The headers this wallet's rides spent, to read the node's rows back. */
  used: string[];
  /** The newest issued book when this wallet was first seen: the simplest timing guess. Read after the ride. */
  guess: string | null;
  /** When the gateway first saw this wallet, by its own clock. */
  seenAt?: number;
  startedAt: number;
  /** Every exit this wallet rode from. */
  exits?: string[];
}

const read = <T>(key: string): T | null => {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => sessionStorage.setItem(key, JSON.stringify(value));

export const loadBook = () => read<Book>('farebox.book');
export const saveBook = (b: Book) => write('farebox.book', b);
export const loadPending = () => read<Pending>('farebox.pending');
export const savePending = (p: Pending) => write('farebox.pending', p);
export const forgetPending = () => sessionStorage.removeItem('farebox.pending');
export const loadSeat = (n: number) => read<Seat>(`farebox.seat.${n}`);
export const saveSeat = (n: number, s: Seat) => write(`farebox.seat.${n}`, s);
/** The pass in a judge's link (`/counter#judge=…`), kept for the reload that drops the address. The part after # is never sent by the browser. */
export function judgePass(): string | null {
  const given = /^#judge=([\w-]{8,64})$/.exec(location.hash)?.[1];
  if (given) sessionStorage.setItem('farebox.judge', given);
  return sessionStorage.getItem('farebox.judge');
}
export const forgetSeats = () => [1, 2].forEach((n) => sessionStorage.removeItem(`farebox.seat.${n}`));

/** How many reloads one reason has cost so far. */
export const tried = (reason: string) => read<number>(`farebox.again.${reason}`) ?? 0;

/** Counts reloads for one reason, so a page never loads itself for ever. */
export function again(reason: string, limit: number): boolean {
  const n = (read<number>(`farebox.again.${reason}`) ?? 0) + 1;
  write(`farebox.again.${reason}`, n);
  return n <= limit;
}
export const settled = (reason: string) => sessionStorage.removeItem(`farebox.again.${reason}`);

/** Written as spent before it leaves: a request that times out may still have arrived. */
export function takeTicket(): string {
  const book = loadBook();
  if (!book || book.next >= book.headers.length) throw new Error('no tickets left in this book');
  const header = book.headers[book.next++]!;
  saveBook(book);
  return header;
}
