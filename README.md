# Farebox

Pay for BNB node access with one-use tickets, because hiding your IP is pointless while every request carries the same API key.

You point your wallet at `http://127.0.0.1:8545`. Farebox sends each of your wallets through its own Nym tunnel, on its own random clock, and pays with blind tickets: the node can check that a ticket was bought, and cannot tell which purchase it came from.

```
your wallet ─► farebox on your machine ─► one Nym tunnel per wallet ─► exit ─► farebox gateway ─► BNB node
                    │                                                            checks the ticket, burns it
                    └─► books of 50 tickets, bought from the FareboxBooks contract on BSC
```

## What the node can still work out

RESULT_HERE

The whole measurement, its raw logs and its limits: [docs/ROUTING-REPORT.md](docs/ROUTING-REPORT.md). Try your own attacker on them: `npm run attack -- --attacker ./yours.mjs`.

## What works today

| Part | State |
|---|---|
| Local endpoint, lanes, own clocks, ticket book | works on live tunnels and the live gateway, with `cast`, viem and MetaMask ([evidence/apps.json](evidence/apps.json), [evidence/wallet-session.json](evidence/wallet-session.json)) |
| Gateway `farebox-bnb.vercel.app` | live: checks tickets, burns each one once ([evidence/double-spend.json](evidence/double-spend.json)), reads BSC testnet, opBNB testnet and both mainnets |
| ERC-8004 record of the gateway, agent 3332 | live on BSC testnet, gas paid by MegaFuel ([evidence/erc8004.json](evidence/erc8004.json)) |
| `FareboxBooks` contract | **not on the live testnet yet**: the deployer has no test BNB. Whole purchases run on a local fork of BSC testnet ([evidence/book.json](evidence/book.json)). It checks all 50 blind signatures of a book with the BLS12-381 precompiles before the operator is paid |
| Web page | not built yet |

## Run it

```sh
npm ci
npm test                    # TypeScript tests
npm run test:contracts      # contract tests, needs Foundry
npm run attack              # the linking scores again, from the published logs
npm run report              # docs/ROUTING-REPORT.md again, from the evidence
npm run smoke               # live: two lanes read BSC testnet through the mixnet, about half a minute
```

Using it with your own wallet or script: [DEMO.md](DEMO.md). What we learned about Nym and BSC while building: [docs/DX-REPORT.md](docs/DX-REPORT.md).

Node 22 (from 22.18), Node 24 (from 24.2) or Node 26 and later. Testnet software, not audited. Licence: MIT.
