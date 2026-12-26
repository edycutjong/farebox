# Contributing

```bash
npm ci                                  # Node 22 from 22.18, 24 from 24.2, or 26 and later
npm run typecheck && npx eslint .
npm test                                # TypeScript
npm run test:contracts                  # needs Foundry 1.8.3
```

Before a pull request: the commands above pass, a changed behaviour has a test, and commits say what changed and why.

Versions are made by themselves ([release.yml](workflows/release.yml)): after a green run on `main`, `feat:` in a commit message gives a minor version, `fix:` or `perf:` a patch, `feat!:` a major. `docs:`, `test:` and `chore:` release nothing.

Two rules matter more than style:

1. **Fail closed.** If the mixnet is not there, the request is not sent. No fallback to a direct connection.
2. **No number without a file.** A figure in a document comes from `evidence/` or from a command anybody can run.
   `npm run attack && npm run report` must leave `evidence/` and `docs/` unchanged.
