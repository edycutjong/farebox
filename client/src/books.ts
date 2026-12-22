/** Tickets on disk. A ticket is written down as spent, and flushed, before the request that carries it leaves. */
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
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

/** Only one process at a time touches the file. A lock older than ten seconds belongs to a process that died. */
export function locked<T>(path: string, work: () => T): T {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const lock = `${path}.lock`;
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx', 0o600));
      break;
    } catch (e) {
      if ((e as { code?: string }).code !== 'EEXIST') throw e;
      const since = statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
      if (since !== undefined && Date.now() - since > 10_000) rmSync(lock, { force: true });
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    return work();
  } finally {
    rmSync(lock, { force: true });
  }
}

const STATES = ['sealed', 'good', 'spent'] as const;
const STEPS = ['sealed', 'bought', 'good'] as const;
/** Takes over what another process wrote. Things only move forward: a spent ticket never becomes good again. */
function merge(mine: StoredBook, theirs: StoredBook): void {
  for (const k of ['id', 'buyTx', 'issueTx', 'newBuyersAtIssue', 'notBefore'] as const) mine[k] ??= theirs[k] as never;
  if (STEPS.indexOf(theirs.status) > STEPS.indexOf(mine.status)) mine.status = theirs.status;
  theirs.tickets.forEach((t, i) => {
    if (STATES.indexOf(t.state) > STATES.indexOf(mine.tickets[i]!.state)) mine.tickets[i] = t;
  });
}

export class Books {
  readonly #path: string | null;
  readonly #now: () => number;
  readonly books: StoredBook[];
  #seen = '';
  /** Times of the last spends, for the rate in `farebox status`. Kept in memory only. */
  readonly #spends: number[] = [];

  /** @param path null keeps everything in memory: for tests and for the linking rig */
  constructor(path: string | null, now: () => number = Date.now) {
    this.#path = path;
    this.#now = now;
    this.books = [];
    this.#take();
  }
  /** Reads what `farebox buy` or `farebox run` wrote since. Books are told apart by their first serial. */
  #take(): void {
    if (this.#path === null) return;
    const at = statSync(this.#path, { throwIfNoEntry: false });
    if (!at || `${at.ino} ${at.mtimeMs}` === this.#seen) return;
    this.#seen = `${at.ino} ${at.mtimeMs}`;
    for (const b of (JSON.parse(readFileSync(this.#path, 'utf8')) as { books: StoredBook[] }).books) {
      const mine = this.books.find((x) => x.tickets[0]!.serial === b.tickets[0]!.serial);
      if (mine) merge(mine, b);
      else this.books.push(b);
    }
  }
  #write(): void {
    writeSafely(this.#path!, JSON.stringify({ books: this.books }));
    const at = statSync(this.#path!);
    this.#seen = `${at.ino} ${at.mtimeMs}`;
  }
  save(): void {
    if (this.#path === null) return;
    locked(this.#path, () => {
      this.#take();
      this.#write();
    });
  }

  /** The next ticket of the oldest epoch, already marked as spent on disk. */
  spend(): string | null {
    const header = this.#path === null ? this.#next() : locked(this.#path, () => {
      this.#take();
      const next = this.#next();
      if (next !== null) this.#write();
      return next;
    });
    if (header !== null) this.#spends.push(this.#now());
    return header;
  }
  #next(): string | null {
    const book = this.books
      .filter((b) => b.status === 'good' && b.tickets.some((t) => t.state === 'good'))
      .sort((a, b) => a.epoch - b.epoch)[0];
    const t = book?.tickets.find((x) => x.state === 'good');
    if (!book || !t) return null;
    const ticket: Ticket = { epoch: book.epoch, serial: hexToBytes(t.serial), signature: decodeG1(hexToBytes(t.signature!)) };
    t.state = 'spent';
    return encodeHeader(ticket);
  }
  left(): number {
    this.#take();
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
