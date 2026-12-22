# Routing report
Which connections farebox opens, through the mixnet or not, and what the node still learns. Measured on 2026-12-22 with Node 22.22.0 against live hosts: the farebox gateway, two public BSC testnet nodes and the live Nym mixnet. Every number comes from a file in [`evidence/`](../evidence).

```
npm run report -- BOOKFILE   # measure again, about six minutes
npm run report               # write this file again from the evidence
```

**What was not live.** The FareboxBooks contract is not on BSC testnet yet, because the deployer holds no test BNB. The purchase below is broadcast to the live node by a wallet without funds, and the node refuses it: that shows the route, not a sale. Whole purchases ran on a local fork of BSC testnet (`evidence/book.json`). The web page does not exist in this version, so the browser half of parts 1 and 3 is missing.

## 1. Every connection
**Through the mixnet.** Each row was run once for this report. "Lane" is a tunnel of its own.

| Flow | Host | Lane | Exit address | Answer |
|---|---|---|---|---|
| free timetable | `farebox-bnb.vercel.app` | lane-0 | 185.55.241.210 | 200, answered |
| ERC-8004 record of the gateway | `bsc-testnet-dataseed.bnbchain.org` | purchase | 45.14.224.87 | 200, answered: farebox, chains 97, 5611, 56, 204, open: false |
| ERC-8004 record of the gateway | `bsc-testnet-rpc.publicnode.com` | purchase | 45.14.224.87 | 200, answered: farebox, chains 97, 5611, 56, 204, open: false |
| price, epoch, key, crowd | `bsc-testnet-dataseed.bnbchain.org` | purchase | 45.14.224.87 | 200, refused: nothing answers at 0xe9f0b06d09d53cbf105f044106460cd7746a30f2: the contract is not on this chain |
| price, epoch, key, crowd | `bsc-testnet-rpc.publicnode.com` | purchase | 45.14.224.87 | 200, refused: nothing answers at 0xe9f0b06d09d53cbf105f044106460cd7746a30f2: the contract is not on this chain |
| purchase broadcast | `bsc-testnet-dataseed.bnbchain.org` | purchase | 45.14.224.87 | 200, refused: insufficient funds for gas * price + value: balance 0, tx cost 8000000000000, overshot 8000000000000 |
| request to issue a book, then the signatures by receipt | `farebox-bnb.vercel.app` | purchase | 45.14.224.87 | 503, refused: the contract is not on this chain yet |
| request to issue a book, then the signatures by receipt | `bsc-testnet-dataseed.bnbchain.org` | purchase | 45.14.224.87 | 200, answered |
| ticketed read | `farebox-bnb.vercel.app` | test wallet | 185.254.197.113 | 200, answered |
| ticketed transaction broadcast | `farebox-bnb.vercel.app` | test wallet | 185.254.197.113 | 200, refused: insufficient funds for gas * price + value: balance 0, tx cost 2100000000000, overshot 2100000000000 |
| gas drip | `farebox-bnb.vercel.app` | test wallet | 185.254.197.113 | 503, refused: this gateway gives no gas at the moment |
| the node log: own row, shown for a spent ticket | `farebox-bnb.vercel.app` | test wallet | 185.254.197.113 | 200, answered: 19 fields |
| the public log | `farebox-bnb.vercel.app` | lane-0 | 185.55.241.210 | 200, answered: 500 rows |
| gateway health | `farebox-bnb.vercel.app` | lane-0 | 185.55.241.210 | 200, answered |
| echo check and health probe of a lane | `api.ipify.org` | test wallet | 185.254.197.113 | 200, answered with the exit address |

Name lookups for these hosts travel inside the tunnel too, as DNS over HTTPS to the resolvers farebox sets: `https://9.9.9.9/dns-query`, `https://1.1.1.1/dns-query`. Hosts the tunnels themselves report having connected to: `api.ipify.org:443`, `bsc-testnet-dataseed.bnbchain.org:443`, `bsc-testnet-rpc.publicnode.com:443`, `farebox-bnb.vercel.app:443`, `icanhazip.com:443`.

**On the clearnet, with the reason.**

