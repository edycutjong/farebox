#!/bin/sh
# BNB Chain's MCP server with its node address taken from RPC_URL_<chain id>. Installs a pinned copy into .mcp/, applies the one-line patch, starts it.
#   sh ci/bnbchain-mcp.sh           start it (an MCP client speaks to it over stdin and stdout)
#   sh ci/bnbchain-mcp.sh --path    only prepare it, and print where it is
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
copy="$root/.mcp"
server="$copy/node_modules/@bnb-chain/mcp/dist/index.js"
if ! grep -q 'process.env\[`RPC_URL_' "$server" 2>/dev/null; then
  mkdir -p "$copy"
  # Everything but the last line goes to stderr: stdout belongs to the MCP protocol.
  npm install --prefix "$copy" --no-audit --no-fund --ignore-scripts @bnb-chain/mcp@1.6.0 >&2
  patch -p1 -d "$copy" < "$root/patches/bnbchain-mcp-1.6.0.patch" >&2
fi
if [ "${1:-}" = --path ]; then echo "$server"; else exec node "$server"; fi
