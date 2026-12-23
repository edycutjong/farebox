# Farebox: what each stop on the line can read

[![One request drawn as a railway line through a hill. The entry gateway sees your IP address and not the question. The three mix layers see a sealed packet. The exit gateway sees that it goes to the farebox gateway. The farebox gateway reads the question, the wallet, the time and the ticket, and sees the IP address of an exit instead of yours. The BNB node reads the question, asked by our gateway. Three more lanes run below: the other wallet, lane zero with questions that name none of your wallets, and a purchase lane that leads to the contract on BSC. The bottom row lists what stays outside the tunnel and what we can still work out.](architecture.png)](architecture.png)

Drawn from the code as built. The same page with its own type, to download and open: [architecture.html](architecture.html).

## The same picture as a table

Of these stops we run only the farebox gateway, its database and the web host. They run on Vercel and Neon, so these two companies could look at what we look at. What the three Nym stops can see follows from the design of Nym; we did not measure it.

| Stop | Sees | Can’t see | Written down in |
| --- | --- | --- | --- |
| **Farebox on your machine** | Everything: your wallets, your tickets, each answer. The main process opens no connection. Each lane is a process with one tunnel and one exit. | Nothing is hidden from it | <a href="../client/src/lane.ts">client/src/lane.ts</a><br><a href="../client/src/lane-worker.ts">client/src/lane-worker.ts</a><br><a href="../client/src/lanes.ts">client/src/lanes.ts</a> |
| **Entry gateway** | Your IP address, and that you use Nym | Where a request goes and what it asks | <a href="../docs/ROUTING-REPORT.md">docs/ROUTING-REPORT.md</a><br><a href="../report/src/clearnet.ts">report/src/clearnet.ts</a> |
| **Three mix layers** | A sealed packet and the stops before and after it. Dummy packets and random send times are on. | Your IP address, the destination, the question | <a href="../client/src/lane-worker.ts">client/src/lane-worker.ts</a> |
| **Exit gateway** | Where the request goes | Your IP address, and what is inside: TLS ends at the destination | <a href="../client/src/main.ts">client/src/main.ts</a><br><a href="../client/src/pinned.ts">client/src/pinned.ts</a> |
| **Farebox gateway** | The question, its wallet, the time, the IP address of the exit (here <code>85.155.186.123</code>), the ticket, and the headers and TLS fingerprint of the program that calls. It logs all of these for each ride. | Your IP address. Which purchase the ticket came from, by the ticket itself: it was signed sealed. Timing can still point to a buyer | <a href="../gateway/src/app.ts">gateway/src/app.ts</a><br><a href="../gateway/src/log-row.ts">gateway/src/log-row.ts</a><br><a href="../client/src/tickets.ts">client/src/tickets.ts</a> |
| **BNB Chain node behind it** | The question and its wallet, asked by our gateway | Your IP address, the exit’s, the ticket | <a href="../gateway/src/nodes.ts">gateway/src/nodes.ts</a> |
| **Two public BSC nodes** | The IP address of an exit; what lane zero reads; the wallet that pays for a book. One of the two is BNB Chain’s, neither is ours | Your IP address. The questions your tickets pay for | <a href="../client/src/pinned.ts">client/src/pinned.ts</a><br><a href="../client/src/chain.ts">client/src/chain.ts</a> |
| **The chain** | Which wallet bought a book of 50 tickets, and when | Which questions the tickets paid for | <a href="../contracts/src/FareboxBooks.sol">contracts/src/FareboxBooks.sol</a> |
| **Host of the web page** | Your IP address, on every page or file your browser loads from it. That host is us too, so we could match a visit by time to a purchase or a ride that follows. The counter and the ride open from the copy your browser took at the first click; after an hour, opening one asks it for <code>/sw.js</code> again. The local program has no such host | On this direct route: your questions and tickets. They go through the tunnel, and the page’s policy blocks <code>fetch()</code> to this host | <a href="../report/src/clearnet.ts">report/src/clearnet.ts</a><br><a href="../web/src/home.ts">web/src/home.ts</a><br><a href="../gateway/policy.ts">gateway/policy.ts</a> |

## Every connection

The lanes belong to the program on your machine. The web page shares its ticket and chain code, with one tunnel per page: <code>/counter</code> buys, <code>/ride</code> asks. In both, no tunnel means no request (<a href="../client/src/lanes.ts">client/src/lanes.ts</a>, <a href="../web/src/door.ts">web/src/door.ts</a>).