| Flow | Host | Why |
|---|---|---|
| Topology and exit discovery, at start and again while the tunnel runs | `validator.nymtech.net:443` | Belongs to the tunnel: the client needs the list of nodes before it can send a mixnet packet |
| Mixnet packets | entry gateways, in this run `node-03.privacymeow.fyi:9001`, `nym-exit-pl01.hermes-stakepool.de:9001`, `nym-exit.ro-17.lunardao.net:9001`, `silentrelay17.testnet25.capetown:9001` | Belongs to the tunnel. The entry gateway sees our address and not where a request goes |
| DNS lookups for the two rows above | system resolver | Names of the tunnel's own hosts only. Listed by hand: the socket check cannot see lookups |
| Direct baseline for parts 2 and 4 | `api.ipify.org:443`, `farebox-bnb.vercel.app:443`, `bsc-testnet-dataseed.bnbchain.org:443` | On purpose, to have something to compare with. Only `npm run report -- BOOKFILE` does this, last, in a process of its own; `farebox run` never does |
| Install | npm registry, GitHub | Once, before any wallet address is known |
| Links to an explorer or the repository | `testnet.bscscan.com`, `github.com` | Only if a person opens them |

The Nym package also contains names of fallback hosts (`nymvpn.com`, `nym-frontdoor.vercel.app`, `rpc.nymtech.net` and others). When we blocked the main host in four ways, version 3.1.2 tried none of them and the tunnel did not start. One run each, in Node, at start only. If one ever appears in part 3, the check fails.

**On the server side**, after the mixnet. These calls carry the question, never the address of the person who asked: gateway → BSC nodes `data-seed-prebsc-1-s1.bnbchain.org:8545`, `bsc-dataseed.bnbchain.org`, `opbnb-testnet-rpc.bnbchain.org`, `opbnb-mainnet-rpc.bnbchain.org`; gateway → its Postgres database at Neon; gateway → `validator.nymtech.net` for the list of Nym exits. Listed by hand from the source.

**Not covered:** what your own wallet or script opens besides farebox. A browser wallet asks its default nodes about other networks, and a viem or ethers script follows ERC-3668 lookups on its own unless told not to.

Measured with MetaMask 13.61.1, one account and one connected page, for 10 minutes. farebox carried its BSC questions: 43 requests, 26 tickets, 0 direct connections of the farebox process. **In the same time the wallet itself contacted 12 hosts directly**, among them `stellar-mainnet.infura.io` (40 times), `bitcoin-mainnet.infura.io` (40 times), `tron-mainnet.infura.io` (40 times) and `api.segment.io`. farebox cannot hide those. A book of 50 tickets lasts about 19 minutes at this rate ([`wallet-session.json`](../evidence/wallet-session.json)).

## 2. Source address
| Path | What api.ipify.org saw |
|---|---|
| Through the mixnet | `185.254.197.113` |
| Direct | `203.0.113.7` (replaced) |

Different addresses: **yes**. The direct address is ours. It is replaced with an address reserved for documentation; the comparison was made with the real one.

The farebox gateway saw `185.254.197.113` on the same lane (UA, AS30860). On Nym's public node list: **no**. It is the address the echo service saw.

## 3. The check that catches a request around the mixnet
Node publishes every new TCP socket on `net.client.socket` and every UDP socket on `udp.socket`. farebox listens to both, in the main process and in each lane worker, from before the tunnel starts. In a worker, any host that was not already contacted while the tunnel was starting fails the check; the hosts of that start are listed in part 1, Nym's API and entry gateways. The main process, the one that knows your addresses, may open nothing at all.

| Process | Direct connections | Verdict |
|---|---|---|
| Main process, whole run | 0 | PASS |
| 4 lane workers, whole run | 0 | PASS |

Seen in the workers after their tunnels were up: nothing. That is the tunnel looking after itself.

**Does the check work?** Direct requests planted on purpose. FAIL is the right answer here.

| Where | Planted | Output |
|---|---|---|
| main process | `fetch() to bsc-testnet-rpc.publicnode.com` | FAIL, direct connections to bsc-testnet-rpc.publicnode.com:443 |
| lane worker | `fetch() to bsc-testnet-dataseed.bnbchain.org` | FAIL, direct connections to bsc-testnet-dataseed.bnbchain.org:443 |
| main process, a contract that asks for an ERC-3668 lookup, viem default | `readContract` | FAIL, direct connections to icanhazip.com:443 |
| the same, with the setting farebox uses (`ccipRead: false`) | `readContract` | PASS |

