# Developer notes: Nym and BSC

Written while building, with versions and measured numbers. `@nymproject/mix-fetch` 3.1.2, `@nymproject/mix-tunnel` 0.3.7, `nym-sdk` 4.0.0 (Rust), Node 22.22.0, macOS, one home connection. All runs on 22 Dec 2026 (UTC). Numbers without a link come from our notes of single test runs; the scripts for them are not in this repository.

## Nym

| What we saw | Numbers | What follows for us ("plan" = not built yet) |
|---|---|---|
| Most tunnels come up; some fail, and one came up and forwarded nothing | 24 starts, 6 at a time: 22 usable, 1 failed at 30 s, 1 silent. Median 8.1 s to `setupMixTunnel()`, 14.8 s to the first answer, slowest 58 s | A lane is "ready" only after a real answer |
| A dead lane is replaced quickly | 5 replacements: 12.3 to 14.2 s, one try each | A failed request goes again on a new lane of the same wallet, with a fresh ticket |
| The first request to a host is slow, the next is not | medians 6.7 s, then 0.7 s | Expect it on every new host |
| Calls to one host queue inside the tunnel (`origin lock` in the debug trace). Two tunnels, each with three hosts at one call a second and not waiting for answers, both choked | 22 to 29 timeouts per host on the four BNB Chain and PublicNode hosts. The same hosts, one tunnel each and one call at a time: 200 of 200 | One call at a time per lane |
| One request per host at a time is a limit per *host name*. Four names for one server carried four requests at once | 12 requests in one tunnel, one run each, took about a third of the time on four names | Used in the linking test only, so that simulated customers who share a tunnel do not wait for each other |
| `dohEndpoints: ['9.9.9.9']` fails with `relative URL without a base` | – | Pass full URLs: `https://9.9.9.9/dns-query` |
| The exit's Nym address is only in the debug trace, not in the API | – | We parse the trace |
| In a browser, two page loads with the same `clientId` are one Nym client: no second registration, same entry gateway. A new `clientId` registers again | 2 loads each | Plan: a fresh `clientId` per page |
| A strict policy works: `connect-src wss: https://validator.nymtech.net`, without `'self'`, with `script-src 'self' 'wasm-unsafe-eval'` and `worker-src 'self' blob:` | 0 violations, headless Chromium | Plan: use it as is |
| A hidden same-origin iframe gets a second tunnel with its own exit, at the same time | 1 run | An alternative to loading a second page |
| The browser bundle is large | 18.5 MB, 6.5 MB with gzip | Plan: store it once with a service worker |
| Native messages with single-use reply blocks | 100 of 100 answered, one receiving client and three senders; medians 1.8 to 2.4 s, slowest 9.1 s | Usable in this test |
| In native messages, one client keeps one sender tag per recipient, so the receiver can group everything that client sends | 3 clients, 3 tags | A fresh client gives a fresh tag |

## BSC

| What we saw | Numbers |
|---|---|
| `buy` and `issue` with the on-chain batch check, whole transactions, local fork of BSC testnet | `evidence/gas.json`, made by `npm run gas` |
| Time until a block is `finalized` on BSC testnet, seen from a server in the US | 2.6 to 3.3 s, three runs |
| Public nodes, 200 `eth_getBalance` calls through one Nym exit, one at a time | BNB Chain and PublicNode, mainnet and testnet: 200 of 200. dRPC: mainnet refused the first call (429), testnet the 17th (408, "free plan") |
| Public testnet nodes drop old state fast, so a fork can break in minutes (`missing trie node`) | `bsc-testnet-dataseed` answered 100 blocks back and failed at 200. PublicNode still had state 5,000 blocks back |
| BNB Chain's testnet nodes answer `eth_call` at the tag `finalized` or `safe` with `missing trie node`, while the same block asked for by number works | Three nodes, 4 rounds: by tag, none answered; by number, all answered up to 100 blocks back, and none at 200. PublicNode answered everything ([`evidence/bsc-nodes.json`](../evidence/bsc-nodes.json)). Our client and our issuer now ask by number |
| The same error can hit `latest`, for the newest block | 1 of 10 balance reads in one ten-minute wallet session ([`evidence/wallet-session.json`](../evidence/wallet-session.json)), 0 of 12 in the direct test above. Our gateway asks once more before it answers |
| MegaFuel on testnet, `pm_isSponsorable` | `register(string)` on the ERC-8004 registry: yes. A call to an address without a policy: no |
| Gas cap per transaction on BSC testnet, named by the node's own error | 16,777,216; `issue` for 50 tickets uses 1.2 M |
| Neon database called from a Vercel function, both in US East | 1.15 s for the first statement after six idle minutes (one run), then mostly 5 to 13 ms |
