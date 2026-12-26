# Routing report
Which connections farebox opens, through the mixnet or not, and what the node still learns. It covers the local client, measured on 2026-12-23 with Node 22.22.0, and the web page, measured on 2026-12-23 in Chromium 161.0.8219.4, headless, both against live hosts: the farebox gateway, two public BSC testnet nodes and the live Nym mixnet. **Measure it yourself, without installing anything:** open [the report page](https://farebox-bnb.vercel.app/report) and press “Measure it in this tab”. The numbers of this run come from files in [`evidence/`](../evidence).

```
npm run report -- BOOKFILE   # measure again, about six minutes
npm run report               # write this file again from the evidence
npm run web:report           # let the live page measure itself again, about a minute
```

**What the track asks for, and where it is:**

| Required | Part | Measured in |
|---|---|---|
| Each outbound flow: through the mixnet or on the clearnet, and why | [1](#1-every-connection) | [`routing-report.json`](../evidence/routing-report.json), [`browser-report.json`](../evidence/browser-report.json), [`clean-browser.json`](../evidence/clean-browser.json) |
| The source address with and without the mixnet | [2](#2-source-address) | the same three files |
| A check that catches or prevents a request around the mixnet | [3](#3-the-check-that-catches-a-request-around-the-mixnet) | [`planted.json`](../evidence/planted.json), [`firewall-ci.txt`](../evidence/firewall-ci.txt), [`fail-closed.json`](../evidence/fail-closed.json) |
| Latency of at least three real flows: 5 here, and every request of a visit | [4](#4-what-it-costs-in-time) | the first three files |

Parts 5 to 8 go beyond that: what the node still learns behind the mixnet, and what is on chain. Two words of ours: the **free timetable** is `GET /api/head/97`, the latest block and gas price, without a ticket; the **gas drip** is a call that sends a new wallet a little test BNB, for one ticket.

**The purchase in this run is a real one, on live BSC testnet.** A test wallet of ours bought book 64 through a mixnet tunnel of its own ([buy](https://testnet.bscscan.com/tx/0xcb71e326517c1c66357a4e4cf57d830d38de17fd39c7499042634a88f19fc532)), and the contract checked all 50 signatures before it paid the operator ([issue](https://testnet.bscscan.com/tx/0x5459c9905b872ae6a5bc98f4df101ad3018c1d59313a4e84619dc30a8308f3c8)): 50 good tickets after 39 s. The payment itself is public, sender included. The logs of the linking test in part 6 are older: their tickets were bought on a local fork of BSC testnet (`evidence/book.json`), and the live gateway took them.

## 1. Every connection
**Through the mixnet.** Each row was run once for this report. "Lane" is a tunnel of its own.

| Flow | Host | Lane | Exit address | Answer |
|---|---|---|---|---|
| free timetable | `farebox-bnb.vercel.app` | lane-0 | 38.247.64.27 | 200, answered |
| ERC-8004 record of the gateway | `bsc-testnet-dataseed.bnbchain.org` | purchase | 217.28.130.22 | 200, answered: farebox, chains 97, 5611, 56, 204, open: true |
| ERC-8004 record of the gateway | `bsc-testnet-rpc.publicnode.com` | purchase | 217.28.130.22 | 200, answered: farebox, chains 97, 5611, 56, 204, open: true |
| current epoch; price, key and crowd are read the same way | `bsc-testnet-dataseed.bnbchain.org` | purchase | 217.28.130.22 | 200, answered: epoch 0 |
| current epoch; price, key and crowd are read the same way | `bsc-testnet-rpc.publicnode.com` | purchase | 217.28.130.22 | 200, answered: epoch 0 |
| purchase broadcast | `bsc-testnet-dataseed.bnbchain.org` | purchase | 217.28.130.22 | 200, answered: transaction [`0xcb71e326…`](https://testnet.bscscan.com/tx/0xcb71e326517c1c66357a4e4cf57d830d38de17fd39c7499042634a88f19fc532) |
| signatures by receipt | `bsc-testnet-dataseed.bnbchain.org` | purchase | 217.28.130.22 | 200, answered |
| request to issue a book | `farebox-bnb.vercel.app` | purchase | 217.28.130.22 | 200, answered |
| ticketed read | `farebox-bnb.vercel.app` | test wallet | 157.254.54.45 | 200, answered |
| ticketed read, opBNB testnet | `farebox-bnb.vercel.app` | test wallet | 157.254.54.45 | 200, answered: block 237023878 |
| ticketed read, BSC mainnet, read only | `farebox-bnb.vercel.app` | test wallet | 157.254.54.45 | 200, answered: block 141105576 |
| ticketed read, opBNB mainnet, read only | `farebox-bnb.vercel.app` | test wallet | 157.254.54.45 | 200, answered: block 219793471 |
| gas drip | `farebox-bnb.vercel.app` | test wallet | 157.254.54.45 | 200, answered: transaction [`0xc539e24c…`](https://testnet.bscscan.com/tx/0xc539e24ccda6f9fc9c4e868896de2bb67038461d0fa47c0054dc2e58c5efc068) |
| ticketed transaction broadcast | `farebox-bnb.vercel.app` | test wallet | 157.254.54.45 | 200, answered: transaction [`0xe026296e…`](https://testnet.bscscan.com/tx/0xe026296e19029fcc766c9e70dbc228c4955fd4f30c5ab240882ddd5aa104a1b7) |
| the node log: own row, shown for a spent ticket | `farebox-bnb.vercel.app` | test wallet | 157.254.54.45 | 200, answered: 19 fields |
| the public log | `farebox-bnb.vercel.app` | lane-0 | 38.247.64.27 | 200, answered: 500 rows |
| gateway health | `farebox-bnb.vercel.app` | lane-0 | 38.247.64.27 | 200, answered |
| echo check and health probe of a lane; it also asks `icanhazip.com`, and the first answer counts | `api.ipify.org` | test wallet | 157.254.54.45 | 200, answered with the exit address |

Name lookups for these hosts travel inside the tunnel too, as DNS over HTTPS to the resolvers farebox sets: `https://9.9.9.9/dns-query`, `https://1.1.1.1/dns-query`. The Nym package’s own trace names the hosts of the requests, not of the lookups. In this run: `api.ipify.org:443`, `bsc-testnet-dataseed.bnbchain.org:443`, `bsc-testnet-rpc.publicnode.com:443`, `farebox-bnb.vercel.app:443`, `icanhazip.com:443`. Not run here: `farebox refund`, which uses the same purchase tunnel and the same two public nodes.

**On the clearnet, with the reason: the local client.**

| Flow | Host | Why |
|---|---|---|
| Topology and exit discovery, at start | `validator.nymtech.net:443` | Belongs to the tunnel: the client needs the list of nodes before it can send a mixnet packet |
| Mixnet packets | entry gateways, in this run `es1.oceanus-nym-vpn-exit.ch:9001`, `exits-nl-09.aurorasky.org:9001`, `exits-nl-14.aurorasky.org:9001`, `nym-exit.ro-1.silentriver.foo:9001` | Belongs to the tunnel. The entry gateway sees our address and not where a request goes |
| DNS lookups for the two rows above | system resolver, for `es1.oceanus-nym-vpn-exit.ch`, `exits-nl-09.aurorasky.org`, `exits-nl-14.aurorasky.org`, `nym-exit.ro-1.silentriver.foo`, `validator.nymtech.net` | Names of the tunnel’s own hosts only, as the check in part 3 recorded them |
| Direct baseline for the comparison | `api.ipify.org:443`, `farebox-bnb.vercel.app:443`, `bsc-testnet-dataseed.bnbchain.org:443` | On purpose, to have something to compare with. Only `npm run report -- BOOKFILE` does this, last, in a process of its own; `farebox run` never does |
| Test dollars for a wallet that pays for its own books | `bsc-testnet-rpc.publicnode.com:443` | Only if you type the `cast send … mint` line of DEMO.md, which goes to a public node directly. It names only the payer, and the payer is public on the chain anyway |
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
| free timetable | `farebox-bnb.vercel.app` | 37.114.32.122 | 185.254.197.117 | 216.230.233.126 | answered |
| eth_blockNumber, public node | `bsc-testnet-dataseed.bnbchain.org` | 37.114.32.122 | 185.254.197.117 | 216.230.233.126 | block 150234053 |
| ERC-8004 record of the gateway | `bsc-testnet-dataseed.bnbchain.org` | 37.114.32.122 | 185.254.197.117 | 216.230.233.126 | answered |
| ticketed eth_getBalance | `farebox-bnb.vercel.app` | 37.114.32.122 | 185.254.197.117 | 216.230.233.126 | answered, one ticket each |
| echo check | `api.ipify.org` | 37.114.32.122 | 185.254.197.117 | 216.230.233.126 | answered with the exit address |

The ticketed read used tickets of ours.

**A whole visit, from the counter to a transfer on the chain.** The page keeps a list of every request that goes into its tunnel, and shows it to the visitor on [the ride page](https://farebox.edycu.dev/ride). These are the lists of 5 visits in fresh profiles on 2026-12-23, 157 requests together. 3 got no answer.

| Visit | Address our gateway saw at the counter | Address it saw on the ride | Requests | Transfer |
|---|---|---|---|---|
| 1 | `91.226.227.215` | `185.246.188.201` | 36 | [`0x0031a36f…`](https://testnet.bscscan.com/tx/0x0031a36fe666513690595cd798174d935681ca54a02962c0aa5b3095a1536e53) |
| 2 | `152.53.135.191` | `80.190.86.162` | 33 | [`0x77b75f44…`](https://testnet.bscscan.com/tx/0x77b75f446ba69f580f8e5c4631ba2427e3b2d6c56691cec2b91cc655b0f79a1e) |
| 3 | `85.120.229.173` | `46.16.131.203` | 27 | [`0x4cd4572c…`](https://testnet.bscscan.com/tx/0x4cd4572c87eb9d1b883417b19ad70596ed63716f42f294abc6a288a70fa7bc22) |
| 4 | `82.221.101.117` | `23.95.73.83` | 28 | [`0x5d392a82…`](https://testnet.bscscan.com/tx/0x5d392a82af3eb71b552ff0429b071e47eaa7c6dd4285805f22fe2278b3741b29) |
| 5 | `185.254.197.125` | `223.165.4.38` | 33 | [`0xdc6ecad2…`](https://testnet.bscscan.com/tx/0xdc6ecad2072cae65ef649a0ac7ddb2efbb704c1d16e8262257325b27d01da866) |

| Page | Request | Host | Visits | Requests | Median ms | Slowest ms |
|---|---|---|---|---|---|---|
| counter | which address do you see? | `api.ipify.org` | 5 | 7 | 7625 | 12107 |
| counter | which address do you see? | `icanhazip.com` | 2 | 2 | 12964 | 12964 |
| counter | are books on sale? | `farebox-bnb.vercel.app` | 5 | 6 | 7476 | 28843 |
| counter | latest block, free | `farebox-bnb.vercel.app` | 5 | 6 | 1288 | 2269 |
| counter | eth_getBlockByNumber | `bsc-testnet-dataseed.bnbchain.org` | 5 | 11 | 8854 | 29214 |
| counter | eth_getBlockByNumber | `bsc-testnet-rpc.publicnode.com` | 5 | 5 | 20155 | 36199 |
| counter | eth_call of the ERC-8004 record of the gateway and the ticket contract | `bsc-testnet-rpc.publicnode.com` | 5 | 5 | 1030 | 1841 |
| counter | eth_call of the ERC-8004 record of the gateway and the ticket contract | `bsc-testnet-dataseed.bnbchain.org` | 5 | 5 | 1253 | 1387 |
| counter | order for a book, signed by a throwaway wallet | `farebox-bnb.vercel.app` | 5 | 5 | 7477 | 16781 |
| counter | request to punch the book | `farebox-bnb.vercel.app` | 5 | 5 | 1650 | 1705 |
| counter | eth_getTransactionReceipt | `bsc-testnet-dataseed.bnbchain.org` | 5 | 7 | 1037 | 3267 |
| ride | which address do you see? | `api.ipify.org` | 5 | 5 | 6897 | 7959 |
| ride | test gas for the new wallet, one ticket | `farebox-bnb.vercel.app` | 5 | 5 | 6561 | 6930 |
| ride | the row our gateway wrote about you | `farebox-bnb.vercel.app` | 5 | 30 | 1025 | 1627 |
| ride | eth_getBalance, one ticket | `farebox-bnb.vercel.app` | 5 | 10 | 1984 | 4198 |
| ride | the public log | `farebox-bnb.vercel.app` | 5 | 8 | 6530 | 9125 |
| ride | eth_getTransactionCount, one ticket | `farebox-bnb.vercel.app` | 5 | 5 | 3364 | 4101 |
| ride | latest block, free | `farebox-bnb.vercel.app` | 5 | 5 | 3463 | 4820 |
| ride | eth_sendRawTransaction, one ticket | `farebox-bnb.vercel.app` | 5 | 5 | 1200 | 1622 |
| ride | eth_getTransactionReceipt, one ticket | `farebox-bnb.vercel.app` | 5 | 5 | 3986 | 4367 |
| ride | eth_getBlockByNumber | `bsc-testnet-dataseed.bnbchain.org` | 5 | 5 | 7214 | 7765 |
| ride | eth_call of the ticket contract | `bsc-testnet-dataseed.bnbchain.org` | 5 | 10 | 917 | 1304 |

The gateway agrees: in 30 of the 30 rows it wrote about these rides and showed to the visitor, the address is the exit of that visit's tunnel. The 16,781 ms of the slowest order include the purchase on the chain, which the gateway waits for.

**Does our own web host hear from the visitor directly?** In these visits the pages and the gateway's API shared the name `farebox-bnb.vercel.app`, and our web host is us. Since 26 December 2026 the pages open at `farebox.edycu.dev`; the API stayed where it was, on the same host account, and these visits were not measured again. So we let Chromium write its own network log during these visits. After the counter had opened, the whole browser sent **no request** to that host, up to the end of the visit, while the page got 95 answers from it: every one of them came through the tunnel. The pages open from a copy the browser takes at the click on “Try it live in this tab”.

**On the clearnet, with the reason: the web page.**

| Flow | Host | Why |
|---|---|---|
| The page itself: text, code, fonts | `farebox.edycu.dev` (in these runs `farebox-bnb.vercel.app`) | A page has to come from somewhere. Our web host sees your address each time the browser loads a page or a file from it. “Try it live in this tab” takes a copy of the front page, the counter, the ride and the report into the browser, and the counter and the ride open from that copy. Questions and tickets never go there directly: they go through the tunnel, and the page’s own policy blocks `fetch()` to that host |
| The page’s check for a newer version | `farebox.edycu.dev/sw.js` (in these runs `farebox-bnb.vercel.app/sw.js`) | The browser does it by itself when a page opens. The copy it already has is good for an hour, so within an hour of the first click it asks nobody. Later than that, our host sees your address and the time. It carries no question and no wallet |
| Topology and exit discovery, at start | `validator.nymtech.net:443` | Belongs to the tunnel |
| Mixnet packets | entry gateways over WebSocket, in these runs `gateway5.lunardao.net:9001`, `nym-exit.ch-14.spectredao.net:9001`, `nym-exit.node14.supermeia.com:9001`, `stake-16.turquoiselab.io:9001` | Belongs to the tunnel. The gateway is picked from the network’s list at run time, so the policy has to allow `wss:` in general |
| DNS lookups for the rows above | the browser’s resolver | Names of the page’s host and of the tunnel’s own hosts only |
| “Your address” page | `api.ipify.org` | On purpose and only on a click, on a page of its own (`/baseline`), to show what a direct call gives away |
| Links to an explorer or the repository | `testnet.bscscan.com`, `github.com` | Only if a person opens them. On the counter and the bus an explorer link says so |

**The browser’s own record.** Chromium writes a log of everything its network code does. In all 3 profiles together the whole browser sent requests to `https://farebox-bnb.vercel.app`, `https://validator.nymtech.net`, `wss://gateway5.lunardao.net:9001`, `wss://nym-exit.ch-14.spectredao.net:9001`, `wss://nym-exit.node14.supermeia.com:9001`, `wss://stake-16.turquoiselab.io:9001` and to nobody else. It looked up 6 names, all of them in that list, tried 27 TCP connections and sent 0 UDP packets ([`browser-report.json`](../evidence/browser-report.json)). The exits and the BSC nodes do not appear in it: those requests left inside the tunnel. The gateway’s API had the same host name as the page then, so this log of the report page cannot tell the two apart. The visits above can, and the page’s content policy refuses a direct call.

## 2. Source address
| Path | What api.ipify.org saw |
|---|---|
| Local client, through the mixnet | `157.254.54.45` |
| Web page, profile 1, through the mixnet | `37.114.32.122` |
| Web page, profile 2, through the mixnet | `185.254.197.117` |
| Web page, profile 3, through the mixnet | `216.230.233.126` |
| Direct | `203.0.113.7` (replaced) |

Different addresses: **yes**, in both. The direct address is ours. It is replaced with an address reserved for documentation; the comparison was made with the real one. The page cannot ask directly, its policy forbids that; its direct half was asked by a Node process on the same machine, at the same service.

The farebox gateway saw `157.254.54.45` on the same lane (BR, AS268581). On Nym's public list of exits: **yes**. It is the address the echo service saw.

## 3. The check that catches a request around the mixnet
Node publishes every new TCP socket on `net.client.socket` and every UDP socket on `udp.socket`; a name lookup opens its socket below them, but `async_hooks` announces it. farebox listens to all three, in the main process and in each lane worker, from before the tunnel starts. In a worker, any host that was not already contacted or looked up while the tunnel was starting fails the check, and so does any question to a name server of its own; the hosts of that start are listed in part 1, Nym's API and entry gateways. The main process, the one that knows your addresses, may open nothing and look up nothing at all.

| Process | Connections and lookups around the tunnel | Verdict |
|---|---|---|
| Main process, whole run | 0 | PASS |
| 4 lane workers, whole run | 0 | PASS |

Seen in the workers after their tunnels were up: nothing.

**Does the check work?** Direct requests planted on purpose. FAIL is the right answer here.

| Where | Planted | Output |
|---|---|---|
| CI container, main process | `fetch() to bsc-testnet-dataseed.bnbchain.org` | FAIL, direct connections to bsc-testnet-dataseed.bnbchain.org:443. The firewall stopped (TimeoutError) |
| main process | `fetch() to bsc-testnet-rpc.publicnode.com` | FAIL, direct connections to bsc-testnet-rpc.publicnode.com:443 |
| main process | `dns.resolve4('bsc-testnet-dataseed.bnbchain.org')` | FAIL, name lookup of bsc-testnet-dataseed.bnbchain.org |
| lane worker | `fetch() to bsc-testnet-dataseed.bnbchain.org` | FAIL, direct connections to bsc-testnet-dataseed.bnbchain.org:443 |
| main process, a contract that asks for an ERC-3668 lookup, viem default | `readContract` | FAIL, direct connections to icanhazip.com:443 |
| the same, with the setting farebox uses (`ccipRead: false`) | `readContract` | PASS |

**7 leaks planted, 7 caught or blocked:** every row above that says FAIL, and two in the page, further down. The last row above is no leak: it shows that farebox's setting stops the lookup.

**Limits.** The check reports attempts in Node processes that load it. It detects, it does not block. In a worker it also excuses a new connection to a host of the tunnel's own start, because a reconnect looks like that: a direct call to exactly those hosts would not be caught. Blocking is the job of a firewall: in CI, two lanes run in a container that can reach only a DNS resolver, Nym's API and one entry gateway. One asks for gateway health, the free timetable, a block number and the ERC-8004 record at both public nodes and the echo check, sends an empty transaction to the ticket contract’s address from a wallet without funds, which is the route of a purchase, and asks for a book. The other sends one ticketed read and one ticketed transaction. All get through; the purchase and the transaction are refused for lack of funds, and the request for a book answers with the transaction that issued book 1. A planted direct call is stopped ([`firewall-ci.txt`](../evidence/firewall-ci.txt)). The tickets are test tickets of our own, kept as a secret of the repository, six for each run. When they are used up the ticketed rows say NOT RUN, and the job still passes.

### The web page: a guard that notices and a policy that blocks
Two mechanisms. A **leak guard** replaces `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `RTCPeerConnection` and `sendBeacon` before any other code runs; a call is recorded and throws. Behind it a **Content Security Policy** lets the page connect to Nym’s API and to WebSockets, and to nothing else, not even to the host it came from.

| Planted in the page | Result | Verdict |
|---|---|---|
| `new WebSocket()`, by the page’s own code | blocked by the leak guard: WebSocket. Recorded attempts: WebSocket. | PASS |
| `fetch()` to a BSC node, past the guard | The browser refused it: its security policy (connect-src) blocked a direct request to https://bsc-testnet-dataseed.bnbchain.org/. | PASS |

The same in all 3 profiles, and in 5 of 5 further visits of the live site on 2026-12-23 ([`clean-browser.json`](../evidence/clean-browser.json)). In 5 of those 5 the visitor, with no wallet, got a book from the live contract and paid with it for a BSC testnet transfer, 88 to 150 s after opening the front page; 2 of them needed another way into the mixnet. Counter and ride left through different exits each time: yes. With nothing planted the leak guard recorded 0 attempts. With Nym’s API and every WebSocket blocked, the page said “The mixnet did not answer” after 7.5 s and showed a dated recording; it has no other way out.

**Limits.** The guard is a check of our own code, not a wall against hostile code. The policy has to allow `wss:` in general, because gateway names are only known at run time, so a hostile script inside the page could still open a WebSocket. There is no such script: the policy also allows no code from any other host.

### When the mixnet is gone
We killed every tunnel while the client ran and let no new one start. The endpoint answered `-32050 mixnet unavailable, nothing was sent (start timed out)` after 24 s, and the main process opened 0 connections. The test cut the start of a tunnel to 6 s; the product waits up to 60 s, four times. farebox has no direct path to fall back to.

We also killed one tunnel with a request inside. farebox opened another (148.113.172.80 → 46.62.247.165) and answered after 17.9 s, with 2 tickets used: a ticket that may have been seen is never sent twice.

## 4. What it costs in time
Milliseconds, 7 runs per path, one request at a time from one machine in Asia. The first request to a host sets up the connection and is listed apart.

| Flow | Mixnet median | Mixnet slowest | Direct median | Direct slowest | Answer |
|---|---|---|---|---|---|
| `eth_blockNumber` | 1143 | 1393 | 310 | 329 | answered |
| `eth_getBalance` | 1048 | 1449 | 300 | 305 | answered |
| `eth_call balanceOf` | 1070 | 1363 | 310 | 319 | answered |
| `eth_sendRawTransaction` | 1161 | 1296 | 309 | 316 | answered |
| `ERC-8004 record read` | 970 | 1131 | 99 | 104 | answered |

First request to a host: `farebox-bnb.vercel.app` 5442 ms through the mixnet, 374 ms direct; `bsc-testnet-dataseed.bnbchain.org` 6237 ms through the mixnet, 394 ms direct.

Starting a tunnel, until its exit has proven that it forwards: median 14.9 s, slowest 16.5 s, 4 tunnels.

**What makes it slow, and what that buys.** Each packet waits a random moment at three mix nodes, and farebox leaves Nym's cover traffic and random sending times on, as they are by default ([`tunnel-config.json`](../evidence/tunnel-config.json)). By Nym's design this makes timing harder to follow for somebody who watches the network; we did not measure that. It does not hide timing from the server at the end: our gateway sees the moment each request arrives, and requests that enter the mixnet together tend to arrive together. This is why farebox adds a clock for each wallet ([part 5](#5-one-wallet-one-exit-one-clock)).

**With several wallets, a read answered from the clock does not wait for this.** After a wallet's first turn, farebox refreshes each wallet on that wallet's own clock and answers your app from the last refresh. In the run below 156 questions were answered at once from there, and 84 came before the first refresh and got "no answer yet". For a new wallet that first turn can take a while: half an hour on average for the first one, up to seven days for each further one, so that they do not appear together. The price is age: with the shipped setting a balance is 30 minutes old on average, unless you ask for one wallet with `farebox live`.

**The web page**, milliseconds, all profiles together. The direct half was taken outside the page, in Node on the same machine.

| Flow | Mixnet median | Mixnet slowest | Direct median | Requests timed |
|---|---|---|---|---|
| free timetable | 985 | 1596 | 288 | 15 |
| eth_blockNumber, public node | 737 | 1055 | 93 | 15 |
| ERC-8004 record of the gateway | 835 | 1098 | 97 | 15 |
| ticketed eth_getBalance | 843 | 1043 | 304 | 15 |

First request to a host from the page: `farebox-bnb.vercel.app` 6252 ms, `bsc-testnet-dataseed.bnbchain.org` 5579 ms (medians). Starting the page’s tunnel, until its exit had forwarded a request: 13.9, 12.2, 12.8 s.

## 5. One wallet, one exit, one clock
Four test wallets, live tunnels. Exit addresses all different: **yes** (lane-0 `91.226.227.52`, wallet 2 `206.206.78.99`, wallet 3 `87.106.222.6`, wallet 4 `85.17.116.108`).

An app opened 10 times and asked about all four wallets at once. Reads that left because the app asked: **0**. Requests about a wallet within 3 s after an opening: 4, where 2.8 are expected if the two have nothing to do with each other: too few openings to prove that they do not, enough to show that nothing leaves at once. This run used a mean 20 s, so that there is something to see in 100 s; the product uses 30 minutes.

## 6. What the node can still work out

We gave the node's whole log to an attacker and asked which wallets belong to the same customer. Tickets reduced linking, they did not stop it: with 48 wallets awake it named 521 pairs and was right about 41 of the 126 true ones (AUC 0.58, 95% interval 0.53 to 0.63; guessing gives 0.50); with 14 wallets awake it named 198 pairs and was right about 59 of the 84 true ones (AUC 0.63, 95% interval 0.55 to 0.67; guessing gives 0.50). 5 exits carried all the wallets, and the client never switched off. 16 of the 60 customers with several wallets had every one of their pairs named, among the wrong ones.

**How it was tested, and how that differs from the client you run.** 24 simulated customers with 48 wallets, or 6 with 14, for 90 seconds, over real tunnels and the live gateway; all traffic is ours, the tickets came from a local fork. The wallets shared 5 live tunnels, never two of one customer on the same one; the client you run opens one for each wallet. The clocks averaged 18 seconds to fit the run; the client you run uses 30 minutes, which was not measured live. The attackers were frozen before the final runs.

| How the node is paid | Wallets awake | Pairs named | Right | True pairs found |
|---|---|---|---|---|
| 1. API key, direct (expected) | 48 | 126 | 100.0% | 126 of 126 |
| 2. API key, through the mixnet (expected; 6 tunnels, 24 customers) | 48 | 126 | 100.0% | 126 of 126 |
| 3. Tickets, one tunnel for all wallets of a customer (6 tunnels, 24 customers) | 48 | 138 | 86.2% | 119 of 126 |
| Tickets, a customer's wallets never share a tunnel, no clock (further wallets wait 0 to 8 s) | 48 | 155 | 77.4% | 120 of 126 |
| 4. **farebox**: tickets, a customer's wallets never share a tunnel, own clock | 48 | 521 | 7.9% | 41 of 126 |
| 4. **farebox**: tickets, a customer's wallets never share a tunnel, own clock | 14 | 198 | 29.8% | 59 of 84 |

**A pair the attacker missed is not a hidden pair.** Somebody who uses only two public rules of our client, no times and no tokens, names all 126 true pairs among 1,554 with 48 wallets awake, and all 84 true pairs among 342 with 14 wallets awake. The share of right names is the number to look at.

**It only works while the client stays on.** In a simulation of ten days, a client that runs 45 minutes a day is linked almost completely.

Every table, the second attacker, the one that has read our source, the simulations and the check that one of them failed: **[docs/LINKING-STUDY.md](LINKING-STUDY.md)**. Try your own on the same logs: `npm run attack -- --attacker ./yours.mjs`.

**What the program itself gives away.** The gateway also logs the TLS fingerprint (JA4), the user-agent and the header names of every caller, and our attackers read them. In the test all customers ran the same program, so these could not tell them apart. Can they in real use? Our live log, which has no rows for health checks and for reads of the public log, holds 10,744 requests that came through 224 exits between 2026-12-22 19:39 and 2026-12-23 15:46 UTC, from the web page and from the local client. **All of them look the same:** one fingerprint (`t13d1010h1_61a7ad8aa9b6_64cbbf10c042`), one user-agent, one set of header names (plus the two that only a request with a body has). That includes 45 requests of five earlier browser visits and 8 of an earlier report run of the local client. The Nym package makes the TLS connection itself. We have tried headless Chromium and Node 22 only. The requests in the same log that did not come through the mixnet, from Node, curl and our host's timer, show 4. A newer version of the package may look different, so somebody who does not update could stand out ([`fingerprint.json`](../evidence/fingerprint.json), made by `report/src/fingerprint.ts`, which needs the gateway's database).

## 7. The node's whole log
The gateway stores one row per ride, timetable or issue request, with these fields and no others. Health checks and look-ups in the log are not stored. The raw files of all runs are in [`evidence/linking/`](../evidence/linking); they hold test traffic only.

`api_key`, `as_number`, `auth`, `body_bytes`, `calls`, `chain`, `country`, `headers`, `is_exit`, `ja4`, `method`, `ref`, `src_ip`, `status`, `t_ms`, `ticket_epoch`, `ticket_serial`, `ticket_sig`, `upstream_ms`

## 8. Purchases
**On live BSC testnet:** [`FareboxBooks`](https://testnet.bscscan.com/address/0xe9f0b06d09d53cbf105f044106460cd7746a30f2) sold 67 books up to block 150720639, to 56 buyers. Every buyer up to this block was a test wallet of ours. 66 were issued: the contract checked 50 signatures each time and only then paid the operator, 2 to 26 s after the purchase. Gas: 264,584 to 331,744 to buy, 1,139,485 to 1,214,169 to issue. 54 were paid by our test relay for an order the buyer had signed, the rest by the buyer. Read back from the chain by `node report/src/live-books.ts`, without a key ([`live-books.json`](../evidence/live-books.json)).

**The local client, from nothing to a mined transfer.** On 2026-12-23, with a new wallet, the commands a person types (`node report/src/journey.ts` runs them one after another): `farebox buy --test`, `farebox run`, test gas asked for through the endpoint ([`0x601eccba…`](https://testnet.bscscan.com/tx/0x601eccbae03dc74590bc709484e39e7ff94d124e86b07444566b733b799752e5)), then a plain `cast send` pointed at `127.0.0.1`: [mined in block 150165360](https://testnet.bscscan.com/tx/0xef53d5c7b220162f597198f8524a22e6ef43699b8c79f4b05103fb91cd85bb42), 236 s after the first command. The main process opened 0 connections of its own, and nothing left a lane outside its tunnel (0 attempts). The first try failed: `cast` offered a fee the node refuses. What we changed is in the [DX report](DX-REPORT.md) ([`journey.json`](../evidence/journey.json)).

**A refund, for real.** In book 3 we spoiled one of the 50 points on purpose. The gateway would not sign it, so nobody was paid, and after the hour the buyer took the money back: [buy](https://testnet.bscscan.com/tx/0x5b7529389df6b3f899f299c7374da65bec7a4dad05045ae5e0f8f69c85f284ed), [refund](https://testnet.bscscan.com/tx/0x04e16afa9249d003881f75b6c42be472ce5cd32ae44d0a15f1d885901151af63).

**Before that, on a local fork**: 72 books for the 24 test buyers of the linking test, and 3600 tickets that verify ([`book.json`](../evidence/book.json)). Those transactions open in no explorer.

**The chain’s own check, asked without our contract:** the BLS12-381 precompiles that check a book were called with `eth_call` on 2026-12-23. BSC testnet (97): G1ADD correct, G1MSM over 50 points correct, pairing over 50 blind signatures accepted, the same with one forged refused. BSC mainnet (56), read only: G1ADD correct, G1MSM over 50 points correct, pairing over 50 blind signatures accepted, the same with one forged refused. opBNB testnet (5611) and opBNB mainnet (204), read only: an empty answer at both addresses asked, so a book cannot be checked there. Inputs are new at every run, the answers are in [`precompiles.json`](../evidence/precompiles.json); again with `node report/src/precompiles.ts`.

**One sponsored transaction through the mixnet**, not a ticket purchase: a throwaway wallet registered itself in the ERC-8004 registry on live BSC testnet, block 150064898, [`0x958857ec…`](https://testnet.bscscan.com/tx/0x958857ecb839d2c2049617bdd1d44ab17d7f00a33b2da7bb4d4ec1c3beff06be). It was signed here, sent to MegaFuel, which paid the gas, and confirmed at `bsc-testnet-dataseed.bnbchain.org`, all through one tunnel with exit `185.254.197.117`; the process opened 0 direct connections. This is a script of its own (`node report/src/live-write.ts`), the client does not use MegaFuel ([`live-write.json`](../evidence/live-write.json)).

## Limits
One machine, one day, one place. The mixnet hides where a request comes from; it does not hide what is asked, and the node sees every wallet address you ask about. Transactions and purchases are public on chain, sender included. **We run the only gateway.** It decides when a book is issued, and it can buy books itself, so the number of new buyers can look larger than the crowd really is. The first-ride table in the [linking study](LINKING-STUDY.md) assumes that it does not. Hiding in a crowd needs a crowd: with one user, the node knows who it is.