**Limits.** The check reports attempts in Node processes that load it. It does not see lookups by the system resolver, and it detects, it does not block. Blocking is the job of a firewall: in CI the same flows run in a container that can reach only a DNS resolver, Nym's API and one entry gateway ([`firewall-ci.txt`](../evidence/firewall-ci.txt)).

### When the mixnet is gone
We killed every tunnel while the client ran and let no new one start. The endpoint answered `-32050 mixnet unavailable, nothing was sent (start timed out)` after 24 s, and the main process opened 0 connections. farebox has no direct path to fall back to.

We also killed one tunnel with a request inside. farebox opened another (103.75.117.191 → 185.100.86.118) and answered after 33.4 s, with 2 tickets used: a ticket that may have been seen is never sent twice.

## 4. What it costs in time
Milliseconds, 7 runs per path, one request at a time from one machine in Asia. The first request to a host sets up the connection and is listed apart.

| Flow | Mixnet median | Mixnet slowest | Direct median | Direct slowest | Answer |
|---|---|---|---|---|---|
| `eth_blockNumber` | 1157 | 2761 | 544 | 965 | answered |
| `eth_getBalance` | 1283 | 2732 | 294 | 350 | answered |
| `eth_call balanceOf` | 969 | 1033 | 291 | 312 | answered |
| `eth_sendRawTransaction` | 947 | 2683 | 292 | 307 | refused by the node: insufficient funds for gas * price + value: balance 0, tx cost 2100000000000, ov |
| `ERC-8004 record read` | 829 | 1295 | 92 | 94 | answered |

First request to a host: `farebox-bnb.vercel.app` 6283 ms through the mixnet, 666 ms direct; `bsc-testnet-dataseed.bnbchain.org` 5846 ms through the mixnet, 368 ms direct.

Starting a tunnel, until its exit has proven that it forwards: median 13.0 s, slowest 14.1 s, 4 tunnels.

**With several wallets you do not wait for this.** farebox refreshes each wallet on that wallet's own clock and answers your app from the last refresh. In the run below 204 questions were answered at once from there, and 36 came before the first refresh and got "no answer yet". The price is age: with the shipped setting a balance is 30 minutes old on average, unless you ask for one wallet with `farebox live`.

## 5. One wallet, one exit, one clock
Four test wallets, live tunnels. Exit addresses all different: **yes** (lane-0 `213.183.63.103`, wallet 4 `143.246.194.86`, wallet 3 `13.140.146.242`, wallet 1 `103.75.117.191`, wallet 2 `141.227.142.124`).

An app opened 10 times and asked about all four wallets at once. Reads that left because the app asked: **0**. Requests about a wallet within 3 s after an opening: 4, where 3.6 are expected if the two have nothing to do with each other. This run used a mean 20 s, so that there is something to see in 100 s; the product uses 30 minutes.

## 6. What the node can still work out

We gave the node's whole log to an attacker and asked which wallets belong to the same customer. Tickets reduced linking, they did not stop it: with 48 wallets awake it named 521 pairs and was right about 41 of the 126 true ones (AUC 0.58, 95% interval 0.53 to 0.63; guessing gives 0.50); with 14 wallets awake it named 198 pairs and was right about 59 of the 84 true ones (AUC 0.63, 95% interval 0.55 to 0.67; guessing gives 0.50). 5 exits carried all the wallets, and the client never switched off. 16 of 60 customers had every one of their pairs named, among the wrong ones.

24 simulated customers with 48 wallets, 90 seconds, real tunnels and the live gateway; three such runs, and six more in a quiet hour with 6 customers and 14 wallets. All traffic is ours. The attacker knows the client's rules, was trained on labelled logs of the same mode and is told which client every request without a wallet came from. A real operator has less. Its code and weights were frozen before the final runs ([`freeze.json`](../evidence/linking/freeze.json)); of two attackers the stronger one is shown.

**48 wallets awake.** Naming every pair is right 3.7% of the time and scores F1 0.07. In this test 5 exits carried all 48 wallets, and the client never switched off.

