# Farebox

Pay for BNB node access with one-use tickets, because hiding your IP is pointless while every request carries the same API key.

**Under construction.** What exists today: the ticket crypto, the `FareboxBooks` contract with its tests, and mixnet lanes (one process, one Nym tunnel each). The gateway, the local endpoint and the page are not built yet. Nothing is deployed on chain.

```sh
npm ci
npm test                 # TypeScript tests
npm run test:contracts   # contract tests, needs Foundry
npm run smoke            # live: two lanes over the Nym mixnet read BSC testnet, about half a minute
```

Node 22.18 or later in the 22 line, or 24.2 and later. Licence: MIT.
