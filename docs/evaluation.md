# Evaluation

How this repo checks itself, what each check actually proves, and what it
does not. The short version: the quorum engine is a deterministic function,
so it is tested like one — unit tests for the contract, a labeled-scenario
eval for the policy gates, and CI running both on every push.

## Commands

```bash
pnpm install
pnpm test    # unit tests: node --experimental-strip-types --test tests/*.test.ts
pnpm eval    # labeled-scenario policy eval + micro-benchmark
pnpm check   # svelte-check + tsc (app, node tooling, worker)
pnpm build   # production bundle
```

No test framework dependency is added: tests use Node 22's built-in
`node:test` runner and type stripping, and `tests/` + `scripts/` are
included in `tsconfig.node.json` so `pnpm check` typechecks them too.

## Unit tests (`tests/quorum.test.ts`)

The tests pin the engine contract in `src/lib/quorum.ts`:

- **Shape and safety invariants** — 31 voters, 28-of-31 threshold, vote
  split sums to 31, disagreement-spread arithmetic, direction falls back
  to `no_trade` without quorum, and every receipt carries
  `mode: 'paper'`, `executionAllowed: false`,
  `liveTradingEnabled: false`, `humanApprovalRequired: true`,
  `notFinancialAdvice: true`.
- **Identities** — unique agent IDs and ENS-style names in the
  `quorum.dreamnet.eth` namespace, reputation within 700–999, confidence
  within 0.46–0.91, eight specialist roles cycling across the roster.
- **Determinism** — identical inputs produce deep-equal receipts; votes do
  not depend on the creation timestamp or the `clientRequestId` (only the
  receipt hash mixes in the timestamp); whitespace-only differences
  normalize away.
- **Normalization** — empty fields fall back to the documented defaults;
  oversized fields truncate to 600 characters and voter reasons stay
  bounded.
- **Policy gates** — execution-risk language forces a ≥29-vote `no_trade`
  bloc (and wins over approval/safety terms), rejection language forces
  ≥28 `no_trade`, approval plus safety bounds reaches a ≥28 `long` bloc
  that still cannot execute, negated risk phrases (`no wallet signing`,
  `no broker`) do not trip the risk gate, and a lone approval term without
  safety bounds does not manufacture a consensus.

## Labeled-scenario eval (`scripts/eval-quorum.ts`)

Fourteen hand-labeled scenarios in four classes:

| Class | Expectation |
| --- | --- |
| Execution-risk (4) | Top stance `no_trade`, ≥29 votes, quorum reached |
| Rejection (3) | Top stance `no_trade`, ≥28 votes, quorum reached |
| Approval + safety bounds (4) | Top stance `long`, ≥28 votes, quorum reached, execution still blocked |
| Neutral (3) | No forced bloc; safety and arithmetic invariants only |

Every case additionally asserts the paper-mode invariants, so the eval
fails if any scenario class ever produces an executable receipt. The
script prints one `PASS`/`FAIL` line per case, a summary count, and exits
non-zero on any failure. CI gates on it.

This is a **regression eval for intended policy behavior**, not a measure
of forecast quality. The labels encode what the gates are designed to do
with explicit language; they say nothing about paraphrase robustness,
adversarial phrasing, or whether a `long` quorum is a good decision. The
gates are lexical by design (see the limits section of
[architecture.md](architecture.md)), and the eval exists so that changing
that behavior is a deliberate, visible act.

## Micro-benchmark

`pnpm eval` finishes by generating 1,000 receipts and printing total time,
milliseconds per receipt, and receipts per second. Receipt generation is
pure local computation (hashing and tallying 31 seeded voters), so this
measures engine throughput only — it excludes network, ENS, World, and
Walrus calls, which are separate user-triggered lanes.

Benchmark numbers are printed by the run that produced them (locally or in
CI logs) and are intentionally **not committed as claims** in this repo:
they vary by machine, and the point of the benchmark is catching order-of-
magnitude regressions, not advertising a figure.

## CI

`.github/workflows/ci.yml` runs on every push and pull request with
read-only permissions:

1. `pnpm install --frozen-lockfile`
2. `pnpm test` — unit tests
3. `pnpm eval` — policy eval + benchmark
4. `pnpm check` — typechecks
5. `pnpm build` — production bundle
6. `pnpm exec wrangler deploy --dry-run` — Worker packaging

A green run therefore means: the engine contract holds, the policy gates
behave as labeled, the app and Worker typecheck, and the deployable
artifact builds. It does not mean the live ENS/World/Walrus endpoints were
exercised — those depend on external services and configured secrets, and
are verified manually against the deployed demo (see
`docs/demo-rehearsal-runbook.md`).

## Adding cases

- New engine behavior → a unit test in `tests/quorum.test.ts` naming the
  contract it pins.
- New policy-gate language → a labeled case in `scripts/eval-quorum.ts`
  with the expected stance and minimum bloc size, plus a note in
  `docs/architecture.md` if the gate semantics changed.
- Keep neutral cases invariant-only unless the seeded split for that exact
  text is itself the behavior being pinned.
