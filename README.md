<div align="center">
  <img src="docs/assets/icon-animated.svg" alt="Farebox icon" width="144">
  <h1>Farebox 🎟️</h1>
  <p><em>Use a BNB node without an account that ties your wallets together.</em></p>
  <picture>
    <source media="(max-width: 600px)" srcset="docs/assets/og-image.png">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme-hero.png">
    <img src="docs/assets/readme-hero-animated.svg" width="100%" alt="An API key ties four wallets to one customer; a farebox ticket is punched blind and drops into a box with no name on it.">
  </picture>

[![Live demo](https://img.shields.io/badge/🚀_Live-Demo-06b6d4?style=for-the-badge)](https://farebox.edycu.dev)
[![Pitch deck](https://img.shields.io/badge/🎫_Pitch-Deck-f49e85?style=for-the-badge)](https://farebox.edycu.dev/pitch)
[![Demo video](https://img.shields.io/badge/🎬_Demo-Video-ef4444?style=for-the-badge)](https://youtu.be/N9FCpQFe34c)
[![Routing report](https://img.shields.io/badge/🛰️_Routing-Report-f59e0b?style=for-the-badge)](docs/ROUTING-REPORT.md)
[![HackQuest project](https://img.shields.io/badge/HackQuest-BNB_Privacy_·_Nym-8b5cf6?style=for-the-badge)](https://www.hackquest.io/projects/Farebox)
[![X post](https://img.shields.io/badge/Launch-Post-000000?style=for-the-badge&logo=x&logoColor=white)](https://x.com/edycutjong/status/2136805666333642877)
[![dev.to article](https://img.shields.io/badge/dev.to-Article-0A0A0A?style=for-the-badge&logo=devdotto&logoColor=white)](https://dev.to/edycutjong/a-mixnet-hides-your-ip-your-api-key-still-gives-all-your-wallets-away-12fj)

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
![Solidity](https://img.shields.io/badge/Solidity_0.8.28-363636?style=flat&logo=solidity)
![Nym](https://img.shields.io/badge/Nym_mix--fetch-3.1.2-black?style=flat)
![BNB Chain](https://img.shields.io/badge/BNB_Chain-testnet-F0B90B?style=flat&logo=bnbchain&logoColor=black)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat)](LICENSE)
[![CI](https://github.com/edycutjong/farebox/actions/workflows/ci.yml/badge.svg)](https://github.com/edycutjong/farebox/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/edycutjong/farebox?sort=semver)](https://github.com/edycutjong/farebox/releases/latest)

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/edycutjong/farebox)

**Jump to:** [What it hides, and what it does not](#-honest-limits-10) · [The four judging criteria](#-nym-track-integration) · [Run it](#-getting-started)

</div>

Nym hides your IP address. But if your wallet uses an API key for its BNB node, every address it checks still lands under one customer. Farebox replaces the key with **one-use tickets**: our gateway signs them without seeing them, a BSC contract checks all 50 signatures before we are paid, and each of your wallets goes through its own Nym tunnel on its own random timer. This protects network metadata: who asks a node what, and from where. What is on the chain stays public.

It is live on BSC testnet, no wallet needed: [your browser tab](https://farebox.edycu.dev) gets 50 free tickets, pays for a real transfer with them and shows you what our gateway logged, all through Nym, in a few minutes (five visits on 23 December took 88 to 150 seconds). Every flow, what stays outside the mixnet and why, and how we tried to catch a leak: [the routing report](docs/ROUTING-REPORT.md).

**Tickets reduced linking, they did not stop it.** We played a nosy node and guessed which wallets belong to one person. With an API key we found all 126 pairs. With farebox's rules we found **41 of 126** with 48 wallets awake, and **59 of 84** with only 14. It was a short, sped-up test with simulated people: runs of 90 seconds, timers of 18 seconds instead of 30 minutes, 5 shared exits, the client always on, tickets from a local fork. With 48 wallets, most of the drop comes from the timers, not from the tickets alone. [The table and its limits](#-2--routing-report-25).

---

## 📸 See it in Action

![Split screen of the live farebox page. Left, an API key through the Nym mixnet: one card, one customer, four wallets, tied by a red pencil. Our attacker found 6 of their 6 pairs, without a wrong guess. Right, farebox: a ticket is dropped four times, and each one takes a wallet off the same card, until it says no customer, 20 tickets, no key. Our attacker still found 2 of the 6 pairs, among 42 wrong guesses. Then the lever, with all 48 wallets of that run. With the key the node names 42 pairs and all 42 are right. With farebox it names 201 and 19 are right; the wrong lines turn grey. Last sign: Tickets reduced linking. They did not stop it. All runs with 48 wallets active: 126 of 126 pairs with the key, 41 of 126 with farebox, 7.9% of its lines right (chance 3.7%). With 14 wallets active: 59 of 84, 29.8% right (chance 15.4%).](docs/broll.gif)

The live page in two tabs, at real speed, cut between shots. We added the signs, the result panels, the pointer and the two lines under the left card; those cover the page’s ticket button, which nobody presses in that tab. The traffic is a recorded run over the real mixnet with our own 48 test wallets and our gateway, the only one. Out of three runs, it shows the one that was best for the node ([every run](evidence/linking/per-trace.json), [the card](evidence/linking/front-card.json)). The attacker runs in the tab. Most of the drop comes from random timing: with tickets, and no two wallets of one person on the same tunnel, 77.4% of the pairs the node named were right; adding a random timer per wallet brought that to 7.9%. The client stayed on throughout. The pairs our attacker missed are still not safe: two public rules of our client list all 126 true pairs, mixed with 1,428 false ones.

**The whole project in three minutes:** [the demo video](https://youtu.be/N9FCpQFe34c). Where every picture in it comes from: [evidence/demo-video.json](evidence/demo-video.json).

**Try it yourself, no wallet and no funds:** [farebox.edycu.dev](https://farebox.edycu.dev). Drop four tickets and see what is left on the node's card, then pull the lever and watch the attacker draw its links in your tab. **Try it live in this tab** opens a real Nym tunnel in the page, gets you a book of 50 tickets from the contract on BSC testnet, sends a real transfer paid with them, and shows you the rows our gateway wrote about you. Our own test visits took 88 to 150 seconds. On [the ride page](https://farebox.edycu.dev/ride), **Try to go around the mixnet** makes two direct requests on purpose, and both are stopped.

## 💡 The Problem & Solution

### The Problem

Your wallet asks a node about your addresses all day. Hiding your IP address does not help if every request carries the same API key: the node provider sees one customer and every wallet that customer owns.

### The Solution

Farebox pays for node access with **one-use blind tickets** instead of an account. You point your wallet at `http://127.0.0.1:8545` and tell Farebox which wallets are yours.

- **Tickets.** You buy a *book* of 50 at once. The operator signs them without seeing them (blind BLS signatures), so at the gate the node can check that a ticket was bought, and the ticket itself does not say which purchase it came from. [Timing still can](#-honest-limits-10).
- **A tunnel per wallet.** Each of your wallets goes through its own Nym mixnet tunnel, five wallets at most unless you raise the limit. While the client runs, a tunnel that lands on an exit another of your wallets has used is dropped, and farebox tries again ([client/src/lanes.ts](client/src/lanes.ts#L80)). After a restart it does not remember.
- **A clock per wallet.** With two or more wallets, each is refreshed on its own random timer, so they do not move together.
- **A BSC contract guards the money**, live on BSC testnet. `FareboxBooks` pays the operator only after it has checked all 50 signatures on chain, and lets the buyer claim the money back if the operator never issues them.

The node you pay is our gateway. The BNB Chain nodes behind it see only the gateway.

**Why not a free node without a key?** If one is enough for you, ask it through Nym directly: that is simpler, and with the same tunnels and timers it learns no more than our gateway does ([the study has that row](docs/LINKING-STUDY.md)). But a free node has little except your IP address to limit callers by, and behind Nym you share yours with strangers: from Nym exits, dRPC's free nodes refused our 1st call on mainnet and our 17th on testnet, while BNB Chain's and PublicNode's answered all 200 ([evidence/public-nodes.json](evidence/public-nodes.json)). Tickets are for a node that wants to be paid, or to limit use, and would otherwise hand out API keys. They take away the account; the tunnel and the timer per wallet do the rest.

### Prior work

None of the cryptography is new. We use blind BLS signatures. We do not implement Privacy Pass or use zk-nyms; they are the closest prior work.

- **Blind signatures:** [Chaum, *Blind signatures for untraceable payments* (1983)](https://chaum.com/wp-content/uploads/2022/01/Chaum-blind-signatures.pdf).
- **Blind BLS signatures:** [Boldyreva, 2003](https://eprint.iacr.org/2002/118).
- **Anonymous tokens as a standard:** Privacy Pass ([RFC 9576](https://www.rfc-editor.org/rfc/rfc9576.html), [RFC 9578](https://www.rfc-editor.org/rfc/rfc9578.html)).
- **Nym's own credentials:** [zk-nyms](https://nym.com/docs/network/cryptography/zk-nym) already let a user pay for mixnet access without linking it to the payment account. They pay for Nym's network; farebox pays for BNB Chain node requests.

What farebox adds: issuance checked by a BSC contract before the operator is paid, one tunnel and one clock per wallet, and a published attack on its own logs.

## 🏗️ Architecture & Tech Stack

<a href="https://farebox.edycu.dev/architecture"><img src="docs/architecture.png" width="100%" alt="One request drawn as a railway line through a hill. Your machine puts a question and a ticket into a packet. The entry gateway sees your IP address and not your question. The three mix layers see a sealed packet. The exit gateway sees where it goes. The farebox gateway reads your question, the wallet, the time and the ticket, and gets the IP address of an exit instead of yours. The BNB node reads the question, asked by our gateway. Below run three more lanes: another wallet, questions that name no wallet of yours, and the purchase. Under them are the ticket contract on BSC testnet, what stays outside the tunnel, and what we can still work out."></a>

The same picture as tables, with the files behind each row: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

| Layer | Built with | Code |
|---|---|---|
| Local client (`farebox run`) | TypeScript on Node, `@nymproject/mix-fetch` 3.1.2, viem, one worker per tunnel | [client/src](client/src) |
| Web page | the client's ticket and chain code in the browser, with a leak guard and a strict content policy | [web/src](web/src) |
| Gateway | checks a ticket, burns it once, asks a BNB node (Vercel, Postgres) | [gateway/src](gateway/src) |
| Contract | Solidity 0.8.28, Foundry, BSC's BLS12-381 precompiles | [contracts/src](contracts/src) |
| Report and linking test | one command writes the report; a frozen attacker and its raw logs | [report/src](report/src), [raw logs](evidence/linking) |

## 🏆 Nym Track Integration

The track's four criteria, in order, each with where to check it.

### 🌐 1 · Network-flow coverage (30%)

**Through the mixnet:** wallet reads, transaction broadcast, the ticket purchase and the request to issue it (a real one: [book 64](https://testnet.bscscan.com/tx/0xcb71e326517c1c66357a4e4cf57d830d38de17fd39c7499042634a88f19fc532) was bought during the report run), contract and ERC-8004 reads, the free timetable, the public log and the health check. farebox gives the tunnel its own DNS-over-HTTPS resolvers for these. Every row, with host, lane, exit address and answer, is in [part 1 of the report](docs/ROUTING-REPORT.md#1-every-connection).

**On the clearnet, and why:**

| What | Why |
|---|---|
| Nym's API and the entry gateway | they are the tunnel; the entry gateway sees your address and not where a request goes |
| The system's DNS lookup for those two | names of the tunnel's own hosts only |
| The web page's files, its `sw.js` update check (at most once an hour), and the browser's DNS lookup of the page's and the tunnel's hosts | a page has to come from somewhere: our web host sees your address and the time of the visit, no question and no wallet. That host is us, so we could match a visit by time to a purchase or a request |
| `api.ipify.org` on the `/baseline` page | on click only, to show what a direct call gives away |
| Explorer and repository links, `npm install` (npm registry, GitHub) | only when you open or run them |
| The `cast send … mint` line of DEMO.md | only if you pay for your own book; it goes to a public node directly and names only the payer |
| The direct baseline | only the two report scripts (`npm run report -- BOOKFILE` and `npm run web:report`), to have something to compare with |
| Our gateway to BNB nodes, its database and Nym's exit list | these hops come after the mixnet, so none carries your IP address |

A browser wallet also contacts its own default nodes, which farebox cannot hide: in ten minutes MetaMask contacted 12 hosts directly. None of them is a BNB Chain node: they serve other networks, MetaMask's own services and an analytics service. All its BSC questions, 43 requests, went through farebox ([evidence/wallet-session.json](evidence/wallet-session.json)).

**See it for your own visit:** [the ride page](https://farebox.edycu.dev/ride) lists every request your visit sent through Nym, with the address the other end saw, and what stays outside the tunnel and why.

### 📈 2 · Routing report (25%)

[docs/ROUTING-REPORT.md](docs/ROUTING-REPORT.md) is generated from [evidence/](evidence) by one command. The live page can [measure itself in your tab](https://farebox.edycu.dev/report).

| Asked for | What we found |
|---|---|
| **Source IP** | direct: our real address (shown as the placeholder `203.0.113.7`). Through the mixnet: `157.254.54.45`, a public Nym exit, seen by both the echo service and our gateway |
| **Bypass detection** | all 7 leaks we planted were caught or blocked. In Node a check reports direct connections, UDP sockets and name lookups; it does not block, and it excuses reconnects to the tunnel's own start hosts. In CI a firewall lets out only DNS, Nym's API and one entry gateway. In the page the browser's content policy blocks `fetch()`, and our own guard stops a WebSocket |
| **Fail closed** | with no mixnet the endpoint answers `-32050` and the main process opens no connection |
| **Latency** (median, local client) | 970 to 1,161 ms through the mixnet against 99 to 310 ms direct, over five flows; the first request to a new host takes 5.4 to 6.2 s through the mixnet; a tunnel takes 14.9 s to start |

**What the node can still work out.** We gave the gateway's whole log to an attacker we wrote ourselves, frozen before the final runs, and asked which wallets belong to the same person. Customers are simulated and ours, in runs of 90 seconds; tunnels, exits and gateway are the live ones. The first two rows used 6 live tunnels. The others used 5, and there two wallets of one person were never on the same one. To fit 90 seconds, each wallet's clock averaged **18 seconds**; the shipped setting is 30 minutes and was not measured on the live network.

| How the node is paid | Wallets awake | True pairs found | Guesses that were right | By chance |
|---|---|---|---|---|
| API key, through the mixnet | 48 | 126 of 126 | 100% | 3.7% |
| Tickets, one tunnel for all wallets of a person | 48 | 119 of 126 | 86.2% | 3.7% |
| Tickets, a person's wallets never share a tunnel, no clock | 48 | 120 of 126 | 77.4% | 3.7% |
| **Farebox's rules** in this test: the same, and each wallet on its own clock | 48 | 41 of 126 | 7.9% | 3.7% |
| **Farebox's rules**, few people awake | 14 | 59 of 84 | 29.8% | 15.4% |

**Where it holds:** suppose the attacker names only pairs it can get right 9 times in 10. While the client stays on, it then finds none with 48 wallets active and 1 (of 84) with 14. With an API key it finds all 126.

**What did the work:** Nym's own delays did not stop linking here. Without a clock 77.4% of the guesses were right, although every request went through the mixnet and no two wallets of a person shared a tunnel. The clock brought that to 7.9%.

**What does not hold:** over all nine runs, 16 of 60 people with several wallets had every one of their pairs named, mixed with wrong ones. Every table, the simulations and a second attacker are in [docs/LINKING-STUDY.md](docs/LINKING-STUDY.md). Try your own on the same logs: `npm run attack -- --attacker ./yours.mjs`.

**To our gateway, our programs look alike.** All 10,744 requests from a Nym exit in its log, from headless Chromium and from Node 22, had one TLS fingerprint (JA4), one user-agent and the same header names (plus the two that only a request with a body has), because the Nym package makes the TLS connection itself ([evidence/fingerprint.json](evidence/fingerprint.json)).

### ⚡ 3 · End-to-end on BNB Chain (25%)

| Part | State |
|---|---|
| **The local client, from nothing to a mined transfer** | **live:** `farebox buy --test`, `farebox run`, test gas, then a plain `cast send` pointed at `127.0.0.1`: [mined](https://testnet.bscscan.com/tx/0xef53d5c7b220162f597198f8524a22e6ef43699b8c79f4b05103fb91cd85bb42) 236 s after the first command, with a new wallet of ours ([evidence/journey.json](evidence/journey.json)) |
| Your usual tools on the local endpoint | `cast` and viem on live tunnels ([evidence/apps.json](evidence/apps.json)); MetaMask through a call recorder ([evidence/wallet-session.json](evidence/wallet-session.json)) |
| Reads on BSC and opBNB | live through the gateway, testnets and mainnets ([part 1](docs/ROUTING-REPORT.md#1-every-connection)) |
| **The same in the browser, no install** | **live on BSC testnet over the mixnet.** In five clean browser profiles, with no wallet, each visit got a book of 50 tickets from the contract and paid with them for a real transfer, in 88 to 150 s; two of the five needed another way into the mixnet ([evidence/clean-browser.json](evidence/clean-browser.json)). All 68 books up to block 150725429 went to test wallets of ours: 67 issued, 1 refunded ([evidence/live-books.json](evidence/live-books.json)) |
| The same flow, tested on a local fork | `npm run web:e2e`, **without** the mixnet, for the states a live run cannot force: a crash after paying, a lost answer, a used-up hour. It needs our test keys, so it does not run from a fresh clone |

### 🧱 4 · Use of the BNB stack (20%)

| Piece | What it does here | Evidence |
|---|---|---|
| **BSC BLS12-381 precompiles** ([EIP-2537](https://eips.ethereum.org/EIPS/eip-2537)) | the contract checks a book of 50 blind signatures in one pairing; asked on live testnet and mainnet: 50 accepted, one forged refused | [evidence/precompiles.json](evidence/precompiles.json) |
| **`FareboxBooks`, live on BSC testnet** | escrow, issue-then-pay, refund: [book 1 bought](https://testnet.bscscan.com/tx/0xe5a8ae1ba7c7bb0f3315b362b805f356d5453a54f64b347f3c8f5555c3754da1), [issued after the contract checked all 50 signatures](https://testnet.bscscan.com/tx/0x9df0fc503a557d80ae314134ba026b3f7a22dce6fc3dd1bbdc8175da18ea2fca) for 1,214,169 gas. A book we spoiled on purpose was never signed, and its buyer [took the money back](https://testnet.bscscan.com/tx/0x04e16afa9249d003881f75b6c42be472ce5cd32ae44d0a15f1d885901151af63) after the hour | [evidence/live-books.json](evidence/live-books.json) |
| **opBNB** | reads for agents: one book, bought through the BSC contract, paid for a request on BSC testnet and for one on opBNB testnet | [evidence/routing-report.json](evidence/routing-report.json) |
| **[`@bnb-chain/mcp`](https://github.com/bnb-chain/bnbchain-mcp)** | BNB Chain's MCP server with a one-line patch: farebox answered five tool calls from our test script with data fetched over the mixnet (some from its short cache), no API key | [docs/MCP.md](docs/MCP.md) |
| **ERC-8004** ([spec](https://eips.ethereum.org/EIPS/eip-8004)) | the gateway's public record. The local client checks it before it sends or buys, the web page before it orders a book: it must name this gateway and this contract | [evidence/erc8004.json](evidence/erc8004.json) |
| **MegaFuel** | sponsored the three ERC-8004 transactions of the gateway, and [one transaction that a test script of ours sent through the mixnet](https://testnet.bscscan.com/tx/0x958857ecb839d2c2049617bdd1d44ab17d7f00a33b2da7bb4d4ec1c3beff06be), a new wallet registering there. `farebox run` itself does not use it | [evidence/live-write.json](evidence/live-write.json) |

**The recorded MCP run** (live gateway and mixnet, reads only): `get_latest_block`, `get_chain_info` and `get_erc20_token_info` on opBNB testnet, then `get_latest_block` and `get_erc20_token_info` on BSC testnet. All five answered ([evidence/mcp-session.json](evidence/mcp-session.json)).

## ⛓️ Live Deployment

**No wallet and no funds are needed to try it in the browser.**

| What | Where |
|---|---|
| Web page | [farebox.edycu.dev](https://farebox.edycu.dev). In the measurements of 23 December it was opened at [farebox-bnb.vercel.app](https://farebox-bnb.vercel.app), which still works. One more visit, on 26 December at the new address, reached a transfer in 129 s ([evidence](evidence/new-address-visit.json)) |
| Gateway (API) | `farebox-bnb.vercel.app`, the host that the client pins and the ERC-8004 record names |
| Pitch deck, ten slides, one of them live | [farebox.edycu.dev/pitch](https://farebox.edycu.dev/pitch) |
| ERC-8004 record, agent 3332 (registry `0x8004A818BFB912233c491871b3d84c89A494BD9e`, BSC testnet) | [register](https://testnet.bscscan.com/tx/0xf3987fd006d8d8812ccd5d19f6a87ed821ae8f661d76df206d87a659a13c69ef) · [update](https://testnet.bscscan.com/tx/0x197235706e3f2e5265952abdff359952b8dc2ab81e12002dc6ddcfa2e3029c1b) · [opened for sales](https://testnet.bscscan.com/tx/0x1508b4faf5d816829550efcd55a6cf3cb42b56612f64b8386886c5c06c5cb430) |
| Sponsored write through the mixnet | [transaction](https://testnet.bscscan.com/tx/0x958857ecb839d2c2049617bdd1d44ab17d7f00a33b2da7bb4d4ec1c3beff06be) |
| `FareboxBooks` | [0xe9F0…30f2](https://testnet.bscscan.com/address/0xe9f0b06d09d53cbf105f044106460cd7746a30f2) on BSC testnet, since 23 Dec 2026. Source verified on Sourcify, exact match: [FareboxBooks](https://repo.sourcify.dev/97/0xe9F0b06D09D53CBF105F044106460cd7746a30f2), [TestDollar](https://repo.sourcify.dev/97/0xFa408Ab62A3C21dD5C95c67f000c978b8d5C18bD). Mainnet deploy is rehearsed on a local fork only |

The counter gives 20 test books an hour, and a few more are held back for the judges, opened by a link in our submission. Test gas is limited too, to 120 drops an hour. None of it is reserved for the judges, because reserving it would mean marking their requests. If the books of an hour are used up, the page shows a BSC block read through your tunnel instead.

## 📊 Engineering Rigor

| Metric | Value |
|---|---|
| TypeScript tests | 196, in 22 files |
| Contract tests (Foundry, with fuzz and invariants) | 36 |
| CI | lint, types, tests, a web build, `npm audit`, a gitleaks scan of the whole history, slither ([no medium or high finding](docs/SECURITY-REVIEW.md)), a firewall container and a byte-for-byte reproduction of the linking scores. CodeQL runs beside it, and a green run on `main` makes the next [release](https://github.com/edycutjong/farebox/releases) from the commit messages |

### 🛡️ Safety checks, each with a test

| What is tested | Why it matters | Test |
|---|---|---|
| One ticket, 20 requests at once: one answer | a ticket cannot be spent twice | [gateway/test/app.test.ts:55](gateway/test/app.test.ts#L55) |
| Tickets for another contract, chain, epoch or key are refused | a ticket is good in one place only | [gateway/test/app.test.ts:63](gateway/test/app.test.ts#L63) |
| Signature errors that cancel each other are rejected | the operator cannot be paid for bad tickets | [contracts/test/FareboxBooks.t.sol:123](contracts/test/FareboxBooks.t.sol#L123) |
| Signatures outside the subgroup are refused | a known trick against pairing curves | [contracts/test/FareboxBooks.t.sol:169](contracts/test/FareboxBooks.t.sol#L169) |
| A direct `fetch` is caught, with its host name | a direct connection outside the tunnel's own start hosts is reported; this detects, it does not block | [client/test/bypass.test.ts:18](client/test/bypass.test.ts#L18) |
| A dead tunnel fails; no socket is opened | there is no fallback to the clearnet | [client/test/lane.test.ts:46](client/test/lane.test.ts#L46) (stand-in tunnel); live: [fail-closed.json](evidence/fail-closed.json) |
| A batch with a balance of yours and of a pool is refused while wallets are undeclared | farebox does not guess when one batch could tie two addresses | [client/test/rules.test.ts:68](client/test/rules.test.ts#L68) |
| Two copies of one signed book order arriving together: paid for once | the test relay's money and the hourly count are not spent twice | [gateway/test/relay.test.ts](gateway/test/relay.test.ts) |
| The local endpoint refuses web pages and other hosts | a site you visit cannot spend your tickets | [client/test/farebox.test.ts:301](client/test/farebox.test.ts#L301) |

### 🔎 Honest limits (10)

1. **Tickets reduced linking, they did not stop it.** The table above is the measurement, not a promise.
2. **Requests about the same address still look related.** The mixnet hides where a request comes from, not what it asks.
3. **The purchase is public**, and timing can point to the buyer. Pay from a separate wallet, and wait. Simulated: time alone matches a first ride to its purchase 6 to 10% of the time if you wait for enough new buyers, and up to 100% if you only wait 10 to 60 minutes. The advice in `farebox status` is not a lock.
4. **We run the only gateway**, and the web host. We sign the tickets ourselves and decide when a book is issued (and can refuse service after being paid), could buy books ourselves to make the crowd look larger, and could match a page visit by time to what follows.
5. **The demo buyers are our own wallets**, and the test traffic came from our own rig with simulated people.
6. **Leave the client on.** Our simulation says a client that runs 45 minutes a day is linked almost completely after ten days. A second simulation missed our accuracy check, so read this as a warning, not a measurement.
7. **A missed pair is not a hidden pair.** Two rules of our client are public: wallets of one person do not share an exit while the client runs, and only people with several wallets are on a clock. Using only these, someone names all 126 pairs among 1,554 guesses (8.1% right); with 14 wallets awake, 24.6% are right.
8. **A wallet you did not declare is not protected**, and when your tickets run out all your wallets go silent together, which links them.
9. **Privacy costs time and tickets:** about a second a request (median), six for the first one to a new host, and up to 36 in our browser visits, where a tab opens several at once; about 15 s to start a tunnel (median), longer when a try fails (each is dropped after 60 s, up to four tries). With two or more wallets, balances are 30 minutes old on average and sometimes much older. On a first start, the first new wallet waits about half an hour on average for its first answer; every other new wallet, including one you add later (run `farebox start`), waits a random time of up to 7 days (`farebox live` skips the wait). With MetaMask and one wallet we measured 26 tickets in 10 minutes; at that rate a book of 50 lasts about 19 minutes.
10. **Testnet software, not audited.** One machine, one day, one place for the measurements.

## 🚀 Getting Started

### Prerequisites

Node 22 (from 22.18), Node 24 (from 24.2) or Node 26 and later; tested on Node 22 only. [Foundry](https://getfoundry.sh) for the contract tests. A Codespaces setup with both is in the repository (badge above).

### Installation

```sh
npm ci
npm run farebox -- buy --test                   # 50 free test tickets, no wallet needed; about a minute and a half
npm run farebox -- run --address 0xYourWallet   # a node address on http://127.0.0.1:8545
npm run smoke                                   # live: two tunnels read BSC testnet through the mixnet
```

The endpoint answers questions about a wallet only with tickets; `buy --test` gets you 50 for nothing: a throwaway wallet signs the order and our test relay pays. Using it with your own wallet or script: [DEMO.md](DEMO.md). With an AI agent: [docs/MCP.md](docs/MCP.md). What we learned about Nym and BSC: [docs/DX-REPORT.md](docs/DX-REPORT.md).

## 🧪 Testing & CI

```sh
npm test                    # TypeScript tests
npm run test:contracts      # contract tests, needs Foundry
npm run attack              # the linking scores again, from the published logs
npm run report              # docs/ROUTING-REPORT.md again, from the evidence
node contracts/script/deploy-mainnet.ts --price 1   # rehearses a mainnet deploy on a local fork; sends nothing
```

## 📁 Project Structure

```
client/     the farebox program: tickets, lanes, clocks, rules
gateway/    ticket check, issuer, relay, public log
contracts/  FareboxBooks, BLS library, tests
web/        the live page: front, counter, ride, report
report/     routing report, linking test, attacker
evidence/   raw results behind the measurements above
docs/       routing report, architecture, MCP, developer notes
```

## 📄 License

[MIT](LICENSE).
