/** The closed list. A method that is not on it is refused: one we cannot read could carry two of your wallets. */
export const LOCAL = new Set(['eth_chainId', 'net_version', 'web3_clientVersion', 'eth_syncing', 'net_listening', 'eth_accounts']);
/** Answered from the free timetable. `eth_getBlockByNumber` joins them for the latest block with its transaction hashes. */
export const TIMETABLE = new Set(['eth_blockNumber', 'eth_gasPrice', 'eth_maxPriorityFeePerGas', 'eth_feeHistory']);
export const HASHES = new Set(['eth_getTransactionReceipt', 'eth_getTransactionByHash']);
/** Mainnets are served for reading only. */
export const READ_ONLY = new Set([56, 204]);
export const OF_AN_ADDRESS = new Set(['eth_getBalance', 'eth_getTransactionCount', 'eth_getProof', 'farebox_drip']);
/** They belong to a transaction that is public seconds later, so they never wait. */
export const AT_ONCE = new Set(['eth_estimateGas', 'eth_createAccessList', 'eth_sendRawTransaction', 'farebox_drip']);
const OTHER = [
  'eth_call', 'eth_estimateGas', 'eth_createAccessList', 'eth_sendRawTransaction', 'eth_getCode', 'eth_getStorageAt', 'eth_getLogs',
  'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getBlockReceipts', 'eth_getBlockTransactionCountByNumber', 'eth_getBlockTransactionCountByHash',
]; // prettier-ignore

/** What the gateway takes for a ticket. */
export const SERVED = new Set([...TIMETABLE, ...HASHES, ...OF_AN_ADDRESS, ...OTHER]);
