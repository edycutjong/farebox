/** The counter: 50 secret numbers, sealed here, punched by the operator through the seal, checked by the contract. */
import './guard.ts';
import './counter.css';
import { bytesToHex, decodeEventLog, hexToBytes, keccak256, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { ABI, Chain, decodeEpochKey } from '@farebox/client/chain';
import { ORDER_DOMAIN, ORDER_TYPES } from '@farebox/client/order';
import { AGENT_ID, epochAt, REGISTRY } from '@farebox/client/pinned';
import { checkRecord } from '@farebox/client/record';
import { decodeG1, encodeG1, encodeG2, encodeHeader, openTicket, sealTicket, TICKETS_PER_BOOK, type Domain, type SealedTicket } from '@farebox/client/tickets';
import { gatewayHead } from '@farebox/client/wire';
import type { LogRow } from '@farebox/gateway/log-row';
import { BOOKS, BOOKS_AN_HOUR, CHAIN_ID, gateway, nodes, REPO } from './config.ts';
import { connect } from './connect.ts';
import { MixnetDown } from './ask.ts';
import { type Tunnel } from './door.ts';
import { $, breathe, el, explorer, short, sleep, Steps } from './dom.ts';
import { drum } from './drum.ts';
import { startOver } from './ledger.ts';
import { act, button, mixnetDown, notice, recorded } from './notices.ts';
import { replay } from './replay.ts';
import { again, forgetPending, forgetSeats, judgePass, loadBook, loadPending, saveBook, savePending, settled, tried, type Pending } from './session.ts';
import { envelopeFront, press, slip } from './slip.ts';

const stage = $('#stage');
const after = $('#after');
const room = $('#counter');
const WAY_IN = { gateway: 'Finding a way into the mixnet', exit: 'Finding a way out', call: 'First call through the mixnet' };
const BUY = {
  record: 'Public record of this gateway checked (ERC-8004)',
  key: 'Epoch key read from two public BSC nodes, and equal',
  numbers: `${TICKETS_PER_BOOK} secret numbers made in this tab`,
  sealed: 'Sealed (blinded)',
  order: 'Order signed and sent',
  bought: 'Book bought, money held in escrow',
  punched: 'Punched, and checked by the contract',
  opened: 'Envelope opened, every signature checked here',
};
const FREE = { head: 'Latest block of BSC testnet, through the mixnet' };
const steps = new Steps({ ...WAY_IN, ...(room.dataset.state === 'closed' ? FREE : BUY) });
/** The gateway says whether books are sold; the page follows, however it was built. */
function turn(state: 'open' | 'closed'): void {
  if (room.dataset.state === state) return;
  room.dataset.state = state;
  steps.drop(Object.keys(state === 'open' ? FREE : BUY));
  steps.add(state === 'open' ? BUY : FREE);
}
$('#steps').append(steps.list);

stage.append(slip({ serial: bytesToHex(crypto.getRandomValues(new Uint8Array(32))).slice(2) }));
const envelope = el('div', { class: 'envelope' });
envelope.append(envelopeFront(), el('p', {}, 'The operator punches it without seeing the number inside.'));
stage.append(envelope, ...press());
drum($('#block'), null, '150,000,000');

type Seen = Pick<LogRow, 't_ms' | 'chain' | 'src_ip' | 'is_exit' | 'country' | 'api_key'>;

/** Time for a first answer: the first request to a host sets up its connection through the mixnet. */
const FIRST_MS = 45_000;
async function json<T>(tunnel: Tunnel, url: string, init: { method?: string; body?: string } = {}, timeoutMs = FIRST_MS): Promise<{ status: number; body: T }> {
  const res = await tunnel.fetch(url, { ...init, ...(init.body ? { headers: { 'content-type': 'application/json' } } : {}) }, timeoutMs);
  return { status: res.status, body: JSON.parse(res.body) as T };
}

/** Where books are not sold, the visitor still rides: a real question, a real answer, and what the gateway wrote about the asking. */
async function lookAround(tunnel: Tunnel, title: string, why: string): Promise<void> {
  turn('closed');
  after.replaceChildren(notice(title, why, act(`${REPO}#-getting-started`, 'Run it yourself', 'line'), recorded()));
  void replay().then((r) => after.append(r));
  const ask = $<HTMLButtonElement>('#again');
  const ready = (yes: boolean) => {
    ask.disabled = !yes;
    ask.textContent = yes ? 'Ask again' : 'Asking…';
  };
  ask.addEventListener('click', () => {
    ready(false);
    free(tunnel).then(
      () => ready(true),
      (e: unknown) => {
        $('#line').textContent = 'The line stopped answering.';
        said(`${e instanceof MixnetDown ? 'The exit stopped answering. A tab holds one tunnel, so another way in means loading the page again' : e instanceof Error ? e.message : String(e)}.`);
        ask.replaceWith(button('Take another way in', () => location.reload()));
      },
    );
  });
  steps.run('head');
  steps.done('head', `block ${await free(tunnel)}`);
  settled('dead-exit');
  ready(true);
}

const said = (text: string) => ($('#said').textContent = text);
/** While it waits, the drums' own line says what is going on: on a phone the list of steps is below the fold. */
steps.tick = (label, seconds) => said(`${label}… ${seconds}. It can take more than a minute.`);
/** The free ride. The gateway answers with the block and with its own row about this request (`?seen`), and with nothing about anybody else. */
async function free(tunnel: Tunnel): Promise<string> {
  const { status, body, ms } = await tunnel.fetch(`${gatewayHead(gateway, CHAIN_ID)}?seen=1`);
  if (status !== 200) throw new Error(`The gateway answered ${status} instead of a block`);
  const { block, seen } = JSON.parse(body) as { block: { number: Hex }; seen: Seen };
  const [n, seconds] = [Number(block.number).toLocaleString('en-US'), `${(ms / 1000).toFixed(1)} s`];
  drum($('#block'), n);
  said(`Answered through the mixnet in ${seconds}.`);
  const card = $('#card');
  const where = seen.country && new Intl.DisplayNames(['en'], { type: 'region' }).of(seen.country);
  card.querySelector('.who')!.textContent = seen.api_key ? 'ONE CUSTOMER' : 'NO CUSTOMER';
  card.querySelector('.key')!.textContent = seen.api_key ?? 'no key, no ticket, no name';
  // This tab asked an echo service for its exit before; the gateway's own list of exits may still be loading.
  const whose = seen.src_ip === tunnel.exitIp ? 'your tunnel’s exit' : seen.is_exit ? 'a Nym exit' : null;
  card.querySelector('.from')!.replaceChildren(...(seen.src_ip ? ['from ', el('strong', {}, seen.src_ip), whose ? `, ${whose}${where ? ` (${where})` : ''}. Not you.` : ''] : []));
  const line = el('li', {}, el('span', {}, `${new Date(seen.t_ms).toISOString().slice(11, 19)} UTC`), el('strong', {}, 'latest block'), el('span', { class: 'chain' }, seen.chain === CHAIN_ID ? 'BSC testnet' : `chain ${seen.chain}`));
  $('#asked').prepend(line);
  $('#asked').lastElementChild!.remove();
  card.querySelector('details')!.hidden = false;
  card.querySelector<HTMLElement>('.blank')!.hidden = seen.is_exit !== null;
  card.querySelector('pre')!.textContent = JSON.stringify(seen, null, 1);
  return n;
}

/** While the book is being made: a first real answer, and what our gateway wrote down about the asking. If it fails, the purchase goes on without it. */
async function firstAnswer(tunnel: Tunnel): Promise<void> {
  const { status, body, ms } = await tunnel.fetch(`${gatewayHead(gateway, CHAIN_ID)}?seen=1`);
  if (status !== 200) return;
  const { block, seen } = JSON.parse(body) as { block: { number: Hex }; seen: Seen };
  // The gateway's list of exits may still be loading; this tab knows its own exit from an echo service.
  const mine = seen.src_ip === tunnel.exitIp ? 'your tunnel’s exit' : seen.is_exit ? 'a Nym exit' : null;
  const where = seen.country && new Intl.DisplayNames(['en'], { type: 'region' }).of(seen.country);
  const n = Number(block.number).toLocaleString('en-US');
  $('#first').hidden = false;
  drum($('#first-block'), null, n);
  requestAnimationFrame(() => drum($('#first-block'), n));
  $('#first-note').replaceChildren(
    `Latest block of BSC testnet, answered through the mixnet in ${(ms / 1000).toFixed(1)} s.`,
    ...(mine ? [' Our gateway wrote down who asked: ', el('strong', {}, seen.src_ip), `, ${mine}${where ? ` (${where})` : ''}. Not you.`] : []),
  );
}

/** Once an order has left, a reload would buy a second book: from there on the visitor decides. */
let ordered = false;
/** The purchase, once it is on the chain. */
let bought: Pending | null = null;

/** The book an unanswered order bought, if it bought one: the chain knows it by the hash of the blinded points. */
async function findBook(chain: Chain, { pointsHash, deadline }: Pending): Promise<string | null> {
  let id = await chain.read<bigint>('lastBookId');
  // Back to the books bought before the order was signed (ten minutes before its deadline), however many came after.
  for (let i = 0; i < 1000 && id > 0n; i++, id--) {
    const b = await chain.read<{ pointsHash: Hex; boughtAt: number | bigint }>('getBook', [id]);
    if (b.pointsHash.toLowerCase() === pointsHash.toLowerCase()) return String(id);
    if (Number(b.boughtAt) < deadline - 900) break;
  }
  return null;
}

async function run(): Promise<void> {
  // First: the pass must be kept even by a visit that stops right here.
  const pass = judgePass();
  // A visit or a refresh must not buy a second book over one that still has tickets.
  const held = loadBook();
  const another = new URLSearchParams(location.search).has('another');
  // A paid purchase that never became a book here is finished first, unless the visitor asked for a new one.
  let waiting = another ? null : loadPending();
  bought = waiting;
  if (!waiting && held && held.next < held.headers.length && !another) {
    turn('open');
    after.replaceChildren(
      notice(`You already hold ${held.headers.length - held.next} tickets.`, 'This tab has a book. Ride with it, or buy another one.', act('/ride', 'Board the bus', 'ticket'), act('/counter?another', `Buy a new book (drops these ${held.headers.length - held.next})`, 'line')),
    );
    return;
  }
  if (!waiting && tried('tunnel') + tried('dead-exit') === 0) startOver();
  const tunnel = await connect(steps, after, (step, state) => (state === 'run' ? steps.run(step) : steps.done(step)));
  if (!tunnel) {
    $('#line').textContent = 'The line is down.';
    said('No way into the mixnet answered. The drums stay still.');
    return;
  }
  steps.done('gateway');
  steps.done('exit');
  steps.done('call', `The other end sees exit ${tunnel.exitIp}`);

  // The first request to a host is the slow one, so the gateway and both public nodes are asked at the same moment, the gateway first
  // and the nodes with more time. Three contract reads in one question to each node: what the gateway published about itself, the
  // epoch, and the key of the epoch it should be.
  const asked = json<{ onSale?: boolean; funded?: boolean; left?: { books: { hour: number; total: number; nextInMinutes: number } } }>(tunnel, `${gateway}/api/health`);
  const chain = new Chain({ fetch: (url, init) => tunnel.fetch(url, init, FIRST_MS) }, nodes, BOOKS);
  const guess = epochAt(Date.now());
  const reads = chain.readMany([
    { functionName: 'tokenURI', args: [AGENT_ID], to: REGISTRY },
    { functionName: 'currentEpoch' },
    { functionName: 'epochKey', args: [guess] },
  ]) as Promise<[string, number, Hex]>;
  reads.catch(() => {}); // awaited below; a counter that turns out to be closed never gets there
  const health = await asked;
  void firstAnswer(tunnel).catch(() => {});
  if (health.status !== 200) return lookAround(tunnel, 'The gateway did not answer properly.', `It said ${health.status} instead of whether books are on sale. Try again in a minute.`);
  if (!waiting && !health.body.onSale) {
    return lookAround(
      tunnel,
      'Test books are not on sale right now.',
      'Our gateway does not find the ticket contract on BSC testnet at the moment.',
    );
  }
  if (!waiting && health.body.funded === false) return lookAround(tunnel, 'The test wallet that pays for you is empty.', 'Our test relay has run out of free test BNB, so nobody can be given a book right now.');
  const left = waiting ? { total: 1, hour: 1, nextInMinutes: 0 } : health.body.left!.books;
  if (left.total === 0 && !pass) return lookAround(tunnel, 'All test books are handed out.', 'The test relay has a fixed number, so that nobody can drain it.');
  if (left.hour === 0 && !pass) return lookAround(tunnel, 'Test books are used up for this hour.', `${BOOKS_AN_HOUR} books were handed out this hour. Next one in ${left.nextInMinutes} minutes.`);

  turn('open');
  if (waiting && !waiting.id) {
    const found = await findBook(chain, waiting);
    if (found) {
      waiting.id = found;
      savePending(waiting);
    } else if (Date.now() / 1000 < waiting.deadline + 120) {
      after.replaceChildren(notice('Your order may still land.', 'It left this tab and the chain does not show a book for it yet. Nothing new is ordered meanwhile.', button('Look again', () => location.reload()), act('/counter?another', 'Order another book', 'line'), recorded()));
      return;
    } else {
      forgetPending();
      location.reload();
      return;
    }
  }
  steps.run('record');
  steps.run('key');
  const [uri, current, guessed] = await reads;
  // Throws when the record names another contract or another host: then nothing is ordered.
  const record = checkRecord(uri);
  steps.done('record', `agent ${AGENT_ID}, “${record.name}”: it names this gateway and this contract`);
  const epoch = waiting?.epoch ?? Number(current);
  const key = epoch === guess ? decodeEpochKey(guessed, epoch) : await chain.epochKey(epoch);
  const keyHex = bytesToHex(encodeG2(key));
  steps.done('key', `epoch ${epoch}, key ${keccak256(keyHex).slice(0, 10)}…: the same key for everyone, so it marks nobody`);

  const domain: Domain = { chainId: CHAIN_ID, contract: BOOKS, epoch };
  const sealed: SealedTicket[] = waiting?.sealed.map((x) => ({ serial: hexToBytes(x.serial), r: BigInt(x.r) })) ?? [];
  if (!waiting) {
    const points: Uint8Array[] = [];
    steps.run('numbers');
    for (let i = 0; i < TICKETS_PER_BOOK; i++) {
      const t = sealTicket(domain);
      sealed.push(t.sealed);
      points.push(encodeG1(t.blinded));
      if (i % 5 === 4) await breathe();
    }
    steps.done('numbers', `the first one is ${bytesToHex(sealed[0]!.serial).slice(0, 18)}…`);
    stage.querySelector('.slip')!.replaceWith(slip({ serial: bytesToHex(sealed[0]!.serial).slice(2), epochKey: keccak256(keyHex).slice(2) }));
    const blinded = `0x${points.map((p) => bytesToHex(p).slice(2)).join('')}` as Hex;
    stage.dataset.at = 'sealed';
    steps.done('sealed', `${points.length} blinded points. The first: ${blinded.slice(34, 52)}…`);

    const buyer = privateKeyToAccount(generatePrivateKey());
    const message = { buyer: buyer.address, epoch, pointsHash: keccak256(blinded), nonce: BigInt(Date.now()), deadline: BigInt(Math.floor(Date.now() / 1000) + 600) };
    const signature = await buyer.signTypedData({ domain: ORDER_DOMAIN(BOOKS), types: ORDER_TYPES, primaryType: 'BookOrder', message });
    steps.run('order');
    steps.run('bought');
    waiting = { epoch, pointsHash: message.pointsHash, deadline: Number(message.deadline), issueTx: null, counterExit: tunnel.exitIp, sealed: sealed.map((x) => ({ serial: bytesToHex(x.serial), r: x.r.toString() })) };
    savePending(waiting);
    history.replaceState(null, '', '/counter');
    ordered = true;
    const order = await json<{ id?: string; buyTx?: Hex; error?: string }>(
      tunnel,
      `${gateway}/api/order`,
      { method: 'POST', body: JSON.stringify({ buyer: buyer.address, epoch, nonce: String(message.nonce), deadline: String(message.deadline), signature, blinded, ...(pass ? { pass } : {}) }) },
      110_000,
    );
    if (order.status !== 200 || !order.body.id) {
      steps.fail(order.body.error ?? `the gateway answered ${order.status}`);
      // A clear no from the gateway bought nothing. A broken answer may have, so the numbers are kept and looked up.
      if ([400, 409, 429, 503].includes(order.status)) forgetPending();
      // Anything else: the purchase may be on the chain. Never say "no book" then.
      else throw new Error(order.body.error ?? `the gateway answered ${order.status}`);
      after.replaceChildren(notice('No book this time.', order.body.error ?? `The gateway answered ${order.status}.`, button('Try again', () => location.reload()), recorded()));
      return;
    }
    const { id, buyTx } = order.body as { id: string; buyTx: Hex };
    steps.done('order', `by throwaway wallet ${short(buyer.address)}; our test relay pays`);
    Object.assign(waiting, { id, buyTx });
    savePending(waiting);
  } else {
    stage.dataset.at = 'sealed';
    for (const k of ['numbers', 'sealed', 'order'] as const) steps.done(k, 'before this reload');
  }
  const { id, buyTx } = waiting!;
  bought = waiting!;
  steps.done('bought', buyTx ? explorer(buyTx, `book ${id}: ${short(buyTx, 8)}`) : `book ${id}, found on the chain`);

  steps.run('punched');
  let issueTx: Hex | null = bought.issueTx;
  for (let i = 0; i < 40 && !issueTx; i++) {
    const res = await json<{ tx?: Hex; error?: string }>(tunnel, `${gateway}/api/issue/${id}`, { method: 'POST' });
    if (res.status === 200 && res.body.tx) issueTx = res.body.tx;
    else if (res.status !== 425 && res.status !== 502 && res.status !== 503) {
      // Refunded, too old, or a point that must not be signed: this one can never be finished.
      if ([409, 410, 422].includes(res.status)) forgetPending();
      throw new Error(res.body.error ?? `the operator answered ${res.status}`);
    } else await sleep(1500);
  }
  if (!issueTx) throw new Error(`the operator has not issued book ${id} yet`);
  bought.issueTx = issueTx;
  savePending(bought);
  // A transaction that was dropped or reverted must not be read for ever: forget its hash, and Finish asks the operator again.
  const receipt = await chain.receipt(issueTx, true).catch((e: unknown) => {
    savePending({ ...bought!, issueTx: null });
    throw e;
  });
  let signatures: Hex | null = null;
  for (const l of receipt.logs) {
    if (l.address.toLowerCase() !== BOOKS) continue;
    try {
      signatures = (decodeEventLog({ abi: ABI, eventName: 'BookIssued', topics: l.topics, data: l.data }).args as unknown as { signatures: Hex }).signatures;
    } catch {
      // another event of the same contract
    }
  }
  if (!signatures) throw new Error('the issue transaction holds no signatures');
  stage.dataset.at = 'punched';
  // The die comes down; styles.css opens the hole in the envelope and the slip as it lands.
  steps.done('punched', explorer(issueTx, `${short(issueTx, 8)}: the contract paid the operator only after its own check`));

  steps.run('opened');
  const raw = hexToBytes(signatures);
  const headers: string[] = [];
  for (let i = 0; i < TICKETS_PER_BOOK; i++) {
    // Throws if the signature does not verify under the key both public nodes showed.
    headers.push(encodeHeader(openTicket(domain, sealed[i]!, decodeG1(raw.subarray(i * 128, (i + 1) * 128)), key)));
    if (i % 3 === 2) await breathe();
  }
  forgetSeats();
  settled('dead-exit');
  saveBook({ headers, next: 0, id: id!, epoch, buyTx: buyTx ?? issueTx, issueTx, counterExit: bought.counterExit });
  forgetPending();
  stage.dataset.at = 'open';
  steps.done('opened', `${headers.length} of ${TICKETS_PER_BOOK} good. The operator has never seen these numbers next to your order.`);

  const board = act('/ride', 'Board the bus', 'ticket');
  after.replaceChildren(
    notice('You hold 50 tickets.', 'Board the bus. It loads a new page on purpose: a new tunnel and a new exit, so the counter and the bus see different addresses.', board),
    el('p', { class: 'small' }, 'Riding straight after buying can be matched by time. With two or more wallets the local client holds their clocks until 20 new buyers came after you; with one it only tells you. This demo does not wait, and will tell you whether the node found you. An operator that buys books itself could still count itself among those buyers.'),
  );
}

run().catch(async (e: unknown) => {
  const why = e instanceof Error ? e.message : String(e);
  steps.fail(why);
  if (e instanceof MixnetDown && !ordered && again('dead-exit', 2)) {
    said('That exit stopped answering. Going on through another one.');
    after.replaceChildren(notice('The exit stopped answering.', bought?.id ? 'Going back to your paid book through another one.' : bought ? 'Looking for your order again through another one.' : 'No order had left yet. Starting the counter again through another one.'), await replay());
    await sleep(2500);
    location.reload();
    return;
  }
  settled('dead-exit');
  $('#line').textContent = 'The line did not answer.';
  said('No answer came back. The drums stay still.');
  if (bought?.id) {
    const finishable = loadPending() !== null;
    after.replaceChildren(
      notice(
        bought.issueTx ? 'Issued, but not read back yet.' : finishable ? 'Paid. The book is not here yet.' : 'This purchase cannot be finished.',
        bought.issueTx
          ? `${why}. The operator has issued your book. Finish it here: the numbers to open it are still in this tab.`
          : finishable
            ? `${why}. The book is bought and the contract holds the money; the operator may or may not have issued it. Finishing asks again. If it was never issued, our test relay can take the money back after an hour.`
            : `${why}. If the book was not issued, the contract holds the money and our test relay, which paid, can take it back after an hour.`,
        finishable ? button('Finish this book', () => location.reload()) : null,
        bought.issueTx || bought.buyTx ? explorer((bought.issueTx ?? bought.buyTx)!, bought.issueTx ? 'The issue on the explorer' : 'The purchase on the explorer') : null,
        act('/counter?another', 'Buy another book', 'line'),
        recorded(),
      ),
    );
    return;
  }
  if (loadPending()) {
    after.replaceChildren(
      notice('The answer to your order did not arrive.', `${why}. The order may have. This tab kept your numbers: it looks for that book before anything new is ordered.`, button('Look for my book', () => location.reload()), recorded()),
    );
    return;
  }
  if (e instanceof MixnetDown) {
    after.replaceChildren(mixnetDown());
    return;
  }
  after.replaceChildren(notice('The counter stopped.', why, button('Try again', () => location.reload()), recorded()));
});