| How the node is paid | Pairs named | Right | True pairs found | F1 (95%) | AUC (95%) | Sure pairs | Whole customers |
|---|---|---|---|---|---|---|---|
| 1. API key, direct (expected) | 126 | 100.0% | 126 of 126 | 1.00 (1.00 to 1.00) | 1.00 (1.00 to 1.00) | 126 | 36 of 36 |
| 2. API key, through the mixnet (expected; 6 tunnels, 24 customers) | 126 | 100.0% | 126 of 126 | 1.00 (1.00 to 1.00) | 1.00 (1.00 to 1.00) | 126 | 36 of 36 |
| 3. Tickets, one tunnel for all wallets of a customer (6 tunnels, 24 customers) | 138 | 86.2% | 119 of 126 | 0.90 (0.81 to 0.97) | 1.00 (1.00 to 1.00) | 117 | 31 of 36 |
| Tickets, one tunnel per wallet, no clock | 155 | 77.4% | 120 of 126 | 0.85 (0.74 to 0.95) | 1.00 (0.99 to 1.00) | 78 | 33 of 36 |
| 4. **farebox**: tickets, one tunnel per wallet, own clock | 521 | 7.9% | 41 of 126 | 0.13 (0.10 to 0.18) | 0.58 (0.53 to 0.63) | 0 | 6 of 36 |
| As 4, ticket fields removed (what a keyless node would see) | 521 | 7.9% | 41 of 126 | 0.13 (0.10 to 0.18) | 0.58 (0.53 to 0.63) | 0 | 6 of 36 |

**Quiet hour, 14 wallets awake.** Naming every pair is right 15.4% of the time and scores F1 0.27. In this test 5 exits carried all 14 wallets, and the client never switched off.

| How the node is paid | Pairs named | Right | True pairs found | F1 (95%) | AUC (95%) | Sure pairs | Whole customers |
|---|---|---|---|---|---|---|---|
| Tickets, one tunnel per wallet, no clock | 65 | 96.9% | 63 of 84 | 0.85 (0.71 to 0.95) | 1.00 (0.92 to 1.00) | 63 | 18 of 24 |
| 4. **farebox**: tickets, one tunnel per wallet, own clock | 198 | 29.8% | 59 of 84 | 0.42 (0.38 to 0.56) | 0.63 (0.55 to 0.67) | 1 | 10 of 24 |

**How much of that is the test itself?** Two wallets of one customer never share an exit, and only customers with several wallets are on a clock. Someone who knows these two rules and looks at nothing else, no times, no tokens, scores F1 0.15 with 48 wallets and 0.39 in the quiet hour. We added this line after seeing the results; it does not change the wording above.

*Sure pairs*: true pairs the node can name while nine of ten names are right. *Whole customers*: every pair of a person found. AUC counts only wallets that are on a clock.

How late requests reached the gateway, median and 95th percentile: key-direct 0.2 s and 0.4 s; key-mixnet 3.4 s and 12.3 s; tickets-one-tunnel 4.5 s and 14.1 s; tickets-own-lanes 1.4 s and 4.4 s; tickets-own-clock 1.6 s and 5.8 s; tickets-own-lanes (quiet) 1.2 s and 4.1 s; tickets-own-clock (quiet) 1.3 s and 3.8 s. A run with a 95th percentile over 30 s does not count.

No final run had to be repeated.

**What this test leaves out:** wallets the node has never seen, `farebox live`, estimates and sends (a transaction is public on chain anyway), and lanes that retire. The clock ran at a mean of 18 seconds to fit the window; the product uses 30 minutes.

Try your own attacker on the same logs: `npm run attack -- --attacker ./yours.mjs`.

### Over days
**Simulated from recorded delays**, no network: the client's timing functions (clock, wait, life of a lane) on a simulated time line, with its lane and token rules modelled again, 20 populations per row, the attacker trained again for each.