| What | Goes to | How | Written down in |
| --- | --- | --- | --- |
| **Questions about a wallet, transactions, test gas** | farebox gateway, <code>/api/rpc/97</code>, <code>5611</code>, <code>56</code>, <code>204</code> | Mixnet, that wallet’s own lane, one ticket per request of up to 5 calls. With two or more declared wallets, reads wait for a random clock. Transactions and their receipts leave at once | <a href="../client/src/wire.ts">client/src/wire.ts</a><br><a href="../client/src/lanes.ts">client/src/lanes.ts</a><br><a href="../client/src/rules.ts">client/src/rules.ts</a><br><a href="../client/src/methods.ts">client/src/methods.ts</a> |
| **Most questions that name no wallet. With two or more declared wallets, one about a rare contract waits for the lane of the wallet that asked about it** | farebox gateway, <code>/api/rpc</code> | Mixnet, lane zero, one ticket per request | <a href="../client/src/farebox.ts">client/src/farebox.ts</a><br><a href="../client/src/rules.ts">client/src/rules.ts</a> |
| **Block number and gas price** | farebox gateway, <code>/api/head</code> | Mixnet, lane zero, free | <a href="../client/src/wire.ts">client/src/wire.ts</a> |
| **The gateway’s ERC-8004 record, and the crowd of buyers** | two public BSC testnet nodes | Mixnet, lane zero. The purchase lane reads the record again | <a href="../client/src/record.ts">client/src/record.ts</a><br><a href="../client/src/main.ts">client/src/main.ts</a><br><a href="../client/src/pinned.ts">client/src/pinned.ts</a> |
| **The epoch’s key, price, approve, buy, the signatures** | two public BSC testnet nodes; transactions and receipts use only the first | Mixnet, purchase lane | <a href="../client/src/chain.ts">client/src/chain.ts</a><br><a href="../client/src/main.ts">client/src/main.ts</a> |
| **Request to issue a book** | farebox gateway, <code>/api/issue</code> | Mixnet, purchase lane | <a href="../client/src/chain.ts">client/src/chain.ts</a> |
| **Web page: its signed order, paid by our relay** | farebox gateway, <code>/api/order</code> | Mixnet, the page’s own tunnel | <a href="../web/src/counter.ts">web/src/counter.ts</a><br><a href="../gateway/src/app.ts">gateway/src/app.ts</a> |
| **Web page: what the gateway logged about its ride, the public log, whether books are on sale** | farebox gateway, <code>/api/log/row</code>, <code>/api/log</code>, <code>/api/health</code> | Mixnet, the page’s own tunnel | <a href="../web/src/ride.ts">web/src/ride.ts</a><br><a href="../web/src/counter.ts">web/src/counter.ts</a><br><a href="../gateway/src/app.ts">gateway/src/app.ts</a> |
| **Name lookups, and a check that the exit works** | <code>9.9.9.9</code>, <code>1.1.1.1</code>; <code>api.ipify.org</code>, <code>icanhazip.com</code> | Mixnet, every lane | <a href="../client/src/lane-worker.ts">client/src/lane-worker.ts</a> |
| **List of Nym nodes** | <code>validator.nymtech.net</code> | <b>Outside.</b> The tunnel needs it before it can start | <a href="../report/src/clearnet.ts">report/src/clearnet.ts</a> |
| **Mixnet packets, name lookups for these two** | entry gateway over <code>wss</code>; the system’s resolver | <b>Outside.</b> This is the tunnel | <a href="../report/src/clearnet.ts">report/src/clearnet.ts</a> |
| **Your wallet app’s own calls** | the hosts it picks. MetaMask contacted 12 in 10 minutes in our test | <b>Outside.</b> Farebox carries only the BNB Chain questions it is asked | <a href="../evidence/wallet-session.json">evidence/wallet-session.json</a> |
| **The page itself, and a check for a newer one** | <code>farebox-bnb.vercel.app</code> | <b>Outside.</b> Web page only | <a href="../report/src/clearnet.ts">report/src/clearnet.ts</a> |
| **Direct tests, links, install** | <code>api.ipify.org</code> for “Your address” (<code>/baseline</code>), more hosts for the report run; explorer, GitHub, npm | <b>Outside.</b> Only when a person asks for it | <a href="../report/src/clearnet.ts">report/src/clearnet.ts</a> |
| **Behind the gateway** | BNB Chain’s nodes for four chains; another BSC node for issuing and the relay; Postgres at Neon; Nym’s list of exits | Server side. Never carries your IP address | <a href="../gateway/src/nodes.ts">gateway/src/nodes.ts</a><br><a href="../gateway/src/env.ts">gateway/src/env.ts</a><br><a href="../gateway/src/store.ts">gateway/src/store.ts</a> |

## What this picture does not say

It does not say that nobody can link your wallets. The gateway reads every wallet and every time, and our own test found real links in that log: <b>tickets reduced linking, they did not stop it</b>. The numbers and their limits are in <a href="ROUTING-REPORT.md">docs/ROUTING-REPORT.md</a>.

Each stop is described on its own. Stops that work together know more: we could match the time of a page visit with the time of a ride.

It does not cover your wallet app. In our test MetaMask itself contacted 12 hosts directly in 10 minutes, and farebox cannot hide those (<a href="../evidence/wallet-session.json">evidence/wallet-session.json</a>).

The contract is live on BSC testnet since 23 December 2026. The purchase in the picture is book 4, bought by <code>0xB8Ea…093C</code> through a tunnel of its own, recorded in <a href="../evidence/live-books.json">evidence/live-books.json</a>. The question is row 7 of <a href="../evidence/linking/final-1/node-log-tickets-own-clock.jsonl">the published gateway log</a>, asked by a simulated customer of ours over the live mixnet.
