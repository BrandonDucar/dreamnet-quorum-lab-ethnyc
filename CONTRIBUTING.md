# Contributing

DreamNet Quorum Lab is a paper-mode demo. Contributions are welcome within
one hard boundary: **nothing in this repo may execute a real-world action.**
No broker clients, no wallet signing, no order placement, no autonomous
execution path — `/api/execute/*` returning `403 execution_blocked` is a
feature, and every receipt must keep `executionAllowed: false` and
`humanApprovalRequired: true`.

## Setup

```bash
pnpm install
```

Node 22 and pnpm 10.21.0 (see `packageManager` in `package.json`).

## Verify before opening a PR

```bash
pnpm test    # quorum engine unit tests (node:test, no extra deps)
pnpm eval    # labeled-scenario policy eval + micro-benchmark
pnpm check   # svelte-check + tsc for app, tests/scripts, and worker
pnpm build   # production bundle
pnpm exec wrangler deploy --dry-run
```

CI runs the same sequence on every push and pull request.

## Where things live

- `src/lib/quorum.ts` — the deterministic quorum engine, shared by the app
  and the Worker. Keep it pure: no I/O, no network, no ambient clock (the
  timestamp is an injectable parameter).
- `worker/index.ts` — Cloudflare Worker API (forecast, ENS, World, Walrus).
- `src/App.svelte` — the demo UI.
- `tests/quorum.test.ts` — engine contract tests.
- `scripts/eval-quorum.ts` — policy-gate regression eval.
- `docs/architecture.md` / `docs/evaluation.md` — design and verification
  notes. Update them in the same PR when behavior changes.

## Change rules

- **Engine behavior changes need tests.** New gate language gets a labeled
  eval case; new receipt fields or invariants get a unit test.
- **Determinism is a contract.** The same normalized scenario must produce
  the same votes in the browser, the Worker, and tests. Do not add
  randomness, wall-clock reads, or environment lookups to the engine.
- **No secrets in the repo.** World/ENS/Walrus configuration comes from
  Worker vars and secrets (`Env` in `worker/index.ts`). Never commit a
  signing key, RPC credential, or `.env` file with real values.
- **Claims stay honest.** The voters are a deterministic fixture, the
  policy gates are lexical, and the receipt hash is a checksum — docs and
  UI copy must not upgrade any of those into stronger claims than the code
  supports.
