/** Reads which addresses a JSON-RPC call names, and which contracts it asks. Refuses what it cannot read. */
import { decodeFunctionData, parseAbi, type Hex } from 'viem';

export interface Call {
  method: string;
  params: unknown[];
}
export interface Names {
  sender: Hex | null;
  /** Addresses whose balance, tokens, nonce or history the call asks about. */
  holders: Set<Hex>;
  /** Contracts the call asks: targets, spenders, log filters. A rare one marks whoever asks. */
  contracts: Set<Hex>;
  /** Every hex value of the call, lower case, for finding an address at any byte offset. */
  haystack: string[];
}

export class Unreadable extends Error {
  override name = 'Unreadable';
}

const TOKEN = parseAbi([
  'function balanceOf(address owner)',
  'function allowance(address owner, address spender)',
  'function balanceOf(address owner, uint256 id)',
  'function balanceOfBatch(address[] owners, uint256[] ids)',
  'function safeBatchTransferFrom(address from, address to, uint256[] ids, uint256[] amounts, bytes data)',
  'function getEthBalance(address user)',
  'function balances(address[] users, address[] tokens)',
]);
const BATCH = parseAbi([
  'struct Call { address target; bytes callData; }',
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Call3Value { address target; bool allowFailure; uint256 value; bytes callData; }',
  'function aggregate(Call[] calls)',
  'function aggregate3(Call3[] calls)',
  'function aggregate3Value(Call3Value[] calls)',
  'function tryAggregate(bool requireSuccess, Call[] calls)',
  'function blockAndAggregate(Call[] calls)',
  'function tryBlockAndAggregate(bool requireSuccess, Call[] calls)',
]);
const SELECTORS = new Set([
  '70a08231', 'dd62ed3e', '00fdd58e', '4e1273f4', '2eb2c2d6', '4d2301cc', 'f0002ea9',
  '252dba42', '82ad56cb', '174dea71', 'bce38bd7', 'c3077fa9', '399542e9',
]); // prettier-ignore

const ADDRESS = /^0x[0-9a-f]{40}$/i;
const TAGS = new Set(['latest', 'pending', 'safe', 'finalized', 'earliest']);
const SMALL = 1n << 32n; // below this, a word is a number and not an address
const lower = (a: string) => a.toLowerCase() as Hex;
const isRealAddress = (a: string) => BigInt(a) > SMALL;

/** Object keys a call may contain. Any other key has to be hex itself (state overrides, storage slots). */
const KEYS = new Set(
  ('from to data input value gas gasPrice maxFeePerGas maxPriorityFeePerGas nonce type chainId accessList address storageKeys ' +
    'authorizationList r s v yParity blockHash requireCanonical blockNumber fromBlock toBlock topics balance code state stateDiff ' +
    'movePrecompileToAddress').split(' '),
);

/** Collects every hex value and refuses values of a shape in which an address could hide. */
function collect(value: unknown, into: string[], depth = 0): void {
  if (depth > 8) throw new Unreadable('nested too deeply');
  if (value === null || value === undefined || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) && !(value >= 0 && value <= 100)) throw new Unreadable('a number that is not a small one');
    return;
  }
  if (typeof value === 'string') {
    if (TAGS.has(value)) return;
    if (!/^0x[0-9a-f]*$/i.test(value)) throw new Unreadable(`not a hex value: ${value.slice(0, 20)}`);
    into.push(value.slice(2).toLowerCase());
    return;
  }
  if (Array.isArray(value)) return value.forEach((v) => collect(v, into, depth + 1));
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (!KEYS.has(key)) collect(key, into, depth + 1);
    collect(v, into, depth + 1);
  }
}

/** True if the 20 bytes of the address stand anywhere in the call, at any byte offset. */
export function mentions(names: Names, address: Hex): boolean {
  const needle = address.slice(2).toLowerCase();
  // A quantity may have an odd number of digits, so both nibble positions are searched there.
  return names.haystack.some((h) => {
    for (let at = h.indexOf(needle); at !== -1; at = h.indexOf(needle, at + 1)) if (at % 2 === 0 || h.length % 2 === 1) return true;
    return false;
  });
}

