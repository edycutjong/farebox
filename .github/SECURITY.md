# Security policy

Farebox is a hackathon project on a test network. It has had no outside audit. Don't put real money in it.

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private reporting: **Security → Report a vulnerability** on this repository.
Reports about these are the most useful:

- a way to spend one ticket twice, or to forge one;
- a way for the operator to be paid without delivering 50 good signatures, or for a buyer to lose a refund;
- anything that lets a request leave the machine outside the mixnet;
- anything the node learns that [the routing report](../docs/ROUTING-REPORT.md) does not say it learns.

Only `main` is supported. What is known and not solved is in the README's limits, and the contract findings in
[docs/SECURITY-REVIEW.md](../docs/SECURITY-REVIEW.md).
