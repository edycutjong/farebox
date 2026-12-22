/** An ordinary viem script. Nothing in it knows farebox; only the RPC address is set from outside. */
import { createPublicClient, createWalletClient, erc20Abi, formatEther, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const transport = http(process.env.RPC_URL, { timeout: 120_000, retryCount: 0 });
const account = privateKeyToAccount(process.env.TEST_KEY as `0x${string}`);
// A contract may tell viem to fetch a web address (ERC-3668). That call would leave this script directly, so it is off.
const client = createPublicClient({ chain: bscTestnet, transport, ccipRead: false });
console.log('chain', await client.getChainId());
console.log('block', String(await client.getBlockNumber()));
console.log('balance', formatEther(await client.getBalance({ address: account.address })));
console.log('nonce', await client.getTransactionCount({ address: account.address }));
console.log('token balance', String(await client.readContract({ address: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd', abi: erc20Abi, functionName: 'balanceOf', args: [account.address] })));
const wallet = createWalletClient({ account, chain: bscTestnet, transport });
await wallet.sendTransaction({ to: account.address, value: 0n, gas: 21_000n, gasPrice: 100_000_000n, nonce: 0 }).then(
  (hash) => console.log('sent', hash),
  (e: { details?: string; shortMessage?: string }) => console.log('send: the node says', e.details ?? e.shortMessage),
);
