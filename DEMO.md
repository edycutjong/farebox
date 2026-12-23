# Try it

Node 22 (from 22.18), Node 24 (from 24.2) or Node 26 and later. Everything here is on BSC testnet; the tickets cost test tokens only.

**Today nobody outside can buy a ticket**, because the contract is not on the live testnet yet. A fresh install answers what needs no ticket, such as `cast chain-id` and `cast block-number`. Everything about a wallet gets `-32051`, no tickets left. What the rest looks like with tickets is recorded in [evidence/apps.json](evidence/apps.json), with tickets we bought on a local fork.

```
npm ci
npm run farebox -- run --address 0xYourWallet
```

This starts a node address on your machine, `http://127.0.0.1:8545`. It says how many tickets you have, checks the gateway's public record on BSC, and opens a tunnel when one is first needed, printing which exit it uses. A tunnel usually takes about 14 seconds to start; a try that has not started after 60 seconds is dropped, and after four failed tries the request returns an error.

## Your usual tools, pointed at farebox

**cast**

```
cast balance 0xYourWallet --rpc-url http://127.0.0.1:8545 --rpc-timeout 120
```

**viem**

```ts
createPublicClient({ chain: bscTestnet, transport: http('http://127.0.0.1:8545', { timeout: 120_000 }), ccipRead: false })
```

`ccipRead: false` matters. A contract can answer "look it up at this web address", and viem then fetches that address directly, past farebox and the mixnet. ethers has the same habit; there it is `provider.disableCcipRead = true`.

**A browser wallet.** Add a network with the RPC address `http://127.0.0.1:8545` and chain id 97. Use a browser profile of its own with one account in it. Wallets keep contacting the default nodes of their *other* networks, and farebox cannot stop that. In our ten-minute test with MetaMask, one account on a connected page, with a call recorder in front of farebox, used 26 tickets, and the wallet contacted 12 hosts of its own directly ([evidence/wallet-session.json](evidence/wallet-session.json)).

## Several wallets

```
npm run farebox -- run --address 0xFirst --address 0xSecond
npm run farebox -- start
npm run farebox -- status
npm run farebox -- live 0xFirst
```

- Each wallet gets its own tunnel and its own random clock, about every 30 minutes. Your app is answered from the last refresh, so a balance can be half an hour old or more. `live` lets one wallet's questions leave at once for ten minutes.
- `start` puts new wallets on their clocks. The first one begins after a random wait, half an hour on average, each further one at a random moment within 7 days, so that they do not appear together. Until then the answer is `-32052`, no answer yet. Once the contract is live, the clocks start by themselves when enough other people have bought.
- A question about a contract few people use, or about the code at an address, without a wallet of yours in it, waits for the wallet it belongs to, or for the one you call `live`.
- A wallet that paid for a book is not asked about at all: its purchase is public.
- A request that names two of your wallets is refused with `-32053`, because it would tell the node that they belong together.
- **A wallet you did not declare is not protected.** farebox cannot know that it is yours.
- Leave the client running. In our simulation, hours in which all your wallets are awake together give them away after some days.

## Tickets

```
npm run farebox -- buy --keyfile FILE        # farebox signs; the file is read once and not stored
npm run farebox -- buy --from 0xYourPayer    # or: prints two transactions for any wallet to sign,
npm run farebox -- buy --raw 0x… --raw 0x…   #     and sends them once you give them back signed
```

A purchase is public on chain, with its sender. Pay from a separate wallet: farebox answers nothing about the one that paid. Buying works once the contract is on BSC testnet. We ran whole purchases on a local fork of BSC testnet with `npm run fork-books` ([evidence/book.json](evidence/book.json)); that script needs the operator's keys, so it does not run from a fresh clone.

## When there is no mixnet

Every request that has to leave gets `-32050`. What farebox knows already, such as the chain id or a wallet's last refresh, is still answered. farebox has no direct path to fall back to.
