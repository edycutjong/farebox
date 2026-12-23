# The linking study
What a node can still work out from its log when farebox pays with tickets: the runs, the attackers, every table and the simulations. The short version is [part 6 of the routing report](ROUTING-REPORT.md#6-what-the-node-can-still-work-out). Written from [`evidence/linking/`](../evidence/linking) by the same command, `npm run report`.

We gave the node's whole log to an attacker and asked which wallets belong to the same customer. Tickets reduced linking, they did not stop it: with 48 wallets awake it named 521 pairs and was right about 41 of the 126 true ones (AUC 0.58, 95% interval 0.53 to 0.63; guessing gives 0.50); with 14 wallets awake it named 198 pairs and was right about 59 of the 84 true ones (AUC 0.63, 95% interval 0.55 to 0.67; guessing gives 0.50). 5 exits carried all the wallets, and the client never switched off. 16 of the 60 customers with several wallets had every one of their pairs named, among the wrong ones.

24 simulated customers with 48 wallets, 90 seconds, real tunnels and the live gateway; three such runs, and six more quiet runs of 90 seconds with 6 customers and 14 wallets. All traffic is ours: a test rig sent it, with the client's clock and wallet rules. **The wallets did not have tunnels of their own.** In the last modes they shared 5 live tunnels, never two of one customer on the same one, and the gateway was reached under four host names so that customers on one tunnel do not wait for each other. The attacker knows the client's rules, was trained on labelled logs of the same mode and is told which client every request without a wallet came from. A real operator would have to guess the last two, but it has means this test leaves out: it sees who buys when, it can buy books itself to shrink the crowd, and one that also runs the web page, as we do, can match visits with requests by time. Its code and weights were frozen before the final runs ([`freeze.json`](../evidence/linking/freeze.json)); of two attackers the one with the higher F1 is shown.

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

How late requests reached the gateway, median and 95th percentile: key-direct 0.2 s and 0.4 s; key-mixnet 3.4 s and 12.3 s; tickets-one-tunnel 4.5 s and 14.1 s; tickets-own-lanes 1.4 s and 4.4 s; tickets-own-clock 1.6 s and 5.8 s; tickets-own-lanes (quiet) 1.2 s and 4.1 s; tickets-own-clock (quiet) 1.3 s and 3.8 s. These times are longer than those in the routing report because here many customers shared each tunnel, and mix-fetch sends one request at a time to a host, so they queued. A run with a 95th percentile over 30 s does not count: requests that late are a third of the 90-second window out of place, which hides wallets from the attacker for a reason that has nothing to do with farebox. The limit was set before the final runs.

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
