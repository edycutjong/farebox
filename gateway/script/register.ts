/**
 * Writes the gateway's ERC-8004 record on BSC testnet, without gas: MegaFuel sponsors the registry there.
 * node gateway/script/register.ts [--id N] [--open]     without --id it registers, with it it updates the record
 */
import { parseArgs } from 'node:util';
import { createPublicClient, encodeFunctionData, http, parseAbi, parseEventLogs, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { BOOKS, CHAIN_ID, GATEWAY, REGISTRY } from '../../client/src/pinned.ts';

const MEGAFUEL = 'https://bsc-megafuel-testnet.nodereal.io';
const abi = parseAbi([
  'function register(string agentURI) returns (uint256 agentId)',
  'function setAgentURI(uint256 agentId, string newURI)',
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
]);
const { values } = parseArgs({ options: { id: { type: 'string' }, open: { type: 'boolean', default: false } } });
const record = {
  type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
  name: 'farebox',
  description: 'BNB Chain node access paid with one-use blind tickets, meant to be reached over the Nym mixnet. A hackathon project on testnet; one operator.',
  services: [
    { name: 'web', endpoint: GATEWAY },
    { name: 'farebox-rpc', endpoint: `${GATEWAY}/api/rpc`, version: '1' },
  ],
  x402Support: false,
  active: true,
  registrations: values.id ? [{ agentId: Number(values.id), agentRegistry: `eip155:${CHAIN_ID}:${REGISTRY}` }] : [],
  farebox: { books: `eip155:${CHAIN_ID}:${BOOKS}`, chains: [97, 5611, 56, 204], open: values.open },
};
const uri = `data:application/json;base64,${Buffer.from(JSON.stringify(record)).toString('base64')}`;
const account = privateKeyToAccount(process.env.RELAY_KEY as Hex);
const chain = createPublicClient({ chain: bscTestnet, transport: http('https://bsc-testnet-rpc.publicnode.com') });
const paymaster = async <T>(method: string, params: unknown[]): Promise<T> => {
  const res = await fetch(MEGAFUEL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const a = (await res.json()) as { result?: T; error?: { message: string } };
  if (a.error) throw new Error(`MegaFuel: ${a.error.message}`);
  return a.result as T;
};

const data = values.id
  ? encodeFunctionData({ abi, functionName: 'setAgentURI', args: [BigInt(values.id), uri] })
  : encodeFunctionData({ abi, functionName: 'register', args: [uri] });
const gas = ((await chain.estimateGas({ account: account.address, to: REGISTRY, data })) * 12n) / 10n;
const { sponsorable } = await paymaster<{ sponsorable: boolean }>('pm_isSponsorable', [{ from: account.address, to: REGISTRY, value: '0x0', data, gas: `0x${gas.toString(16)}` }]);
if (!sponsorable) throw new Error('MegaFuel does not sponsor this call now');
const nonce = await chain.getTransactionCount({ address: account.address, blockTag: 'pending' });
const raw = await account.signTransaction({ to: REGISTRY, data, gas, gasPrice: 0n, nonce, chainId: CHAIN_ID, type: 'legacy' });
const hash = await paymaster<Hex>('eth_sendRawTransaction', [raw]);
const receipt = await chain.waitForTransactionReceipt({ hash, timeout: 120_000 });
const id = values.id ?? parseEventLogs({ abi, logs: receipt.logs, eventName: 'Transfer' })[0]?.args.tokenId.toString();
console.log(JSON.stringify({ status: receipt.status, agentId: id, transaction: hash, explorer: `https://testnet.bscscan.com/tx/${hash}`, gasPrice: '0', gasUsed: Number(receipt.gasUsed), sponsoredBy: 'MegaFuel (testnet)', owner: account.address }, null, 2));
