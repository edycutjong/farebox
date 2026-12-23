# Routing report
Which connections farebox opens, through the mixnet or not, and what the node still learns. It covers the local client, measured on 2026-12-23 with Node 22.22.0, and the web page, measured on 2026-12-23 in Chromium 161.0.8219.4, headless, both against live hosts: the farebox gateway, two public BSC testnet nodes and the live Nym mixnet. **Measure it yourself, without installing anything:** open [the report page](https://farebox-bnb.vercel.app/report) and press “Measure it in this tab”. The numbers of this run come from files in [`evidence/`](../evidence).

```
npm run report -- BOOKFILE   # measure again, about six minutes
npm run report               # write this file again from the evidence
npm run web:report           # let the live page measure itself again, about a minute
```

**The purchase in this run is a real one, on live BSC testnet.** A test wallet of ours bought book 18 through a mixnet tunnel of its own ([buy](https://testnet.bscscan.com/tx/0x80b5d24e58f4234183810f4f6b7e09a73d839124b3bf4101a716586af9efba6d)), and the contract checked all 50 signatures before it paid the operator ([issue](https://testnet.bscscan.com/tx/0x236019feb8f0573ddbd1f96b05814ad09dad2aed25b2e0e10ac5dcb3103c8885)): 50 good tickets after 40 s. The payment itself is public, sender included. The logs of the linking test in part 6 are older: their tickets were bought on a local fork of BSC testnet (`evidence/book.json`), and the live gateway took them.

## 1. Every connection
**Through the mixnet.** Each row was run once for this report. "Lane" is a tunnel of its own.

| Flow | Host | Lane | Exit address | Answer |
|---|---|---|---|---|
| free timetable | `farebox-bnb.vercel.app` | lane-0 | 38.7.216.180 | 200, answered |
| ERC-8004 record of the gateway | `bsc-testnet-dataseed.bnbchain.org` | purchase | 152.53.82.11 | 200, answered: farebox, chains 97, 5611, 56, 204, open: true |
| ERC-8004 record of the gateway | `bsc-testnet-rpc.publicnode.com` | purchase | 152.53.82.11 | 200, answered: farebox, chains 97, 5611, 56, 204, open: true |
| current epoch; price, key and crowd are read the same way | `bsc-testnet-dataseed.bnbchain.org` | purchase | 152.53.82.11 | 200, answered: epoch 0 |
| current epoch; price, key and crowd are read the same way | `bsc-testnet-rpc.publicnode.com` | purchase | 152.53.82.11 | 200, answered: epoch 0 |
| purchase broadcast | `bsc-testnet-dataseed.bnbchain.org` | purchase | 152.53.82.11 | 200, answered: transaction [`0x80b5d24e…`](https://testnet.bscscan.com/tx/0x80b5d24e58f4234183810f4f6b7e09a73d839124b3bf4101a716586af9efba6d) |
| signatures by receipt | `bsc-testnet-dataseed.bnbchain.org` | purchase | 152.53.82.11 | 200, answered |
| request to issue a book | `farebox-bnb.vercel.app` | purchase | 152.53.82.11 | 200, answered |
| ticketed read | `farebox-bnb.vercel.app` | test wallet | 152.53.106.179 | 200, answered |
| ticketed read, opBNB testnet | `farebox-bnb.vercel.app` | test wallet | 152.53.106.179 | 200, answered: block 236887027 |
| ticketed read, BSC mainnet, read only | `farebox-bnb.vercel.app` | test wallet | 152.53.106.179 | 200, answered: block 141029602 |
| ticketed read, opBNB mainnet, read only | `farebox-bnb.vercel.app` | test wallet | 152.53.106.179 | 200, answered: block 219656620 |
| gas drip | `farebox-bnb.vercel.app` | test wallet | 152.53.106.179 | 200, answered: transaction [`0x353bfd18…`](https://testnet.bscscan.com/tx/0x353bfd18a0d3713e5c2612123b1f098a8ca847ff756a09ebbbd4f05829aa63dc) |
| ticketed transaction broadcast | `farebox-bnb.vercel.app` | test wallet | 152.53.106.179 | 200, answered: transaction [`0x6a97336b…`](https://testnet.bscscan.com/tx/0x6a97336b1abb2413a2d3a9d8a7da4092381a1b1fe87caa25475ed7890469c1f2) |
| the node log: own row, shown for a spent ticket | `farebox-bnb.vercel.app` | test wallet | 152.53.106.179 | 200, answered: 19 fields |
| the public log | `farebox-bnb.vercel.app` | lane-0 | 38.7.216.180 | 200, answered: 500 rows |
| gateway health | `farebox-bnb.vercel.app` | lane-0 | 38.7.216.180 | 200, answered |
| echo check and health probe of a lane; it also asks `icanhazip.com`, and the first answer counts | `api.ipify.org` | test wallet | 152.53.106.179 | 200, answered with the exit address |

Name lookups for these hosts travel inside the tunnel too, as DNS over HTTPS to the resolvers farebox sets: `https://9.9.9.9/dns-query`, `https://1.1.1.1/dns-query`. Hosts the tunnels themselves report having connected to: `api.ipify.org:443`, `bsc-testnet-dataseed.bnbchain.org:443`, `bsc-testnet-rpc.publicnode.com:443`, `farebox-bnb.vercel.app:443`, `icanhazip.com:443`.

**On the clearnet, with the reason: the local client.**

| Flow | Host | Why |
|---|---|---|
| Topology and exit discovery, at start | `validator.nymtech.net:443` | Belongs to the tunnel: the client needs the list of nodes before it can send a mixnet packet |
| Mixnet packets | entry gateways, in this run `adelita.noisk8.xyz:9001`, `exits-nl-06.aurorasky.org:9001`, `node-12.privacymeow.fyi:9001`, `nym-exit-quwi.bwnym.xyz:9001` | Belongs to the tunnel. The entry gateway sees our address and not where a request goes |
| DNS lookups for the two rows above | system resolver | Names of the tunnel’s own hosts only. Listed by hand: the socket check cannot see lookups |
| Direct baseline for the comparison | `api.ipify.org:443`, `farebox-bnb.vercel.app:443`, `bsc-testnet-dataseed.bnbchain.org:443` | On purpose, to have something to compare with. Only `npm run report -- BOOKFILE` does this, last, in a process of its own; `farebox run` never does |
| Install | npm registry, GitHub | Once, before any wallet address is known |
| Links to an explorer or the repository | `testnet.bscscan.com`, `github.com` | Only if a person opens them |

The Nym package also contains names of fallback hosts (`nymvpn.com`, `nym-frontdoor.vercel.app`, `rpc.nymtech.net` and others). When we blocked the main host in four ways, version 3.1.2 tried none of them and the tunnel did not start. One run each, in Node, at start only ([`tunnel-fallback.txt`](../evidence/tunnel-fallback.txt)). If a tunnel contacts one after it is up, the check in part 3 fails. One contacted during the start would show up in the list of entry gateways above.

**On the server side**, after the mixnet. None of these calls carries the IP address of the person who asked: gateway → BSC nodes `data-seed-prebsc-1-s1.bnbchain.org:8545`, `bsc-dataseed.bnbchain.org`, `opbnb-testnet-rpc.bnbchain.org`, `opbnb-mainnet-rpc.bnbchain.org`; the issuer and the relay inside the gateway → another BSC testnet node, one that serves event logs (`BOOKS_RPC`); gateway → its Postgres database at Neon; gateway → `validator.nymtech.net` for the list of Nym exits. Listed by hand from the source.

**Not covered:** what your own wallet or script opens besides farebox. A browser wallet asks its default nodes about other networks, and a viem or ethers script follows ERC-3668 lookups on its own unless told not to.

Measured with MetaMask 13.61.1, one account and one connected page, for 10 minutes. farebox carried its BSC questions: 43 requests, 26 tickets, 0 direct connections of the farebox process. **In the same time the wallet itself contacted 12 hosts directly**, among them `stellar-mainnet.infura.io` (40 times), `bitcoin-mainnet.infura.io` (40 times), `tron-mainnet.infura.io` (40 times) and `api.segment.io`. farebox cannot hide those. A book of 50 tickets lasts about 19 minutes at this rate ([`wallet-session.json`](../evidence/wallet-session.json)).

### The web page
The live page measured itself in 3 clean browser profiles side by side, each with a tunnel of its own. **Through the mixnet:**

| Flow | Host | Exit, profile 1 | Exit, profile 2 | Exit, profile 3 | Answer |
|---|---|---|---|---|---|
| free timetable | `farebox-bnb.vercel.app` | 85.17.179.182 | 93.114.133.61 | 129.232.173.98 | answered |
| eth_blockNumber, public node | `bsc-testnet-dataseed.bnbchain.org` | 85.17.179.182 | 93.114.133.61 | 129.232.173.98 | block 150155955 |
| ERC-8004 record of the gateway | `bsc-testnet-dataseed.bnbchain.org` | 85.17.179.182 | 93.114.133.61 | 129.232.173.98 | answered |
| ticketed eth_getBalance | `farebox-bnb.vercel.app` | 85.17.179.182 | 93.114.133.61 | 129.232.173.98 | answered, one ticket each |
| echo check | `api.ipify.org` | 85.17.179.182 | 93.114.133.61 | 129.232.173.98 | answered with the exit address |

The ticketed read used tickets of ours. The page’s other questions, from the counter to the transfer, take the same tunnel: they are in the table of the local client above, the client’s code runs in the page too.

**On the clearnet, with the reason: the web page.**

| Flow | Host | Why |
|---|---|---|
| The page itself: text, code, fonts | `farebox-bnb.vercel.app` | A page has to come from somewhere. Our web host sees your address each time the browser loads a page or a file from it. After “Try it live in this tab” the counter and the ride normally come from a copy in the browser, but the check in the next row still reaches the host each time. Questions and tickets never go there directly: they go through the tunnel, and the page’s own policy blocks `fetch()` to that host |
| The page’s check for a newer version | `farebox-bnb.vercel.app/sw.js` | The browser does it by itself each time you open one of the pages, the counter and the ride too, so our host sees your address and the time of that visit. It carries no question and no wallet |
| Topology and exit discovery, at start | `validator.nymtech.net:443` | Belongs to the tunnel |
| Mixnet packets | entry gateways over WebSocket, in these runs `exit-node.finland-12.nym.cat:9001`, `exit-node.finland-19.nym.cat:9001`, `nym-exit.node3.supermeia.com:9001` | Belongs to the tunnel. The gateway is picked from the network’s list at run time, so the policy has to allow `wss:` in general |
| DNS lookups for the rows above | the browser’s resolver | Names of the page’s host and of the tunnel’s own hosts only |
| “Your address” page | `api.ipify.org` | On purpose and only on a click, on a page of its own (`/baseline`), to show what a direct call gives away |
| Links to an explorer or the repository | `testnet.bscscan.com`, `github.com` | Only if a person opens them. On the counter and the bus an explorer link says so |

**The browser’s own record.** Chromium writes a log of everything its network code does. In all 3 profiles together the whole browser sent requests to `https://farebox-bnb.vercel.app`, `https://validator.nymtech.net`, `wss://exit-node.finland-12.nym.cat:9001`, `wss://exit-node.finland-19.nym.cat:9001`, `wss://nym-exit.node3.supermeia.com:9001` and to nobody else. It looked up 5 names, all of them in that list, tried 21 TCP connections and sent 0 UDP packets ([`browser-report.json`](../evidence/browser-report.json)). The exits and the BSC nodes do not appear in it: those requests left inside the tunnel. The gateway’s API has the same host name as the page, so this log cannot tell the two apart; there the page’s content policy is the proof, because it refuses a direct call.

## 2. Source address
| Path | What api.ipify.org saw |
|---|---|
| Local client, through the mixnet | `152.53.106.179` |
| Web page, profile 1, through the mixnet | `85.17.179.182` |
| Web page, profile 2, through the mixnet | `93.114.133.61` |
| Web page, profile 3, through the mixnet | `129.232.173.98` |
| Direct | `203.0.113.7` (replaced) |

Different addresses: **yes**, in both. The direct address is ours. It is replaced with an address reserved for documentation; the comparison was made with the real one. The page cannot ask directly, its policy forbids that; its direct half was asked by a Node process on the same machine, at the same service.

The farebox gateway saw `152.53.106.179` on the same lane (NL, AS197540). On Nym's public list of exits: **yes**. It is the address the echo service saw.

## 3. The check that catches a request around the mixnet
Node publishes every new TCP socket on `net.client.socket` and every UDP socket on `udp.socket`. farebox listens to both, in the main process and in each lane worker, from before the tunnel starts. In a worker, any host that was not already contacted while the tunnel was starting fails the check; the hosts of that start are listed in part 1, Nym's API and entry gateways. The main process, the one that knows your addresses, may open nothing at all.

| Process | Direct connections | Verdict |
|---|---|---|
| Main process, whole run | 0 | PASS |
| 4 lane workers, whole run | 0 | PASS |

Seen in the workers after their tunnels were up: nothing.

**Does the check work?** Direct requests planted on purpose. FAIL is the right answer here.

| Where | Planted | Output |
|---|---|---|
| CI container, main process | `fetch() to bsc-testnet-dataseed.bnbchain.org` | FAIL, direct connections to bsc-testnet-dataseed.bnbchain.org:443. The firewall stopped (TimeoutError) |
| main process | `fetch() to bsc-testnet-rpc.publicnode.com` | FAIL, direct connections to bsc-testnet-rpc.publicnode.com:443 |
| lane worker | `fetch() to bsc-testnet-dataseed.bnbchain.org` | FAIL, direct connections to bsc-testnet-dataseed.bnbchain.org:443 |
| main process, a contract that asks for an ERC-3668 lookup, viem default | `readContract` | FAIL, direct connections to icanhazip.com:443 |
| the same, with the setting farebox uses (`ccipRead: false`) | `readContract` | PASS |

**Limits.** The check reports attempts in Node processes that load it. It does not see lookups by the system resolver, and it detects, it does not block. In a worker it also excuses a new connection to a host of the tunnel's own start, because a reconnect looks like that: a direct call to exactly those hosts would not be caught. Blocking is the job of a firewall: in CI, two lanes run in a container that can reach only a DNS resolver, Nym's API and one entry gateway. One asks for gateway health, the free timetable, a block number and the ERC-8004 record at both public nodes and the echo check, sends an empty transaction to the ticket contract’s address from a wallet without funds, which is the route of a purchase, and asks for a book. The other sends one ticketed read and one ticketed transaction. All get through; the purchase and the transaction are refused for lack of funds and the book because the contract was not on testnet yet. A planted direct call is stopped ([`firewall-ci.txt`](../evidence/firewall-ci.txt)). The tickets were bought on our local fork and are kept as a secret of the repository, six for each run. When they are used up the ticketed rows say NOT RUN, and the job still passes.

### The web page: a guard that notices and a policy that blocks
Two mechanisms. A **leak guard** replaces `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `RTCPeerConnection` and `sendBeacon` before any other code runs; a call is recorded and throws. Behind it a **Content Security Policy** lets the page connect to Nym’s API and to WebSockets, and to nothing else, not even to the host it came from.

| Planted in the page | Result | Verdict |
|---|---|---|
| `new WebSocket()`, by the page’s own code | blocked by the leak guard: WebSocket. Recorded attempts: WebSocket. | PASS |
| `fetch()` to a BSC node, past the guard | The browser refused it: its security policy (connect-src) blocked a direct request to https://bsc-testnet-dataseed.bnbchain.org/. | PASS |

The same in all 3 profiles, and in 5 of 5 further visits of the live site on 2026-12-23 ([`clean-browser.json`](../evidence/clean-browser.json)). In 5 of those 5 the visitor, with no wallet, got a book from the live contract and paid with it for a BSC testnet transfer, 128 to 149 s after opening the front page; 1 of them needed a second way into the mixnet. Counter and ride left through different exits each time: yes. With nothing planted the leak guard recorded 0 attempts. With Nym’s API and every WebSocket blocked, the page said “The mixnet did not answer” after 7.4 s and showed a dated recording; it has no other way out.

**Limits.** The guard is a check of our own code, not a wall against hostile code. The policy has to allow `wss:` in general, because gateway names are only known at run time, so a hostile script inside the page could still open a WebSocket. There is no such script: the policy also allows no code from any other host.

### When the mixnet is gone
We killed every tunnel while the client ran and let no new one start. The endpoint answered `-32050 mixnet unavailable, nothing was sent (start timed out)` after 24 s, and the main process opened 0 connections. The test cut the start of a tunnel to 6 s; the product waits up to 60 s, four times. farebox has no direct path to fall back to.

We also killed one tunnel with a request inside. farebox opened another (188.172.228.15 → 150.251.113.86) and answered after 23.6 s, with 3 tickets used: a ticket that may have been seen is never sent twice.

## 4. What it costs in time
Milliseconds, 7 runs per path, one request at a time from one machine in Asia. The first request to a host sets up the connection and is listed apart.

| Flow | Mixnet median | Mixnet slowest | Direct median | Direct slowest | Answer |
|---|---|---|---|---|---|
| `eth_blockNumber` | 1505 | 2357 | 314 | 333 | answered |
| `eth_getBalance` | 824 | 1198 | 310 | 330 | answered |
| `eth_call balanceOf` | 846 | 1109 | 302 | 320 | answered |
| `eth_sendRawTransaction` | 865 | 1701 | 308 | 321 | answered |
| `ERC-8004 record read` | 735 | 1193 | 93 | 94 | answered |

First request to a host: `farebox-bnb.vercel.app` 5830 ms through the mixnet, 407 ms direct; `bsc-testnet-dataseed.bnbchain.org` 5304 ms through the mixnet, 389 ms direct.

Starting a tunnel, until its exit has proven that it forwards: median 13.8 s, slowest 17.1 s, 4 tunnels.

**With several wallets, a read answered from the clock does not wait for this.** After a wallet's first turn, farebox refreshes each wallet on that wallet's own clock and answers your app from the last refresh. In the run below 162 questions were answered at once from there, and 78 came before the first refresh and got "no answer yet". For a new wallet that first turn can take a while: half an hour on average for the first one, up to seven days for each further one, so that they do not appear together. The price is age: with the shipped setting a balance is 30 minutes old on average, unless you ask for one wallet with `farebox live`.

**The web page**, milliseconds, all profiles together. The direct half was taken outside the page, in Node on the same machine.

| Flow | Mixnet median | Mixnet slowest | Direct median | Requests timed |
|---|---|---|---|---|
| free timetable | 1027 | 3242 | 282 | 15 |
| eth_blockNumber, public node | 827 | 2456 | 96 | 15 |
| ERC-8004 record of the gateway | 929 | 1560 | 98 | 15 |
| ticketed eth_getBalance | 975 | 1484 | 300 | 15 |

First request to a host from the page: `farebox-bnb.vercel.app` 6268 ms, `bsc-testnet-dataseed.bnbchain.org` 5926 ms (medians). Starting the page’s tunnel, until its exit had forwarded a request: 14.8, 12.9, 17.0 s.

## 5. One wallet, one exit, one clock
Four test wallets, live tunnels. Exit addresses all different: **yes** (lane-0 `128.127.180.149`, wallet 1 `188.172.228.15`, wallet 4 `46.250.242.170`, wallet 2 `38.180.185.82`).

An app opened 10 times and asked about all four wallets at once. Reads that left because the app asked: **0**. Requests about a wallet within 3 s after an opening: 1, where 3.5 are expected if the two have nothing to do with each other. This run used a mean 20 s, so that there is something to see in 100 s; the product uses 30 minutes.

## 6. What the node can still work out

We gave the node's whole log to an attacker and asked which wallets belong to the same customer. Tickets reduced linking, they did not stop it: with 48 wallets awake it named 521 pairs and was right about 41 of the 126 true ones (AUC 0.58, 95% interval 0.53 to 0.63; guessing gives 0.50); with 14 wallets awake it named 198 pairs and was right about 59 of the 84 true ones (AUC 0.63, 95% interval 0.55 to 0.67; guessing gives 0.50). 5 exits carried all the wallets, and the client never switched off. 16 of the 60 customers with several wallets had every one of their pairs named, among the wrong ones.

24 simulated customers with 48 wallets, 90 seconds, real tunnels and the live gateway; three such runs, and six more quiet runs of 90 seconds with 6 customers and 14 wallets. All traffic is ours: a test rig sent it, with the client's clock and wallet rules. **The wallets did not have tunnels of their own.** In the last modes they shared 5 live tunnels, never two of one customer on the same one, and the gateway was reached under four host names so that customers on one tunnel do not wait for each other. The attacker knows the client's rules, was trained on labelled logs of the same mode and is told which client every request without a wallet came from. A real operator has less. Its code and weights were frozen before the final runs ([`freeze.json`](../evidence/linking/freeze.json)); of two attackers the one with the higher F1 is shown.

**48 wallets awake.** Naming every pair is right 3.7% of the time and scores F1 0.07. In this test 5 exits carried all 48 wallets, and the client never switched off.

| How the node is paid | Pairs named | Right | True pairs found | F1 (95%) | AUC (95%) | Sure pairs | Whole customers |
|---|---|---|---|---|---|---|---|
| 1. API key, direct (expected) | 126 | 100.0% | 126 of 126 | 1.00 (1.00 to 1.00) | 1.00 (1.00 to 1.00) | 126 | 36 of 36 |
| 2. API key, through the mixnet (expected; 6 tunnels, 24 customers) | 126 | 100.0% | 126 of 126 | 1.00 (1.00 to 1.00) | 1.00 (1.00 to 1.00) | 126 | 36 of 36 |
| 3. Tickets, one tunnel for all wallets of a customer (6 tunnels, 24 customers) | 138 | 86.2% | 119 of 126 | 0.90 (0.81 to 0.97) | 1.00 (1.00 to 1.00) | 117 | 31 of 36 |
| Tickets, a customer's wallets never share a tunnel, no clock (further wallets wait 0 to 8 s) | 155 | 77.4% | 120 of 126 | 0.85 (0.74 to 0.95) | 1.00 (0.99 to 1.00) | 78 | 33 of 36 |
| 4. **farebox**: tickets, a customer's wallets never share a tunnel, own clock | 521 | 7.9% | 41 of 126 | 0.13 (0.10 to 0.18) | 0.58 (0.53 to 0.63) | 0 | 6 of 36 |
| As 4, ticket fields removed (what a keyless node would see; the same by construction, because neither attacker reads them) | 521 | 7.9% | 41 of 126 | 0.13 (0.10 to 0.18) | 0.58 (0.53 to 0.63) | 0 | 6 of 36 |

**Quiet runs, 14 wallets awake.** Naming every pair is right 15.4% of the time and scores F1 0.27. In this test 5 exits carried all 14 wallets, and the client never switched off.

| How the node is paid | Pairs named | Right | True pairs found | F1 (95%) | AUC (95%) | Sure pairs | Whole customers |
|---|---|---|---|---|---|---|---|
| Tickets, a customer's wallets never share a tunnel, no clock (further wallets wait 0 to 8 s) | 65 | 96.9% | 63 of 84 | 0.85 (0.71 to 0.95) | 1.00 (0.92 to 1.00) | 63 | 18 of 24 |
| 4. **farebox**: tickets, a customer's wallets never share a tunnel, own clock | 198 | 29.8% | 59 of 84 | 0.42 (0.38 to 0.56) | 0.63 (0.55 to 0.67) | 1 | 10 of 24 |

**A simpler attacker finds all pairs, at about the same precision.** Two wallets of one customer never share an exit, and only customers with several wallets are on a clock. Someone who knows these two rules and looks at nothing else, no times, no tokens, names 1554 pairs with 48 wallets awake, among them all 126 of the 126 true ones (8.1% right, F1 0.15), and names 342 pairs with 14 wallets awake, among them all 84 of the 84 true ones (24.6% right, F1 0.39). So a pair that our attackers missed is not a hidden pair: it is one among many candidates, and the share of right names is the number to look at. We added this comparison after seeing the results; it does not change the wording above.

**Added after the freeze: an attacker that has read our source.** It throws out every pair that breaks one of those two rules, then weighs times, tokens and habits of the rest. It learned from the tuning logs only and was scored on the same final logs, but we wrote it with the results above known, so it is no blind test and changes no verdict.

| How the node is paid | Pairs named | Right | True pairs found | F1 (95%) | AUC (95%) | Sure pairs | Whole customers |
|---|---|---|---|---|---|---|---|
| 48 wallets awake | 517 | 7.7% | 40 of 126 | 0.12 (0.10 to 0.17) | 0.58 (0.54 to 0.62) | 0 | 8 of 36 |
| Quiet runs, 14 wallets | 194 | 28.9% | 56 of 84 | 0.40 (0.37 to 0.53) | 0.63 (0.55 to 0.68) | 1 | 9 of 24 |

Knowing the rules did not make it stronger than the frozen attackers: F1 0.12 against 0.13 with 48 wallets awake, 0.40 against 0.42 with 14 wallets awake. The frozen ones were already given both facts as features ([`rules-attacker.json`](../evidence/linking/rules-attacker.json)).

The other of our two frozen attackers scores a lower F1 on farebox, and ranks its pairs with an AUC of 0.61 (0.58 to 0.65) with 48 wallets and 0.54 (0.47 to 0.60) with 14 wallets.

Asked for its single best guess about a wallet that has a sibling, the attacker is right for 10.2% with 48 wallets, where a blind guess is right 5.0% of the time, and 22.2% with 14 wallets, where a blind guess is right 17.9% of the time.

**What the clock costs the user.** In the three busy runs the client refused 26 questions of the apps because they would have tied two wallets together, and sent 720 requests about wallets. Another 320 requests named no wallet; they leave on the client's shared lane, so the node knows that they belong to one client. **When the tickets of a client run out, all its wallets go silent together, and that links them.** `farebox status` warns a day ahead.

*Sure pairs*: true pairs the node can name while nine of ten names are right. *Whole customers*: every pair of a person found. AUC counts only pairs of wallets whose owners have several (with farebox: those on a clock).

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

Before the quiet runs we wrote down what a second simulation expects of them. It draws the delays in the same way, but it is not the code behind the table above. Close enough meant: F1 and AUC inside the measured interval, and the median time between two wallets of one customer within 20%. **This simulation missed our own check**, and for the stronger attacker it expected less linking than we then measured, so do not read the rows above as exact: the second simulation was too kind to farebox, and these may be too. We use them for one warning only, the one above. A likely reason: it draws every delay by itself, while real requests that leave together are late together.

| Quiet runs | F1 expected | F1 measured | AUC expected | AUC measured | Median gap expected | Median gap measured |
|---|---|---|---|---|---|---|
| no clock, regression | 0.54 | 0.85 (0.71 to 0.95) | 0.99 | 0.99 (0.92 to 1.00) | 3.1 s | 3.2 s |
| no clock, ratios | 0.37 | 0.82 (0.68 to 0.93) | 0.99 | 1.00 (1.00 to 1.00) | 3.1 s | 3.2 s |
| own clock, regression | 0.34 | 0.42 (0.38 to 0.56) | 0.59 | 0.63 (0.55 to 0.67) | 6.4 s | 7.1 s |
| own clock, ratios | 0.32 | 0.29 (0.24 to 0.42) | 0.58 | 0.54 (0.47 to 0.60) | 6.4 s | 7.1 s |

### From purchase to first ride
A purchase is public on chain. **Simulated:** how often time alone matches a first ride to the purchase of its book. For the rule that counts new buyers it is the worst of three ways the issuer can play; the other two rules were only run with an issuer that issues at once. `farebox status` shows RIDE or WAIT by the first rule. It is advice, not a lock.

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
The gateway stores one row per ride, timetable or issue request, with these fields and no others. Health checks and look-ups in the log are not stored. The raw files of all runs are in [`evidence/linking/`](../evidence/linking); they hold test traffic only.

`api_key`, `as_number`, `auth`, `body_bytes`, `calls`, `chain`, `country`, `headers`, `is_exit`, `ja4`, `method`, `ref`, `src_ip`, `status`, `t_ms`, `ticket_epoch`, `ticket_serial`, `ticket_sig`, `upstream_ms`

## 8. Purchases
**On live BSC testnet:** [`FareboxBooks`](https://testnet.bscscan.com/address/0xe9f0b06d09d53cbf105f044106460cd7746a30f2) sold 23 books up to block 150161317, to 14 buyers. Every buyer up to this block was a test wallet of ours. 22 were issued: the contract checked 50 signatures each time and only then paid the operator, 2 to 17 s after the purchase. Gas: 264,584 to 331,744 to buy, 1,144,165 to 1,214,169 to issue. 12 were paid by our test relay for an order the buyer had signed, the rest by the buyer. Read back from the chain by `node report/src/live-books.ts`, without a key ([`live-books.json`](../evidence/live-books.json)).

**A refund, for real.** In book 3 we spoiled one of the 50 points on purpose. The gateway would not sign it, so nobody was paid, and after the hour the buyer took the money back: [buy](https://testnet.bscscan.com/tx/0x5b7529389df6b3f899f299c7374da65bec7a4dad05045ae5e0f8f69c85f284ed), [refund](https://testnet.bscscan.com/tx/0x04e16afa9249d003881f75b6c42be472ce5cd32ae44d0a15f1d885901151af63).

**Before that, on a local fork**: 72 books for the 24 test buyers of the linking test, and 3600 tickets that verify ([`book.json`](../evidence/book.json)). Those transactions open in no explorer.

**The chain’s own check, asked without our contract:** the BLS12-381 precompiles that check a book were called with `eth_call` on 2026-12-23. BSC testnet (97): G1ADD correct, G1MSM over 50 points correct, pairing over 50 blind signatures accepted, the same with one forged refused. BSC mainnet (56), read only: G1ADD correct, G1MSM over 50 points correct, pairing over 50 blind signatures accepted, the same with one forged refused. opBNB testnet (5611) and opBNB mainnet (204), read only: an empty answer at both addresses asked, so a book cannot be checked there. Inputs are new at every run, the answers are in [`precompiles.json`](../evidence/precompiles.json); again with `node report/src/precompiles.ts`.

**One real transaction through the mixnet**, sponsored, not a ticket purchase: a throwaway wallet registered itself in the ERC-8004 registry on live BSC testnet, block 150064898, [`0x958857ec…`](https://testnet.bscscan.com/tx/0x958857ecb839d2c2049617bdd1d44ab17d7f00a33b2da7bb4d4ec1c3beff06be). It was signed here, sent to MegaFuel, which paid the gas, and confirmed at `bsc-testnet-dataseed.bnbchain.org`, all through one tunnel with exit `185.254.197.117`; the process opened 0 direct connections. This is a script of its own (`node report/src/live-write.ts`), the client does not use MegaFuel ([`live-write.json`](../evidence/live-write.json)).

## Limits
One machine, one day, one place. The mixnet hides where a request comes from; it does not hide what is asked, and the node sees every wallet address you ask about. Transactions and purchases are public on chain, sender included. **We run the only gateway.** It decides when a book is issued, and it can buy books itself, so the number of new buyers can look larger than the crowd really is. The first-ride table above assumes that it does not. Hiding in a crowd needs a crowd: with one user, the node knows who it is.
