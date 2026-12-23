/** The bus: a new tunnel and a new wallet, rides paid with tickets, and the record the node kept of each. */
import './guard.ts';
import './styles.css';
import { bytesToHex, formatEther, keccak256, parseEther, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { Chain } from '@farebox/client/chain';
import { decodeHeader } from '@farebox/client/tickets';
import { gatewayHead, gatewayRpc, rpcRequest, type RpcAnswer } from '@farebox/client/wire';
import type { Call } from '@farebox/client/names';
import { BOOKS, CHAIN_ID, gateway, nodes } from './config.ts';
import { connect } from './connect.ts';
import { MixnetDown, type Tunnel } from './door.ts';
import { $, el, short, sleep, Steps, explorer } from './dom.ts';
import { attempts, untouched } from './guard.ts';
import { act, button, lostAnswer, notice, recorded } from './notices.ts';
import { replay } from './replay.ts';
import { again, loadBook, loadSeat, saveSeat, settled, takeTicket, type Seat } from './session.ts';
import { stub } from './slip.ts';

/** Every visitor sends to the same address: the test relay, which pays for the next one with it. */
const RELAY: Hex = '0xb7b21fb705ad74490D917F8A3D793320d66bd62b';
const AMOUNT = parseEther('0.000001');
const seatNumber = new URLSearchParams(location.search).get('seat') === '2' ? 2 : 1;
const after = $('#after');
const facts = $('#facts');
const spentRows = new Set<string>();

function fact(key: string, label: string, value: string | Node): void {
  let dd = facts.querySelector<HTMLElement>(`dd[data-k="${key}"]`);
  if (!dd) {
    dd = el('dd', { 'data-k': key });
    facts.append(el('dt', {}, label), dd);
  }
  dd.replaceChildren(value);
}
const ticketsLeft = () => {
  const b = loadBook()!;
  fact('left', 'Tickets left', `${b.headers.length - b.next} of ${b.headers.length}`);
};

class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** One ride: one ticket, one request, and a stub in the box. */
async function ride(tunnel: Tunnel, seat: Seat, calls: Call[]): Promise<RpcAnswer> {
  const header = takeTicket();
  ticketsLeft();
  seat.used.push(header);
  saveSeat(seatNumber, seat);
  const { init, read } = rpcRequest(calls, { authorization: header });
  const res = await tunnel.fetch(gatewayRpc(gateway, CHAIN_ID), init, 40_000);
  drop(header, seat, calls[0]!.method);
  void row(tunnel, header);
  if (res.status !== 200) {
    const why = (JSON.parse(res.body) as { error?: string }).error ?? `the gateway answered ${res.status}`;
    throw new Refusal(res.status, why);
  }
  return read(res.body)[0]!;
}

function drop(header: string, seat: Seat, method: string): void {
  const serial = bytesToHex(decodeHeader(header).serial).slice(2);
  const s = stub({ serial, wallet: short(privateKeyToAccount(seat.key).address), method, mine: true });
  const n = $('#box').childElementCount;
  s.style.left = `${[4, 46, 24, 52, 10, 36, 0, 48][n % 8]}%`;
  s.style.bottom = `${Math.floor(n / 2) * 30 - 34}px`;
  s.style.rotate = `${[-9, 7, 3, -5, 11, -3, 6, -8][n % 8]}deg`;
  $('#box').append(s);
  if ($('#box').childElementCount > 8) $('#box').firstElementChild!.remove();
  const count = loadSeat(seatNumber)!.used.length;
  $('#box-count').textContent = `${count} ticket${count === 1 ? '' : 's'} spent by this wallet`;
}

/** The whole row the node stored, fetched for the spent ticket. Free, and asked on the tunnel that made the ride. */
async function row(tunnel: Tunnel, header: string): Promise<void> {
  if (spentRows.has(header)) return;
  spentRows.add(header);
  const res = await tunnel.fetch(`${gateway}/api/log/row`, { headers: { authorization: header } }).catch(() => null);
  if (res?.status !== 200) {
    spentRows.delete(header);
    return;
  }
  const r = JSON.parse(res.body) as Record<string, unknown> & { t_ms: number; src_ip: string; method: string };
  const li = el(
    'li',
    { class: 'mine', 'data-t': String(r.t_ms) },
    el('span', {}, new Date(r.t_ms).toISOString().slice(11, 23)),
    el('strong', {}, r.method),
    el('span', {}, r.src_ip ? `exit ${r.src_ip}` : ''),
    el('details', {}, el('summary', {}, 'Every field it stored'), el('pre', {}, JSON.stringify(r, null, 1))),
  );
  const list = $('#mine');
  const older = [...list.children].find((c) => Number((c as HTMLElement).dataset.t) < r.t_ms);
  list.insertBefore(li, older ?? null);
}

async function others(tunnel: Tunnel): Promise<void> {
  const res = await tunnel.fetch(`${gateway}/api/log`).catch(() => null);
  if (res?.status !== 200) return;
  const { rows } = JSON.parse(res.body) as { rows: { minute: string; chain: number; method: string }[] };
  $('#others').replaceChildren(
    ...rows.slice(0, 12).map((r) => el('li', {}, el('span', {}, r.minute.slice(11, 16)), el('strong', {}, r.method), el('span', {}, `chain ${r.chain}`))),
    el('li', {}, el('span', {}, ''), el('span', {}, rows.length >= 500 ? 'the latest 500 rows of the last day' : `${rows.length} rows in the last day`), el('span', {}, '')),
  );
}

/** The simplest timing guess: the newest issued book at the moment of getting on. */
async function newestBook(chain: Chain): Promise<string | null> {
  let id = await chain.read<bigint>('lastBookId');
  for (let i = 0; i < 5 && id > 0n; i++, id--) if ((await chain.read<{ status: number }>('getBook', [id])).status === 2) return String(id);
  return null;
}

async function balanceOf(tunnel: Tunnel, seat: Seat, address: Hex): Promise<bigint> {
  for (let i = 0; i < 6; i++) {
    const a = await ride(tunnel, seat, [{ method: 'eth_getBalance', params: [address, 'latest'] }]);
    if (a.error) throw new Error(a.error.message);
    const wei = BigInt(a.result as Hex);
    fact('balance', 'Balance', `${formatEther(wei)} tBNB`);
    if (wei > 0n) return wei;
    await sleep(1500);
  }
  return 0n;
}

async function receipt(tunnel: Tunnel, seat: Seat, hash: Hex): Promise<Seat['outcome']> {
  for (let i = 0; i < 8; i++) {
    const a = await ride(tunnel, seat, [{ method: 'eth_getTransactionReceipt', params: [hash] }]);
    const r = a.result as { status: Hex } | null;
    if (r) return r.status === '0x1' ? 'confirmed' : 'reverted';
    await sleep(2000);
  }
  return undefined;
}

function verdict(seat: Seat): HTMLElement {
  const book = loadBook()!;
  if (seat.guess === null) return notice('No guess to show.', 'The newest book could not be read when you got on.');
  const help = 'What helps: buy ahead, wait until 20 new buyers came after you, and start new wallets on different days. The local client does this.';
  const later = Number(seat.guess) - Number(book.id);
  if (later === 0) return notice('It found you.', `The simplest guess a node can make is the newest book when a new wallet gets on. That was book ${seat.guess}, and it is yours. An empty bus hides nobody. ${help}`);
  const why = later < 0 ? `the newest it could see was older than yours, number ${book.id}.` : `Yours is number ${book.id}: somebody else bought after you.`;
  return notice('It picked another buyer.', `It guessed the newest book when you got on, number ${seat.guess}: ${why} ${help}`);
}

function epilogue(tunnel: Tunnel, seat: Seat): void {
  const answer = el('div', {});
  const second = seatNumber === 1 && !loadSeat(2) ? act('/ride?seat=2', 'Ride again as a second wallet', 'line') : null;
  const both = loadSeat(1) && loadSeat(2);
  after.replaceChildren(
    el(
      'div',
      { class: 'acts' },
      act('/#lever', 'Try to link them', 'ticket'),
      button('Now try it on me', () => {
        answer.replaceChildren(verdict(seat));
        if (both && Math.abs(loadSeat(1)!.startedAt - loadSeat(2)!.startedAt) < 120_000)
          answer.append(el('p', {}, 'And your two wallets were first seen within two minutes of each other. A node that watches for that would tie them together. In real use the client starts them days apart.'));
      }),
      second,
    ),
    answer,
  );
  void others(tunnel);
}

async function run(): Promise<void> {
  const book = loadBook();
  if (!book) {
    $('#title').textContent = 'No ticket, no ride.';
    $('#intro').textContent = 'The bus takes punched tickets only. Books of test tickets are free at the counter.';
    after.replaceChildren(el('div', { class: 'acts' }, act('/counter', 'Go to the counter', 'ticket'), recorded()));
    return;
  }
  if (book.next >= book.headers.length) {
    after.replaceChildren(notice('This book is empty.', 'Buy another one at the counter.', act('/counter', 'Go to the counter'), recorded()));
    return;
  }
  const seat: Seat = loadSeat(seatNumber) ?? { key: generatePrivateKey(), dripped: false, sent: null, done: false, used: [], guess: null, startedAt: Date.now() };
  const account = privateKeyToAccount(seat.key);
  const steps = new Steps({
    tunnel: 'New tunnel, new exit',
    drip: 'A little test gas for the new wallet (1 ticket)',
    balance: 'Balance read (1 ticket a look)',
    send: 'A real transfer on BSC testnet (3 tickets or more)',
  });
  $('#steps').replaceChildren(steps.list);
  ticketsLeft();
  fact('wallet', seatNumber === 2 ? 'Second wallet, made here' : 'Wallet, made here', short(account.address, 6));

  steps.run('tunnel');
  const tunnel = await connect(steps, after, (step, _state, seconds) => step === 'exit' && seconds !== undefined && fact('exit', 'Exit', 'found, first call…'));
  if (!tunnel) return;
  // The counter saw one exit, and the other wallet had its own. This one must differ, or the gateway could join them.
  const theirs = loadSeat(seatNumber === 2 ? 1 : 2)?.exits ?? [];
  const same = tunnel.exitIp === book.counterExit || theirs.includes(tunnel.exitIp);
  if (same && seat.used.length === 0 && again('same-exit', 3)) {
    steps.fail('Same exit as before. Loading again.');
    await sleep(1500);
    location.reload();
    return;
  }
  settled('same-exit');
  fact('exit', 'Exit', tunnel.exitIp);
  fact('counter', 'Exit at the counter', book.counterExit);
  steps.done('tunnel', same ? 'Still an exit our gateway has seen from you. It can join the two.' : `Our gateway sees ${tunnel.exitIp} now; at the counter it saw ${book.counterExit}`);
  seat.exits = [...new Set([...(seat.exits ?? []), tunnel.exitIp])];
  for (const header of seat.used) void row(tunnel, header);
  void others(tunnel);

  if (!seat.guess && seat.used.length === 0) seat.guess = await newestBook(new Chain(tunnel, nodes, BOOKS)).catch(() => null);
  saveSeat(seatNumber, seat);

  if (!seat.dripped) {
    steps.run('drip');
    // "New wallets only" from the gateway means an earlier drip arrived and its answer got lost.
    const refusedAsOld = (why: string) => why.includes('new wallets only');
    const a = await ride(tunnel, seat, [{ method: 'farebox_drip', params: [account.address] }]).catch((e: unknown) => {
      if (e instanceof Refusal && refusedAsOld(e.message)) return null;
      throw e;
    });
    if (a?.error && !refusedAsOld(a.error.message)) throw new Error(a.error.message);
    seat.dripped = true;
    saveSeat(seatNumber, seat);
  }
  steps.done('drip');
  steps.run('balance');
  if (!seat.done && !seat.sent && (await balanceOf(tunnel, seat, account.address)) === 0n) throw new Error('the test gas has not arrived yet');
  steps.done('balance');

  const finish = async (hash: Hex) => {
    steps.run('send');
    // Once the chain has answered, a reload spends nothing more. Without an answer it looks again.
    seat.outcome ??= await receipt(tunnel, seat, hash);
    seat.done = true;
    saveSeat(seatNumber, seat);
    const said = { confirmed: 'confirmed', reverted: 'in a block, and refused by the chain', unknown: 'sent, not yet in a block' }[seat.outcome ?? 'unknown'];
    steps.done('send', explorer(hash, `${said}: ${short(hash, 8)}`));
    settled('dead-exit');
    epilogue(tunnel, seat);
  };
  if (seat.sent) return finish(seat.sent);

  // Signed before an earlier reload and maybe already out: the same bytes go again, never a second transfer.
  const send = button(seat.raw ? 'Send the same transfer again' : 'Send 0.000001 tBNB', () => {
    send.disabled = true;
    guarded(async () => {
      steps.run('send');
      // Bytes that may already be out are kept whatever a node answers to them: only they can be sent again safely.
      const resend = !!seat.raw;
      if (seat.raw) {
        const seen = await ride(tunnel, seat, [{ method: 'eth_getTransactionReceipt', params: [keccak256(seat.raw)] }]);
        if (seen.result) return sent(keccak256(seat.raw));
      } else {
        const nonce = await ride(tunnel, seat, [{ method: 'eth_getTransactionCount', params: [account.address, 'pending'] }]);
        const head = await tunnel.fetch(gatewayHead(gateway, CHAIN_ID));
        const { gasPrice } = JSON.parse(head.body) as { gasPrice: Hex };
        seat.raw = await account.signTransaction({ chainId: CHAIN_ID, nonce: Number(nonce.result), to: RELAY, value: AMOUNT, gas: 21_000n, gasPrice: BigInt(gasPrice), type: 'legacy' });
        saveSeat(seatNumber, seat);
      }
      const answer = await ride(tunnel, seat, [{ method: 'eth_sendRawTransaction', params: [seat.raw] }]);
      // "Already known" and "nonce too low" mean the first try arrived.
      if (answer.error && !/already known|nonce too low/i.test(answer.error.message)) {
        if (!resend) delete seat.raw;
        saveSeat(seatNumber, seat);
        throw new Error(answer.error.message);
      }
      await sent(keccak256(seat.raw));
    });
  });
  const sent = async (hash: Hex) => {
    seat.sent = hash;
    saveSeat(seatNumber, seat);
    await finish(hash);
  };
  after.replaceChildren(el('div', { class: 'acts' }, send, el('span', { class: 'small' }, `to ${short(RELAY, 6)}, our test relay`)));
}

/** An exit that dies takes the tunnel with it: the page loads again, the ticket stays spent, and the ride goes on. */
function guarded(work: () => Promise<void>): void {
  work().catch(async (e: unknown) => {
    const why = e instanceof Error ? e.message : String(e);
    if (e instanceof MixnetDown && again('dead-exit', 2)) {
      after.replaceChildren(notice('The exit stopped answering.', 'That ticket is spent. Going on through a new exit with the next one. If you had pressed Send, the transfer may already be out.'), await replay());
      await sleep(2500);
      location.reload();
      return;
    }
    settled('dead-exit');
    after.replaceChildren(
      e instanceof MixnetDown
        ? lostAnswer('Your last ticket is spent and its request may have arrived. Try again takes a new exit and the next ticket.', button('Try again', () => location.reload()))
        : notice('The ride stopped.', why, button('Try again', () => location.reload()), recorded()),
    );
  });
}

$('#cheat').addEventListener('click', () => {
  const out = $('#cheated');
  out.textContent = '';
  const say = (text: string) => out.append(el('span', { style: 'display:block' }, text));
  document.addEventListener('securitypolicyviolation', (e) => say(`The browser refused it: its security policy (${e.effectiveDirective}) blocked a direct request to ${e.blockedURI}.`), { once: true });
  // The planted request. It goes past our own guard on purpose, so that the browser is the one that stops it.
  let blocked = false;
  document.addEventListener('securitypolicyviolation', () => (blocked = true), { once: true });
  untouched.fetch(`${gateway}/api/health`, { cache: 'no-store' }).then(
    () => say('LEAK: that request left this tab outside the mixnet.'),
    async () => {
      await sleep(150); // the browser reports the violation a moment after it refuses
      say(blocked ? 'Nothing left this tab.' : 'It failed, but not by the security policy: it may have left this tab.');
    },
  );
  try {
    // eslint-disable-next-line no-restricted-globals -- planted on purpose, to show the guard stopping it
    new WebSocket('wss://example.invalid');
  } catch (e) {
    say(`${(e as Error).message}. Recorded attempts: ${attempts.join(', ')}.`);
  }
});

guarded(run);
