# Try it

Node 22 (from 22.18), Node 24 (from 24.2) or Node 26 and later. The `cast` commands below need [Foundry](https://getfoundry.sh). Everything here is on BSC testnet; the tickets cost test tokens only.

**You need no wallet and no funds.** `buy --test` makes a throwaway wallet that signs the order, and our test relay pays the contract (20 books an hour for everybody together).

```
npm ci
npm run farebox -- buy --test
npm run farebox -- run --address 0xYourWallet
```

Buying takes about a minute and a half, most of it the tunnel. When the tickets are used up, everything about a wallet gets `-32051`, no tickets left. Recorded runs with `cast` and viem: [evidence/apps.json](evidence/apps.json).

The last line starts a node address on your machine, `http://127.0.0.1:8545`. It says how many tickets you have, checks the gateway's public record on BSC, and opens a tunnel when one is first needed, printing which exit it uses. A tunnel usually takes about 15 seconds to start; a try that has not started after 60 seconds is dropped, and after four failed tries the request returns an error.

## Your usual tools, pointed at farebox

**cast**

```
cast balance 0xYourWallet --rpc-url http://127.0.0.1:8545 --rpc-timeout 120
```

**A transfer.** A new wallet needs test gas. Our relay gives it a little, for one ticket, then `cast send` works as you know it:

```
cast rpc farebox_drip 0xYourWallet --rpc-url http://127.0.0.1:8545 --rpc-timeout 120
cast send 0xSomebody --value 1gwei --private-key … --rpc-url http://127.0.0.1:8545 --rpc-timeout 120
```

The whole way recorded, from `buy --test` to a mined transfer: [evidence/journey.json](evidence/journey.json), made by `node report/src/journey.ts`.

**viem**

```ts
createPublicClient({ chain: bscTestnet, transport: http('http://127.0.0.1:8545', { timeout: 120_000 }), ccipRead: false })
```

`ccipRead: false` matters. A contract can answer "look it up at this web address", and viem then fetches that address directly, past farebox and the mixnet. ethers has the same habit; there it is `provider.disableCcipRead = true`.

**A browser wallet.** Add a network with the RPC address `http://127.0.0.1:8545` and chain id 97. Use a browser profile of its own with one account in it. Wallets keep contacting the default nodes of their *other* networks, and farebox cannot stop that. In our ten-minute test with MetaMask, one account on a connected page, with a call recorder in front of farebox, used 26 tickets, and the wallet contacted 12 hosts of its own directly ([evidence/wallet-session.json](evidence/wallet-session.json)). If MetaMask says "Unavailable network connection", open the network in its settings and press Save: that cleared it the one time we saw it. We did not find the cause.

## Several wallets

```
npm run farebox -- run --address 0xFirst --address 0xSecond
npm run farebox -- start
npm run farebox -- status
npm run farebox -- live 0xFirst
```

- Each wallet gets its own tunnel and its own random clock, about every 30 minutes. Your app is answered from the last refresh, so a balance can be half an hour old or more. `live` lets one wallet's questions leave at once for ten minutes.
- `start` puts new wallets on their clocks. The first one begins after a random wait, half an hour on average, each further one at a random moment within 7 days, so that they do not appear together. Until then the answer is `-32052`, no answer yet. The clocks start by themselves when enough other people have bought; our own test buyers are not counted.
- A question about a contract few people use, or about the code at an address, without a wallet of yours in it, waits for the wallet it belongs to, or for the one you call `live`.
- A wallet that paid for a book is not asked about at all: its purchase is public.
- A request that names two of your wallets is refused with `-32053`, because it would tell the node that they belong together.
- **A wallet you did not declare is not protected.** farebox cannot know that it is yours.
- Leave the client running. In our simulation, hours in which all your wallets are awake together give them away after some days.

## Tickets

```
npm run farebox -- buy --test                # a free test book, paid by our relay
npm run farebox -- buy --keyfile FILE        # farebox signs; the file is read once and not stored
npm run farebox -- buy --from 0xYourPayer    # or: prints two transactions for any wallet to sign,
npm run farebox -- buy --raw 0x… --raw 0x…   #     and sends them once you give them back signed
```

A purchase is public on chain, with its sender. Pay from a separate wallet: farebox answers nothing about the one that paid. The payer needs a little test BNB for gas and one test dollar (tFBX) a book. Anybody may mint those:

```
cast send 0xfa408ab62a3c21dd5c95c67f000c978b8d5c18bd 'mint(address,uint256)' 0xYourPayer 1000000000000000000 --legacy --rpc-url https://bsc-testnet-rpc.publicnode.com --private-key …
```

That line goes to a public node directly, not through the mixnet; it names only the payer, and the payer is public anyway. The books sold up to block 150720639: [evidence/live-books.json](evidence/live-books.json), read back from the chain with `node report/src/live-books.ts`. A book that is not issued within the hour can be taken back with `farebox refund ID --keyfile FILE`; a test book goes back to the relay that paid.

## When there is no mixnet

Every request that has to leave gets `-32050`. What farebox knows already, such as the chain id or a wallet's last refresh, is still answered. farebox has no direct path to fall back to.
