/** What every refresh asks about, whichever wallet it is for. Changing a list changes what all clients ask. */
import { encodeFunctionData, parseAbi, type Hex } from 'viem';
import type { Call } from './names.ts';

export const MULTICALL3 = '0xca11bde05977b3631167028862be2a173976ca11';
const lower = (list: string[]) => list.map((a) => a.toLowerCase() as Hex);

/** Tokens in the common refresh, by chain. */
export const COMMON_TOKENS: Record<number, readonly Hex[]> = {
  97: lower([
    '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd', // WBNB
    '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd', // USDT
    '0x64544969ed7EBf5f083679233325356EbE738930', // USDC
    '0xeD24FC36d5Ee211Ea25A80239Fb8C4Cfd80f12Ee', // BUSD
  ]),
  56: lower([
    '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', // WBNB
    '0x55d398326f99059fF775485246999027B3197955', // USDT
    '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', // USDC
    '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', // BTCB
    '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', // ETH
    '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', // CAKE
  ]),
  5611: lower(['0x4200000000000000000000000000000000000006']), // WBNB
  204: lower(['0x4200000000000000000000000000000000000006']),
};

/** Contracts so widely used that asking about them says little about anyone. */
export const COMMON_CONTRACTS: Record<number, readonly Hex[]> = {
  97: lower([MULTICALL3, '0xD99D1c33F9fC3444f8101754aBC46c52416550D1']), // PancakeSwap router
  56: lower([MULTICALL3, '0x10ED43C718714eb63d5aA57B78B54704E256024E']), // PancakeSwap router
  5611: lower([MULTICALL3]),
  204: lower([MULTICALL3]),
};

export function isCommon(chain: number, contract: Hex): boolean {
  return [COMMON_TOKENS[chain], COMMON_CONTRACTS[chain]].some((l) => l?.includes(contract));
}

const ABI = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function aggregate3((address target, bool allowFailure, bytes callData)[]) view returns ((bool success, bytes returnData)[])',
]);

export function balanceOfCall(token: Hex, wallet: Hex): Call {
  const data = encodeFunctionData({ abi: ABI, functionName: 'balanceOf', args: [wallet] });
  return { method: 'eth_call', params: [{ to: token, data }, 'latest'] };
}

/** The three calls that open every refresh: balance, nonce, common tokens. */
export function refreshCalls(chain: number, wallet: Hex): Call[] {
  const data = encodeFunctionData({
    abi: ABI,
    functionName: 'aggregate3',
    args: [
      (COMMON_TOKENS[chain] ?? []).map((target) => ({
        target,
        allowFailure: true,
        callData: encodeFunctionData({ abi: ABI, functionName: 'balanceOf', args: [wallet] }),
      })),
    ],
  });
  return [
    { method: 'eth_getBalance', params: [wallet, 'latest'] },
    { method: 'eth_getTransactionCount', params: [wallet, 'pending'] },
    { method: 'eth_call', params: [{ to: MULTICALL3, data }, 'latest'] },
  ];
}
export { ABI as READ_ABI };
