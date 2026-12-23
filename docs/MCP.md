# An AI agent's BNB Chain tools, paid with tickets

[`@bnb-chain/mcp`](https://github.com/bnb-chain/bnbchain-mcp) is BNB Chain's MCP server. Every question an agent asks through it goes to a public node from the agent's own address. Pointed at `farebox run`, the same questions go out over the mixnet with no API key: a question about an address or a contract is paid with a one-use ticket, and the latest block and gas price come free from a shared timetable.

## The one line it needs

Version 1.6.0 has no setting for its node address, so one line changes. [`ci/bnbchain-mcp.sh`](../ci/bnbchain-mcp.sh) installs a pinned copy into `.mcp/`, applies [the patch](../patches/bnbchain-mcp-1.6.0.patch) and starts it. Nothing to edit by hand:

```sh
sh ci/bnbchain-mcp.sh          # start it; `--path` only prepares it and prints where it is
```

```diff
-  return rpcUrlMap[chainId] || DEFAULT_RPC_URL;
+  return process.env[`RPC_URL_${chainId}`] || rpcUrlMap[chainId] || DEFAULT_RPC_URL;
```

It uses the scoped name `@bnb-chain/mcp`: the package called `bnbchain-mcp` on npm is somebody else's.

## Run it

One endpoint serves one chain. Each needs its own folder with a bought book.

```sh
node client/src/main.ts run --chain 97   --port 18545 --home ~/.farebox-97
node client/src/main.ts run --chain 5611 --port 18546 --home ~/.farebox-5611
RPC_URL_97=http://127.0.0.1:18545 RPC_URL_5611=http://127.0.0.1:18546 sh ci/bnbchain-mcp.sh
```

Send one request to each endpoint before the agent does. In the recorded run each tunnel took 13 to 15 s to start; the first answer then took 41 s on one endpoint and 10 s on the other (asked after it), and the server's library waits only ten.

## What was recorded

A patched run, reads only: no transaction was sent through the server.

[`evidence/mcp-session.json`](../evidence/mcp-session.json): the server answered five tool calls on opBNB testnet and BSC testnet through two local endpoints, on the live gateway and mixnet. The tickets came from books our test buyer bought on BSC testnet. `node report/src/mcp-session.ts "$(sh ci/bnbchain-mcp.sh --path)" HOME_97 HOME_5611` runs it again.

## What stays out

The server's balance tools ask for a private key, so the session does not call them and gives the agent no key. Both mainnets, BSC and opBNB, are served for reading only: the gateway refuses to broadcast there. opBNB has no BLS12-381 precompiles, so books are bought on BSC and only the requests go to opBNB.
