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
  /** `closed`: refunded, or the purchase failed. Nothing more will happen to it. */
  status: 'sealed' | 'bought' | 'good' | 'closed';
  /** The signed purchase, kept until it is in a block: if the tunnel dies while sending, it goes out again instead of a second one. */
  signed?: Hex[];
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
  const me = `${process.pid} ${Math.random()}`;
  for (;;) {
    try {
      const fd = openSync(lock, 'wx', 0o600);
      writeSync(fd, me);
      closeSync(fd);
      break;
    } catch (e) {
      if ((e as { code?: string }).code !== 'EEXIST') throw e;
      const since = statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
      if (since !== undefined && Date.now() - since > 10_000) breakLock(lock);
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    return work();
  } finally {
    if (readFileSync(lock, { encoding: 'utf8', flag: 'a+' }) === me) rmSync(lock, { force: true });
  }
}
/** Two processes may find the same dead lock. Renaming lets one of them win, and a lock that turns out to be fresh goes back. */
function breakLock(lock: string): void {
  const aside = `${lock}.${process.pid}`;
  try {
    renameSync(lock, aside);
    if (Date.now() - statSync(aside).mtimeMs > 10_000) rmSync(aside, { force: true });
    else renameSync(aside, lock);
  } catch {
    // the other one was faster
  }
}

const STATES = ['sealed', 'good', 'spent'] as const;
const STEPS = ['sealed', 'bought', 'good', 'closed'] as const;
/** Takes over what another process wrote. Things only move forward: a spent ticket never becomes good again. */
function merge(mine: StoredBook, theirs: StoredBook): void {
  for (const k of ['id', 'buyTx', 'issueTx', 'newBuyersAtIssue', 'notBefore', 'signed'] as const) if (theirs[k] !== undefined) mine[k] ??= theirs[k] as never;
  if (STEPS.indexOf(theirs.status) > STEPS.indexOf(mine.status)) mine.status = theirs.status;
  theirs.tickets.forEach((t, i) => {
    if (STATES.indexOf(t.state) > STATES.indexOf(mine.tickets[i]!.state)) mine.tickets[i] = t;
  });
}

export class Books {
  readonly #path: string | null;
  readonly #now: () => number;
  /** Which epoch it is. Without it every ticket counts as usable. */
  readonly #epoch: (() => number) | undefined;
  readonly books: StoredBook[];
  #seen = '';
  /** Times of the last spends, for the rate in `farebox status`. Kept in memory only. */
  readonly #spends: number[] = [];

  /** @param path null keeps everything in memory: for tests and for the linking rig */
  constructor(path: string | null, now: () => number = Date.now, epoch?: () => number) {
    this.#path = path;
    this.#now = now;
    this.#epoch = epoch;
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
  /** Good now: a ticket of an epoch that is over, or has not begun, would be refused and lost. */
  #usable(b: StoredBook): boolean {
    const e = this.#epoch?.();
    return b.status === 'good' && (e === undefined || b.epoch === e || b.epoch === e - 1);
  }
  #next(): string | null {
    const book = this.books
      .filter((b) => this.#usable(b) && b.tickets.some((t) => t.state === 'good'))
      .sort((a, b) => a.epoch - b.epoch)[0];
    const t = book?.tickets.find((x) => x.state === 'good');
    if (!book || !t) return null;
    const ticket: Ticket = { epoch: book.epoch, serial: hexToBytes(t.serial), signature: decodeG1(hexToBytes(t.signature!)) };
    t.state = 'spent';
    return encodeHeader(ticket);
  }
  left(): number {
    this.#take();
    return this.books.filter((b) => this.#usable(b)).reduce((s, b) => s + b.tickets.filter((t) => t.state === 'good').length, 0);
  }
  spentSince(ms: number): number {
    return this.#spends.filter((t) => t >= this.#now() - ms).length;
  }
  open(book: StoredBook, tickets: readonly Ticket[]): void {
    const change = () => {
      this.#take();
      if (book.status === 'good') return; // another process opened it already, and may have spent some
      book.tickets = tickets.map((t) => ({ serial: bytesToHex(t.serial), r: null, signature: bytesToHex(encodeG1(t.signature)), state: 'good' }));
      book.status = 'good';
      if (this.#path !== null) this.#write();
    };
    if (this.#path === null) change();
    else locked(this.#path, change);
  }
}
