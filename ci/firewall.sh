#!/bin/sh
# Everything is closed except: DNS, Nym's API and ONE entry gateway. The flows must pass, and a direct call must not.
set -eu
node ci/entries.mjs > /tmp/entries
API_IP=$(awk '$1=="api"{print $4}' /tmp/entries)
echo "$API_IP validator.nymtech.net" >> /etc/hosts
close() { # $1 gateway address, $2 port
  for t in iptables ip6tables; do $t -F OUTPUT; $t -P OUTPUT DROP; $t -A OUTPUT -o lo -j ACCEPT; done
  for r in $(awk '/^nameserver/{print $2}' /etc/resolv.conf | grep -v :); do
    iptables -A OUTPUT -d "$r" -p udp --dport 53 -j ACCEPT; iptables -A OUTPUT -d "$r" -p tcp --dport 53 -j ACCEPT
  done
  iptables -A OUTPUT -d "$API_IP" -p tcp --dport 443 -j ACCEPT
  iptables -A OUTPUT -d "$1" -p tcp --dport "$2" -j ACCEPT
}
grep -v '^api' /tmp/entries > /tmp/gateways
while read -r key host port ip; do
  close "$ip" "$port"
  echo "--- firewall: only DNS, validator.nymtech.net:443 and $host:$port"
  iptables -S OUTPUT
  if FAREBOX_ENTRY="$key" ENTRY_HOST="$host" node --disable-warning=ExperimentalWarning report/src/behind-firewall.ts < /dev/null; then exit 0; else code=$?; fi
  [ "$code" = 3 ] || exit "$code" # 3: this gateway did not take us; anything else is a result
done < /tmp/gateways
echo "no entry gateway of five accepted a connection"
exit 1
