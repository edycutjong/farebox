<picture>
  <source media="(max-width: 600px)" srcset="docs/assets/og-image.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme-hero.png">
  <img src="docs/assets/readme-hero-animated.svg" width="100%" alt="Farebox. On the left an API key ties four wallets to one customer in red pencil. In the middle a punch goes through a sealed envelope and the ticket inside; the operator cannot see which ticket it is. On the right the paid stub drops into a glass box: it has a hole and no name.">
</picture>

# Farebox

**Use a BNB node without an account that ties your wallets together.** Farebox pays for node access with one-use tickets, because hiding your IP is pointless while every request carries the same API key. The node checks the ticket, not the rider. The node you pay is our gateway; the BNB Chain nodes behind it see only the gateway.

Tickets reduced linking, they did not stop it. In our own test, while the client stayed on, our attacker found 41 of 126 pairs of wallets that belong together, against all 126 with an API key. With only 14 wallets awake it found 59 of 84. [All the numbers](#what-the-node-can-still-work-out).

You point your wallet at `http://127.0.0.1:8545` and tell Farebox which wallets are yours. It sends each of them through its own Nym tunnel. With two or more, each also gets its own random clock. Farebox pays with blind tickets: the node can check that a ticket was bought, and cannot tell which purchase it came from.

<a href="docs/architecture.png"><img src="docs/architecture.png" width="100%" alt="One request drawn as a railway line through a hill. Your machine puts a question and a ticket into a packet. The entry gateway sees your IP address and not your question. The three mix layers see a sealed packet. The exit gateway sees where it goes. The farebox gateway reads your question, the wallet, the time and the ticket, and gets the IP address of an exit instead of yours. The BNB node reads the question, asked by our gateway. Below run three more lanes: another wallet, questions that name no wallet of yours, and the purchase. Under them are the ticket contract (on a local fork of BSC testnet today), what stays outside the tunnel, and what we can still work out."></a>

The picture as tables, with its connections and the files behind each row: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Try it in the browser

**https://farebox-bnb.vercel.app** — no wallet, no funds. The front page replays a recorded run and lets you play the node: move the lever, pull, and watch the frozen attacker draw its links in your tab. **Try it in this tab** opens a real Nym tunnel in the page.

Test books are not on sale there yet, because the ticket contract is waiting for test BNB; the page says so, and shows a BSC block read through your tunnel instead. The whole flow (blind 50 tickets, buy, check on chain, ride with a new tunnel, send a transfer, read the node's own rows) runs today on a local fork: `npm run web:e2e`, with test keys in the environment. That test uses no mixnet and says so on screen.

## What the node can still work out

We gave the gateway's whole log to an attacker we wrote ourselves, frozen before the final runs, and asked which wallets belong to the same person. All customers are simulated and ours, in runs of 90 seconds; tunnels, exits and gateway are the live ones.

| How the node is paid | Wallets awake | True pairs found | Names that were right | By chance |
|---|---|---|---|---|
| API key, through the mixnet | 48 | 126 of 126 | 100% | 3.7% |
| Tickets, one tunnel for all wallets of a person | 48 | 119 of 126 | 86.2% | 3.7% |
| Tickets, a person's wallets never share a tunnel, no clock | 48 | 120 of 126 | 77.4% | 3.7% |
| **Farebox**: the same, and each wallet on its own clock | 48 | 41 of 126 | 7.9% | 3.7% |
| **Farebox**, few people awake | 14 | 59 of 84 | 29.8% | 15.4% |

Tickets reduced linking, they did not stop it.

- **A pair the attacker missed is not a hidden pair.** Two rules of our client are public: wallets of one person never share an exit, and only people with several wallets are on a clock. Someone who uses only these two names all 126 pairs, buried among 1,428 wrong ones (8.1% right). With 14 wallets awake the same trick is right 24.6% of the time.
- 16 of the 60 simulated people with several wallets had every one of their pairs named, among wrong names.
- A test rig sent the traffic, with the client's clock and wallet rules. The wallets shared 5 live tunnels, never two of one person on the same one. The client never switched off.
- **Leave the client on.** In a simulation we could not confirm (a second one, built on the same delays, missed our accuracy check), a client that runs 45 minutes a day is linked almost completely after ten days (F1 0.97).
- We run the only gateway. It decides when a book is issued, and it could buy books itself to make the crowd look larger.

The whole measurement, its raw logs and its limits: [docs/ROUTING-REPORT.md](docs/ROUTING-REPORT.md). Try your own attacker on them: `npm run attack -- --attacker ./yours.mjs`.

## What works today

| Part | State |
|---|---|
| Local endpoint, lanes, ticket book | works on live tunnels and the live gateway, one wallet each: `cast` and viem ([evidence/apps.json](evidence/apps.json)), MetaMask through a call recorder ([evidence/wallet-session.json](evidence/wallet-session.json)) |
| Own clocks | four test wallets on live tunnels, sped up to a mean of 20 s ([evidence/clock.json](evidence/clock.json)) |
| Gateway `farebox-bnb.vercel.app` | live: checks tickets, burns each one once ([evidence/double-spend.json](evidence/double-spend.json)), reads BSC testnet, opBNB testnet and both mainnets ([part 1 of the report](docs/ROUTING-REPORT.md)) |
| A real transaction through the mixnet | one, sponsored by MegaFuel, not a ticket purchase: a throwaway wallet registered in the ERC-8004 registry on BSC testnet ([evidence/live-write.json](evidence/live-write.json)) |
| ERC-8004 record of the gateway, agent 3332 | live on BSC testnet, gas paid by MegaFuel ([evidence/erc8004.json](evidence/erc8004.json)) |
| `FareboxBooks` contract | **not on the live testnet yet**: the deployer has no test BNB. So today nobody else can ride. Our own tickets were bought on a local fork; the live gateway takes them because the keys are the same, and no money changed hands. Whole purchases run on a local fork of BSC testnet ([evidence/book.json](evidence/book.json)). It checks all 50 blind signatures of a book with the BLS12-381 precompiles before the operator is paid. The precompiles themselves were asked on live BSC testnet and mainnet: 50 signatures accepted in one pairing, one forged refused ([evidence/precompiles.json](evidence/precompiles.json)) |
| Web page, [farebox-bnb.vercel.app](https://farebox-bnb.vercel.app) | live: opens a tunnel of its own, reads BSC testnet through it, plays the linking test, and [measures its own routing](https://farebox-bnb.vercel.app/report) in your tab ([evidence/browser-report.json](evidence/browser-report.json), [evidence/clean-browser.json](evidence/clean-browser.json)). Its counter sells no book until the contract is live; the whole way from the counter to a transfer passes on a local fork (`npm run web:e2e`) |

## Run it

```sh
npm ci
npm test                    # TypeScript tests
npm run test:contracts      # contract tests, needs Foundry
npm run attack              # the linking scores again, from the published logs
npm run report              # docs/ROUTING-REPORT.md again, from the evidence
npm run smoke               # live: two lanes read BSC testnet through the mixnet, about half a minute
node contracts/script/deploy-mainnet.ts --price 1   # rehearses a mainnet deploy on a local fork; sends nothing
```

Using it with your own wallet or script: [DEMO.md](DEMO.md). With BNB Chain's MCP server, for an AI agent: [docs/MCP.md](docs/MCP.md).

On the web page, **Try to cheat** on the bus makes two direct requests on purpose: the page's content policy (it allows `connect-src wss: https://validator.nymtech.net` and nothing else) refuses the `fetch`, and the leak guard in the page refuses the `WebSocket`. Both events, from clean browser profiles on the live site, are in [evidence/clean-browser.json](evidence/clean-browser.json). The report page plants the same pair against a BSC node ([evidence/browser-report.json](evidence/browser-report.json)). What we learned about Nym and BSC while building: [docs/DX-REPORT.md](docs/DX-REPORT.md).

Node 22 (from 22.18), Node 24 (from 24.2) or Node 26 and later; tested on Node 22 only. Testnet software, not audited. Licence: MIT.