function address(value: unknown): Hex {
  if (typeof value !== 'string' || !ADDRESS.test(value)) throw new Unreadable('expected an address');
  return lower(value);
}

function readCallData(to: Hex | null, data: Hex, names: Names, depth = 0): void {
  if (depth > 3) throw new Unreadable('batches inside batches');
  if (to !== null) names.contracts.add(to);
  const selector = data.slice(2, 10).toLowerCase();
  if (!SELECTORS.has(selector)) return; // still searched byte by byte for known addresses
  const hold = (...list: readonly Hex[]) => list.filter(isRealAddress).forEach((a) => names.holders.add(lower(a)));
  let decoded;
  try {
    decoded = decodeFunctionData({ abi: [...TOKEN, ...BATCH], data });
  } catch {
    throw new Unreadable('call data that does not decode');
  }
  const { functionName: name, args } = decoded;
  switch (name) {
    case 'balanceOf':
    case 'getEthBalance':
      return hold(args[0]);
    case 'allowance':
      names.contracts.add(lower(args[1]));
      return hold(args[0]);
    case 'balanceOfBatch':
      return hold(...args[0]);
    case 'safeBatchTransferFrom':
      return hold(args[0], args[1]);
    case 'balances':
      args[1].filter(isRealAddress).forEach((a) => names.contracts.add(lower(a)));
      return hold(...args[0]);
    default: {
      const calls = (name === 'tryAggregate' || name === 'tryBlockAndAggregate' ? args[1] : args[0]) as readonly { target: Hex; callData: Hex }[];
      for (const c of calls) readCallData(lower(c.target), c.callData, names, depth + 1);
    }
  }
}

/** Reads a call of one of the served methods. `recover` gives the signer of a raw transaction. */
export async function readNames(call: Call, recover: (raw: Hex) => Promise<Hex>): Promise<Names> {
  const names: Names = { sender: null, holders: new Set(), contracts: new Set(), haystack: [] };
  if (!Array.isArray(call.params)) throw new Unreadable('params must be a list');
  collect(call.params, names.haystack);
  const [first] = call.params;
  switch (call.method) {
    case 'eth_getBalance':
    case 'eth_getTransactionCount':
    case 'eth_getProof':
    case 'farebox_drip':
      names.holders.add(address(first));
      break;
    case 'eth_getCode':
    case 'eth_getStorageAt':
      names.contracts.add(address(first));
      break;
    case 'eth_call':
    case 'eth_estimateGas':
    case 'eth_createAccessList': {
      if (typeof first !== 'object' || first === null || Array.isArray(first)) throw new Unreadable('expected a call object');
      const c = first as Record<string, unknown>;
      // Scripts often send the zero address as a sender, which names nobody.
      if (c.from != null && isRealAddress(address(c.from))) names.sender = address(c.from);
      if (c.data != null && c.input != null && c.data !== c.input) throw new Unreadable('data and input differ');
      const data = (c.input ?? c.data ?? '0x') as Hex;
      if (typeof data !== 'string') throw new Unreadable('call data must be hex');
      readCallData(c.to == null ? null : address(c.to), data, names);
      break;
    }
    case 'eth_sendRawTransaction':
      if (typeof first !== 'string') throw new Unreadable('expected a raw transaction');
      try {
        names.sender = lower(await recover(first as Hex));
      } catch {
        throw new Unreadable('a transaction whose sender cannot be recovered');
      }
      break;
    case 'eth_getLogs': {
      if (typeof first !== 'object' || first === null || Array.isArray(first)) throw new Unreadable('expected a filter');
      const f = first as { address?: unknown; topics?: unknown };
      if (f.address != null) (Array.isArray(f.address) ? f.address : [f.address]).forEach((a) => names.contracts.add(address(a)));
      if (f.topics != null) {
        if (!Array.isArray(f.topics)) throw new Unreadable('topics must be a list');
        for (const t of f.topics.flat() as unknown[]) {
          if (t === null) continue;
          if (typeof t !== 'string' || !/^0x[0-9a-f]{64}$/i.test(t)) throw new Unreadable('a topic has 32 bytes');
          if (/^0x0{24}/.test(t) && BigInt(t) > SMALL) names.holders.add(lower('0x' + t.slice(26)));
        }
      }
    }
  }
  return names;
}