| Days of log | Client | Rule | F1 (95%) | AUC (95%) | Whole customers |
|---|---|---|---|---|---|
| 1 | always on | own clock | 0.13 (0.12 to 0.15) | 0.51 (0.49 to 0.53) | 106 of 240 |
| 1 | 45 minutes a day | own clock | 0.66 (0.60 to 0.74) | 0.95 (0.93 to 0.96) | 148 of 193 |
| 1 | always on | no clock | 1.00 (1.00 to 1.00) | 1.00 (1.00 to 1.00) | 240 of 240 |
| 10 | always on | own clock | 0.12 (0.11 to 0.14) | 0.51 (0.49 to 0.53) | 56 of 240 |
| 10 | 45 minutes a day | own clock | 0.97 (0.96 to 0.98) | 1.00 (1.00 to 1.00) | 214 of 240 |
| 10 | always on | no clock | 1.00 (1.00 to 1.00) | 1.00 (1.00 to 1.00) | 240 of 240 |
| 30 | always on | own clock | 0.12 (0.11 to 0.14) | 0.51 (0.49 to 0.54) | 62 of 240 |
| 30 | 45 minutes a day | own clock | 1.00 (1.00 to 1.00) | 1.00 (1.00 to 1.00) | 240 of 240 |
| 30 | always on | no clock | 1.00 (1.00 to 1.00) | 1.00 (1.00 to 1.00) | 240 of 240 |

**The clocks only help while the client stays on.** After 10 days the attacker scores F1 0.12 against a client that never stops, 0.97 against one that runs 45 minutes a day, and 1.00 when there is no clock at all. Hours in which all your wallets are awake together, day after day, give them away. Only wallets the node saw are counted; in one day of 45 minutes it never saw 221 of 960.

Before the quiet runs we wrote down what this simulation expects of them. Close enough meant: F1 and AUC inside the measured interval, and the median time between two wallets of one customer within 20%. **This simulation missed our own check**, and it expected less linking than we then measured, so do not read these rows as exact: they are too kind to farebox. We use them for one warning only, the one above. A likely reason: it draws every delay by itself, while real requests that leave together are late together.

| Quiet runs | F1 expected | F1 measured | AUC expected | AUC measured | Median gap expected | Median gap measured |
|---|---|---|---|---|---|---|
| no clock, regression | 0.54 | 0.85 (0.71 to 0.95) | 0.99 | 0.99 (0.92 to 1.00) | 3.1 s | 3.2 s |
| no clock, ratios | 0.37 | 0.82 (0.68 to 0.93) | 0.99 | 1.00 (1.00 to 1.00) | 3.1 s | 3.2 s |
| own clock, regression | 0.34 | 0.42 (0.38 to 0.56) | 0.59 | 0.63 (0.55 to 0.67) | 6.4 s | 7.1 s |
| own clock, ratios | 0.32 | 0.29 (0.24 to 0.42) | 0.58 | 0.54 (0.47 to 0.60) | 6.4 s | 7.1 s |

### From purchase to first ride
A purchase is public on chain. **Simulated:** how often time alone matches a first ride to the purchase of its book, worst case over the ways the issuer can play. farebox ships the rule that counts new buyers.

| Waiting rule | 0.2 purchases an hour | 1 purchases an hour | 5 purchases an hour | 20 purchases an hour |
|---|---|---|---|---|
| new buyers | 0.10 | 0.07 | 0.06 | 0.07 |
| books | 0.74 | 0.80 | 0.65 | 0.41 |
| 10 to 60 minutes | 1.00 | 0.95 | 0.75 | 0.41 |

| New customers a day | New wallets matched to each other, F1, farebox rule | The same if all start at once |
|---|---|---|
| 1 | 0.11 | 0.93 |
| 5 | 0.03 | 0.69 |
| 24 | 0.01 | 0.46 |

## 7. The node's whole log
The gateway stores one row per request with these fields and no others. The raw files of all runs are in [`evidence/linking/`](../evidence/linking); they hold test traffic only.

`api_key`, `as_number`, `auth`, `body_bytes`, `calls`, `chain`, `country`, `headers`, `is_exit`, `ja4`, `method`, `ref`, `src_ip`, `status`, `t_ms`, `ticket_epoch`, `ticket_serial`, `ticket_sig`, `upstream_ms`

## 8. Purchases
On a **local fork of BSC testnet (anvil, hardfork prague), not the live testnet**: 72 books bought blind, checked by the contract and issued, for 24 test buyers of ours, and 3600 tickets that verify. These transactions open in no explorer.

## Limits
One machine, one day, one place. The mixnet hides where a request comes from; it does not hide what is asked, and the node sees every wallet address you ask about. Transactions and purchases are public on chain, sender included. Hiding in a crowd needs a crowd: with one user, the node knows who it is.
