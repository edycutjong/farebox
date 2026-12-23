# Contract static analysis

`slither` 0.11.5 on `contracts/src` (libraries, tests and scripts left out), 23 December 2026: **0 high, 0 medium**.
CI runs it on every push and fails on any medium or high finding. This is a tool run and our own reading, not an audit.

```bash
cd contracts && slither . --filter-paths 'node_modules|test|script'
```

| Finding | Count | Where | Why it stays |
|---|---|---|---|
| `block.timestamp` used in a comparison | 6 | constructor, `publishKey`, `issue`, `buyFor`, `refund`, `_buy` | The windows are one hour (issue, refund), 60 days (epoch) and the buyer's own deadline. `issue` is allowed up to and including the last second and `refund` only after it, so a validator's few seconds of freedom never let both happen |
| Inline assembly | 2 | `Bls.weightedSum`, `Bls.hasInfinity` | Builds the input of BSC's BLS12-381 precompile and looks for zero points without extra copies |
| Low-level call | 2 | `Bls.pairingHolds`, `Bls.isValidKey` | Precompiles have no ABI |
| Long literal | 1 | `Bls.NEG_G2` | The negated G2 generator, a curve constant |

What the design leaves to trust is in the README's limits: the operator can refuse service after being paid, and it signs
the tickets itself.
