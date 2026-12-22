# Try it

Node 22.18 or newer. Everything here is on BSC testnet; the tickets cost test tokens only.

```
npm ci
npm run farebox -- run --address 0xYourWallet
```

This starts a node address on your machine, `http://127.0.0.1:8545`. It says how many tickets you have, checks the gateway's public record on BSC, and opens a tunnel when one is first needed, printing which exit it uses. A tunnel needs 10 to 60 seconds to start.

## Your usual tools, with one setting changed

**cast**

```
cast balance 0xYourWallet --rpc-url http://127.0.0.1:8545 --rpc-timeout 120
```

**viem**

```ts
createPublicClient({ chain: bscTestnet, transport: http('http://127.0.0.1:8545', { timeout: 120_000 }), ccipRead: false })
```

`ccipRead: false` matters. A contract can answer "look it up at this web address", and viem then fetches that address directly, past farebox and the mixnet. ethers has the same habit; there it is `provider.disableCcipRead = true`.

**A browser wallet.** Add a network with the RPC address `http://127.0.0.1:8545` and chain id 97. Use a browser profile of its own with one account in it. Wallets keep asking the default nodes of their *other* networks about all your accounts, and farebox cannot stop that. In our ten-minute test with MetaMask, one account on a connected page used 26 tickets, and the wallet contacted 12 hosts of its own directly ([evidence/wallet-session.json](evidence/wallet-session.json)).

## Several wallets

```
npm run farebox -- run --address 0xFirst --address 0xSecond
npm run farebox -- status
npm run farebox -- live 0xFirst
```

- Each wallet gets its own tunnel and its own random clock, about every 30 minutes. Your app is answered from the last refresh, so a balance can be half an hour old or more. `live` lets one wallet's questions leave at once for ten minutes.
- Before the first refresh the answer is `-32052`, no answer yet.
- A request that names two of your wallets is refused with `-32053`, because it would tell the node that they belong together.
- **A wallet you did not declare is not protected.** farebox cannot know that it is yours.
- Leave the client running. Hours in which all your wallets are awake together give them away after some days.

## Tickets

```
npm run farebox -- buy --keyfile FILE        # farebox signs; the file is read once and not stored
npm run farebox -- buy --from 0xYourPayer    # or: prints two transactions for any wallet to sign,
npm run farebox -- buy --raw 0x… --raw 0x…   #     and sends them once you give them back signed
```

A purchase is public on chain, with its sender. Buying works once the contract is on BSC testnet; until then `npm run fork-books` runs whole purchases on a local fork.

## When there is no mixnet

Every request gets `-32050`. farebox has no direct path to fall back to.
