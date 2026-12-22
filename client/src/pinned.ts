/** What a client release trusts. A record on chain that names anything else is refused. */
export const CHAIN_ID = 97;
export const BOOKS = '0xe9f0b06d09d53cbf105f044106460cd7746a30f2';
export const TOKEN = '0xfa408ab62a3c21dd5c95c67f000c978b8d5c18bd';
export const GATEWAY = 'https://farebox-bnb.vercel.app';
/** ERC-8004 identity registry on BSC testnet. */
export const REGISTRY = '0x8004a818bfb912233c491871b3d84c89a494bd9e';
/** Our record in it: https://testnet.bscscan.com/nft/0x8004a818bfb912233c491871b3d84c89a494bd9e/3332 */
export const AGENT_ID = 3332n;
/** Two public nodes that the operator of the gateway does not run. */
export const PUBLIC_NODES = ['https://bsc-testnet-dataseed.bnbchain.org', 'https://bsc-testnet-rpc.publicnode.com'] as const;
/** Start of epoch 0, as the contract has it. An epoch lasts 60 days, and a ticket is good in its own and the next one. */
export const GENESIS_S = 1_797_897_600;
export const epochAt = (ms: number): number => Math.floor((ms / 1000 - GENESIS_S) / (60 * 86_400));
