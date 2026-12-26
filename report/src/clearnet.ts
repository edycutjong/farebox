/** Every connection that does not go through the mixnet, with its reason. Kept by hand, read by the written report and by the /report page. */
export interface Clear {
  flow: string;
  host: string;
  why: string;
}
/** The local client. `entries`: the entry gateways of the run that is being reported. */
export const nodeClearnet = (entries: string, baseline: string, lookups: string): Clear[] => [
  { flow: 'Topology and exit discovery, at start', host: '`validator.nymtech.net:443`', why: 'Belongs to the tunnel: the client needs the list of nodes before it can send a mixnet packet' },
  { flow: 'Mixnet packets', host: `entry gateways, in this run ${entries}`, why: 'Belongs to the tunnel. The entry gateway sees our address and not where a request goes' },
  { flow: 'DNS lookups for the two rows above', host: `system resolver, for ${lookups}`, why: 'Names of the tunnel’s own hosts only, as the check in part 3 recorded them' },
  { flow: 'Direct baseline for the comparison', host: baseline, why: 'On purpose, to have something to compare with. Only `npm run report -- BOOKFILE` does this, last, in a process of its own; `farebox run` never does' },
  { flow: 'Test dollars for a wallet that pays for its own books', host: '`bsc-testnet-rpc.publicnode.com:443`', why: 'Only if you type the `cast send … mint` line of DEMO.md, which goes to a public node directly. It names only the payer, and the payer is public on the chain anyway' },
  { flow: 'Install', host: 'npm registry, GitHub', why: 'Once, before any wallet address is known' },
  { flow: 'Links to an explorer or the repository', host: '`testnet.bscscan.com`, `github.com`', why: 'Only if a person opens them' },
];
/** The web page. */
export const pageClearnet = (entries: string): Clear[] => [
  { flow: 'The page itself: text, code, fonts', host: '`farebox.edycu.dev` (in these runs `farebox-bnb.vercel.app`)', why: 'A page has to come from somewhere. Our web host sees your address each time the browser loads a page or a file from it. “Try it live in this tab” takes a copy of the front page, the counter, the ride and the report into the browser, and the counter and the ride open from that copy. Questions and tickets never go there directly: they go through the tunnel, and the page’s own policy blocks `fetch()` to that host' },
  { flow: 'The page’s check for a newer version', host: '`farebox.edycu.dev/sw.js` (in these runs `farebox-bnb.vercel.app/sw.js`)', why: 'The browser does it by itself when a page opens. The copy it already has is good for an hour, so within an hour of the first click it asks nobody. Later than that, our host sees your address and the time. It carries no question and no wallet' },
  { flow: 'Topology and exit discovery, at start', host: '`validator.nymtech.net:443`', why: 'Belongs to the tunnel' },
  { flow: 'Mixnet packets', host: `entry gateways over WebSocket, in these runs ${entries}`, why: 'Belongs to the tunnel. The gateway is picked from the network’s list at run time, so the policy has to allow `wss:` in general' },
  { flow: 'DNS lookups for the rows above', host: 'the browser’s resolver', why: 'Names of the page’s host and of the tunnel’s own hosts only' },
  { flow: '“Your address” page', host: '`api.ipify.org`', why: 'On purpose and only on a click, on a page of its own (`/baseline`), to show what a direct call gives away' },
  { flow: 'Links to an explorer or the repository', host: '`testnet.bscscan.com`, `github.com`', why: 'Only if a person opens them. On the counter and the bus an explorer link says so' },
];
