import { encodeFunctionData, parseAbi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { describe, expect, test } from 'vitest';
import type { Call } from '../src/names.ts';
import { balance, balanceOf, POOL, RARE, rig, USDT, W, word } from './fakes.ts';

const [A, B] = W as [Hex, Hex];
const MC = '0xcA11bde05977b3631167028862bE2a173976CA11';
const abi = parseAbi([
  'function getReserves()', 'function getEthBalance(address)', 'function getPair(address,address)', 'function transfer(address,uint256)',
  'function balances(address[],address[])', 'function balanceOfBatch(address[],uint256[])', 'function allowance(address,address)',
  'function aggregate3((address target, bool allowFailure, bytes callData)[])', 'function tryAggregate(bool, (address target, bytes callData)[])',
  'function getAmountsOut(uint256, address[])',
]); // prettier-ignore
const enc = (functionName: string, args: unknown[]) => encodeFunctionData({ abi, functionName, args } as never);
const call = (to: Hex, data: Hex, from?: Hex): Call => ({ method: 'eth_call', params: [{ to, data, ...(from ? { from } : {}) }, 'latest'] });
const batch = (inner: [Hex, Hex][], from?: Hex) => call(MC, enc('aggregate3', [inner.map(([target, callData]) => ({ target, allowFailure: true, callData }))]), from);
const bal = (who: Hex) => `0x70a08231${word(who)}` as Hex;
const logs = (f: object): Call => ({ method: 'eth_getLogs', params: [f] });
const topic = (a: Hex) => `0x${word(a)}`;

const route = async (declared: Hex[], c: Call, before: Call[] = []) => {
  const { rules } = rig({ declared });
  for (const b of before) await rules.route(b);
  return rules.route(c).then((r) => (r.to === 'wallet' ? r.wallet : r.to), (e: { code: number }) => e.code);
};

test.each<[string, Call]>([
  ['two users in a balance checker', call(MC, enc('balances', [[A, B], [USDT]]))],
  ['two getEthBalance in one batch', batch([[MC, enc('getEthBalance', [A])], [MC, enc('getEthBalance', [B])]])],
  ['two holders in aggregate3', batch([[USDT, bal(A)], [USDT, bal(B)]])],
  ['two holders in tryAggregate', call(MC, enc('tryAggregate', [false, [{ target: USDT, callData: bal(A) }, { target: USDT, callData: bal(B) }]]))],
  ['two addresses in one topic', logs({ topics: [null, [topic(A), topic(B)]] })],
  ['two in the address filter', logs({ address: [A, B] })],
  ['two owners in balanceOfBatch', call(POOL, enc('balanceOfBatch', [[A, B], [1n, 2n]]))],
  ['from A, balance of B', balanceOf(USDT, B, A)],
])('refused in both modes: %s', async (_, c) => {
  expect(await route([], c)).toBe(-32053);
  expect(await route([A, B], c)).toBe(-32053);
});

test('an estimate from A to B is refused once B is known, and a known address is found at any byte offset', async () => {
  const estimate: Call = { method: 'eth_estimateGas', params: [{ from: A, to: B, value: '0x1' }] };
  expect(await route([], estimate)).toBe(A); // B is any other payee: a stated limit
  expect(await route([], estimate, [balance(B)])).toBe(-32053);
  expect(await route([A, B], estimate)).toBe(-32053);
  const packed = call(POOL, `0x12345678ab${B.slice(2)}cd`, A);
  expect(await route([A, B], packed)).toBe(-32053);
  expect(await route([A, B], call(POOL, `0x12345678ab${B.slice(2).toUpperCase()}cd` as Hex))).toBe(B);
  const override: Call = { method: 'eth_call', params: [{ from: A, to: POOL, data: '0x' }, 'latest', { [B]: { balance: '0x1' } }] };
  expect(await route([A, B], override)).toBe(-32053);
});

test('ordinary app calls pass in both modes', async () => {
  for (const declared of [[], [A, B]] as Hex[][]) {
    // On a clock, a question about a rare contract waits for the wallet it belongs to.
    const nameless = declared.length ? -32052 : 'shared';
    expect(await route(declared, call(POOL, enc('getPair', [USDT, RARE])))).toBe(nameless);
    expect(await route(declared, call(POOL, enc('getAmountsOut', [10n, [USDT, RARE]])))).toBe(nameless);
    expect(await route(declared, batch([[POOL, enc('getReserves', [])], [RARE, enc('getReserves', [])]]))).toBe(nameless);
    expect(await route(declared, call(USDT, enc('getReserves', [])))).toBe('shared');
    expect(await route(declared, call(USDT, enc('transfer', [POOL, 5n]), A))).toBe(A);
    expect(await route(declared, call(USDT, `0x70a08231${'7'.padStart(64, '0')}`))).toBe('shared'); // a small number, not a holder
    expect(await route(declared, batch([[POOL, enc('getReserves', [])]], B))).toBe(B);
  }
});

test('my balance and a pool balance in one batch: fine when my wallets are declared, refused while farebox is guessing', async () => {
  const c = batch([[USDT, bal(A)], [USDT, bal(POOL)]]);
  expect(await route([A, B], c)).toBe(A);
  expect(await route([], c)).toBe(-32053);
});

describe('lanes by name', () => {
  test('each address its own; strangers too; nameless calls share lane 0', async () => {
    expect(await route([A, B], balance(A))).toBe(A);
    expect(await route([A, B], balance(POOL))).toBe(POOL);
    expect(await route([], { method: 'eth_getProof', params: [A, [], 'latest'] })).toBe(A);
    expect(await route([], { method: 'farebox_drip', params: [A] })).toBe(A);
    expect(await route([A], { method: 'eth_getCode', params: [POOL, 'latest'] })).toBe('shared');
    expect(await route([A, B], { method: 'eth_getCode', params: [USDT, 'latest'] })).toBe('shared');
    expect(await route([A, B], { method: 'eth_getCode', params: [POOL, 'latest'] })).toBe(-32052);
    expect(await route([A, B], { method: 'eth_getCode', params: [A, 'latest'] })).toBe(A);
    for (const method of ['eth_blockNumber', 'eth_gasPrice', 'eth_feeHistory']) expect(await route([], { method, params: [] })).toBe('timetable');
    expect(await route([], { method: 'eth_getBlockByNumber', params: ['latest', false] })).toBe('timetable');
    expect(await route([], { method: 'eth_getBlockByNumber', params: ['latest', true] })).toBe('shared');
    expect(await route([], { method: 'eth_chainId', params: [] })).toBe('local');
    expect(await route([], { method: 'eth_call', params: [{ from: `0x${'0'.repeat(40)}`, to: POOL, data: '0x' }, 'latest'] })).toBe('shared');
  });
  test('a raw transaction goes on the lane of whoever signed it', async () => {
    const signer = privateKeyToAccount(`0x${'42'.repeat(32)}`);
    const raw = await signer.signTransaction({ to: POOL, value: 1n, gas: 21000n, gasPrice: 1n, nonce: 0, chainId: 97, type: 'legacy' });
    expect(await route([A, B], { method: 'eth_sendRawTransaction', params: [raw] })).toBe(signer.address.toLowerCase());
    const toA = await signer.signTransaction({ to: A, value: 1n, gas: 21000n, gasPrice: 1n, nonce: 0, chainId: 97, type: 'legacy' });
    expect(await route([A], { method: 'eth_sendRawTransaction', params: [toA] })).toBe(-32053);
    expect(await route([], { method: 'eth_sendRawTransaction', params: ['0x1234'] })).toBe(-32602);
  });
});

test('what farebox cannot read stays here', async () => {
  for (const method of ['eth_sendTransaction', 'eth_subscribe', 'debug_traceCall', 'eth_newFilter', 'anvil_nodeInfo', 'wallet_getAssets']) expect(await route([], { method, params: [A, B] })).toBe(-32601);
  const odd: Call[] = [
    { method: 'eth_getBalance', params: [`${A} `, 'latest'] },
    { method: 'eth_getBalance', params: ['alice.bnb', 'latest'] },
    { method: 'eth_getBalance', params: { 0: A } as never },
    { method: 'eth_call', params: [{ to: USDT, data: '0x70a08231ff' }, 'latest'] },
    { method: 'eth_call', params: [{ to: USDT, data: bal(A), input: bal(B) }, 'latest'] },
    { method: 'eth_call', params: [{ to: USDT, data: '0x', wallets: 'x' }, 'latest'] },
    { method: 'eth_getStorageAt', params: [POOL, 1e40, 'latest'] },
    logs({ topics: ['0x12'] }),
  ];
  for (const c of odd) expect(await route([A, B], c), JSON.stringify(c)).toBe(-32602);
});

test('a hash farebox did not send is refused once two wallets are known', async () => {
  const receipt: Call = { method: 'eth_getTransactionReceipt', params: [`0x${'ee'.repeat(32)}`] };
  expect(await route([], receipt)).toBe('shared');
  expect(await route([], receipt, [balance(A)])).toBe('shared');
  expect(await route([], receipt, [balance(A), balance(B)])).toBe(-32053);
  const { rules } = rig({ declared: [A, B] });
  rules.state.hashes[`0x${'ee'.repeat(32)}`] = A;
  expect(await rules.route(receipt)).toEqual({ to: 'hash', lane: A });
});

test('a refused request teaches nothing', async () => {
  const { rules } = rig();
  await rules.route(batch([[USDT, bal(A)], [USDT, bal(B)]])).catch(() => {});
  expect(rules.seen.size).toBe(0);
});

test('a rare token belongs to the first of your wallets that asks, a common one to all', async () => {
  const { rules } = rig({ declared: [A, B] });
  await rules.route(balanceOf(RARE, A));
  await expect(rules.route(balanceOf(RARE, B))).rejects.toMatchObject({ code: -32053 });
  await expect(rules.route(call(USDT, enc('allowance', [B, RARE])))).rejects.toMatchObject({ code: -32053 });
  await rules.route(balanceOf(USDT, A));
  await rules.route(balanceOf(USDT, B));
  expect(await rules.route(call(RARE, enc('getReserves', [])))).toMatchObject({ wallet: A, atOnce: false }); // names no wallet, and still says whose it is
  rules.allowLinkedUntil = Infinity;
  expect(await rules.route(balanceOf(RARE, B))).toMatchObject({ wallet: B });
});

test('the wallet that paid does not ride', async () => {
  const { rules } = rig();
  rules.state.payers.push(A);
  await expect(rules.route(balance(A))).rejects.toThrow('paid for a book');
  expect(await rules.route(balance(B))).toMatchObject({ wallet: B });
});

test('a rare contract without an owner goes to the wallet a person called live, and stays with it', async () => {
  const { rules } = rig({ declared: [A, B] });
  await expect(rules.route(call(RARE, enc('getReserves', [])))).rejects.toMatchObject({ code: -32052 });
  rules.liveWallet = () => B;
  expect(await rules.route(call(RARE, enc('getReserves', [])))).toMatchObject({ wallet: B });
  await expect(rules.route(balanceOf(RARE, A))).rejects.toMatchObject({ code: -32053 });
  // One contract is B's, nobody asked about the other yet: both are B's now.
  expect(await rules.route(batch([[RARE, enc('getReserves', [])], [POOL, enc('getReserves', [])]]))).toMatchObject({ wallet: B });
  expect(rules.state.marks[POOL]).toBe(B);
  rules.state.payers.push(B);
  await expect(rules.route(call(RARE, enc('getReserves', [])))).rejects.toThrow('paid for a book');
});

test('nor does anyone ask the gateway about the wallet that paid', async () => {
  const { rules } = rig({ declared: [A] });
  rules.state.payers.push(B);
  await expect(rules.route(call(USDT, bal(B)))).rejects.toThrow('paid for a book');
  expect(await rules.route(call(USDT, bal(POOL)))).toMatchObject({ to: 'shared' });
});

test('it warns when a new wallet was already asked for on the shared lane, and when learning mode meets a second one', async () => {
  const { rules, said } = rig();
  await rules.route({ method: 'eth_getCode', params: [A, 'latest'] });
  await rules.route(call(POOL, `0x12345678${word(B)}`));
  await rules.route(balance(B));
  expect(said.join()).toContain('asked about earlier');
  await rules.route(balance(POOL));
  expect(said.join()).toContain('Two wallets seen');
});
