/** Tickets on disk. A ticket is written down as spent, and flushed, before the request that carries it leaves. */
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import { bytesToHex, hexToBytes, type Hex } from 'viem';
import { decodeG1, encodeG1, encodeHeader, type Ticket } from './tickets.ts';

export interface StoredTicket {
  serial: Hex;
  /** Joins the ticket to its purchase, so it is erased once the ticket is good. */
  r: Hex | null;
  signature: Hex | null;
  state: 'sealed' | 'good' | 'spent';
}
export interface StoredBook {
  epoch: number;
  buyer: Hex;
  id: string | null;
  buyTx: Hex | null;
  issueTx: Hex | null;
  status: 'sealed' | 'bought' | 'good';
  /** The count of new buyers when this book was issued, and how many more to wait for: 20 plus a secret 0 to 20. */
  newBuyersAtIssue: number | null;
  waitFor: number;
  /** Not before this moment, a random 10 to 60 minutes after the issue. */
  notBefore: number | null;
  tickets: StoredTicket[];
}

export function writeSafely(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, 'w', 0o600);
  writeSync(fd, text);
  fsyncSync(fd);
  closeSync(fd);
  renameSync(tmp, path);
  const dir = openSync(dirname(path), 'r');
  fsyncSync(dir);
  closeSync(dir);
}

export class Books {
  readonly #path: string | null;
  readonly #now: () => number;
  readonly books: StoredBook[];
  /** Times of the last spends, for the rate in `farebox status`. Kept in memory only. */
  readonly #spends: number[] = [];

  /** @param path null keeps everything in memory: for tests and for the linking rig */
  constructor(path: string | null, now: () => number = Date.now) {
    this.#path = path;
    this.#now = now;
    this.books = path !== null && existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { books: StoredBook[] }).books : [];
  }
  save(): void {
    if (this.#path !== null) writeSafely(this.#path, JSON.stringify({ books: this.books }));
  }

  /** The next ticket of the oldest epoch, already marked as spent on disk. */
  spend(): string | null {
    const book = this.books
      .filter((b) => b.status === 'good' && b.tickets.some((t) => t.state === 'good'))
      .sort((a, b) => a.epoch - b.epoch)[0];
    const t = book?.tickets.find((x) => x.state === 'good');
    if (!book || !t) return null;
    const ticket: Ticket = { epoch: book.epoch, serial: hexToBytes(t.serial), signature: decodeG1(hexToBytes(t.signature!)) };
    t.state = 'spent';
    this.save();
    this.#spends.push(this.#now());
    return encodeHeader(ticket);
  }
  left(): number {
    return this.books.filter((b) => b.status === 'good').reduce((s, b) => s + b.tickets.filter((t) => t.state === 'good').length, 0);
  }
  spentSince(ms: number): number {
    return this.#spends.filter((t) => t >= this.#now() - ms).length;
  }
  open(book: StoredBook, tickets: readonly Ticket[]): void {
    book.tickets = tickets.map((t) => ({ serial: bytesToHex(t.serial), r: null, signature: bytesToHex(encodeG1(t.signature)), state: 'good' }));
    book.status = 'good';
    this.save();
  }
}
