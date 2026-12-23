/** What the CI job behind a firewall printed, from evidence/firewall-ci.txt. */
export function firewallRun(text: string): { planted: string; caught: string; stopped: string } | null {
  const caught = /bypass check printed: (.*)/.exec(text)?.[1];
  const stopped = /firewall: (stopped \S+)/.exec(text)?.[1];
  return caught && stopped ? { planted: 'fetch() to bsc-testnet-dataseed.bnbchain.org', caught, stopped } : null;
}
