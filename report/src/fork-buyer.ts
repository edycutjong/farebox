/** One of our test buyers on the fork: buys its books with the client's own purchase code. Started by fork-books.ts. */
import { parseEther, type Hex, keccak256 } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { Books } from '@farebox/client/books';
import { buyBook, Chain } from '@farebox/client/chain';
import { systemRandom } from '@farebox/client/clock';
import { BOOKS, CHAIN_ID, TOKEN } from '@farebox/client/pinned';
import { encodeFunctionData, parseAbi } from 'viem';
import { loopback } from './loopback.ts';

const [node, gateway, count, ...jobs] = process.argv.slice(2) as [string, string, string, ...string[]];
await Promise.all(
  jobs.map(async (job) => {
    const [key, file] = job.split('=') as [Hex, string];
    const account = privateKeyToAccount(key);
    const chain = new Chain(loopback, [node, node], BOOKS);
    const data = encodeFunctionData({ abi: parseAbi(['function mint(address,uint256)']), functionName: 'mint', args: [account.address, parseEther('20')] });
    const mint = await chain.sign(account, CHAIN_ID, [{ to: TOKEN, data, gas: 100_000n }]);
    await chain.broadcast(mint);
    await chain.receipt(keccak256(mint[0]!), false, 200);
    const store = new Books(file);
    store.books.splice(0, store.books.length, ...store.books.filter((b) => b.status === 'good')); // half-bought books of an older fork
    for (let i = store.books.length; i < Number(count); i++) {
      const book = await buyBook({ chain, door: loopback, gateway, chainId: CHAIN_ID, token: TOKEN, store, random: systemRandom, now: Date.now, say: () => {}, pollMs: 300 }, account);
      console.log(JSON.stringify({ buyer: account.address, id: book.id, buyTx: book.buyTx, issueTx: book.issueTx, epoch: book.epoch, goodTickets: book.tickets.filter((t) => t.state === 'good').length }));
    }
  }),
);
