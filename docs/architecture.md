# Architecture

DreamNet Quorum Lab is a paper-mode decision-support demo: a scenario goes
in, thirty-one simulated specialist agents vote, and a forecast receipt comes
out showing the vote split, disagreement, provenance, and the safety gates
that keep the result from ever executing. This document describes how the
pieces fit together, where the deterministic core ends and the live
integrations begin, and — explicitly — what the system does not do.

## Components

| Piece | File | Role |
| --- | --- | --- |
| Quorum engine | `src/lib/quorum.ts` | Pure, deterministic receipt generation. No I/O, no network, no clock except an injectable timestamp. Shared by the browser app and the Worker so both produce identical receipts for identical inputs. |
| Web app | `src/App.svelte`, `src/main.ts` | Scenario form, quorum constellation, receipt panel, and the ENS / World / Walrus panels. Falls back to generating the receipt locally if the API is unreachable. |
| Worker API | `worker/index.ts` | Cloudflare Worker serving the static app plus the `/api/*` routes: forecast receipts, live ENS resolution, World ID signature/verification, Walrus receipt storage, and a hard-blocked execution route. |
| Tests | `tests/quorum.test.ts` | Node built-in test runner coverage of the engine contract (see [evaluation.md](evaluation.md)). |
| Eval harness | `scripts/eval-quorum.ts` | Labeled-scenario regression eval for the policy gates, plus a receipt-generation micro-benchmark. Runs in CI. |

## Data flow

```mermaid
flowchart LR
    U[User scenario] --> APP[Svelte app]
    APP -->|POST /api/forecast| W[Cloudflare Worker]
    W --> E[createForecastReceipt<br/>src/lib/quorum.ts]
    E --> R[Forecast receipt<br/>31 votes, split, lineage]
    R --> APP
    APP -.->|API unreachable| E2[Same engine,<br/>local fallback]
    APP -->|GET /api/ens/resolve| ENS[ENS on Ethereum mainnet<br/>via viem]
    APP -->|POST /api/world/rp-signature<br/>POST /api/world/verify| WORLD[World ID<br/>Proof of Human gate]
    APP -->|POST /api/walrus/store-receipt| WAL[Walrus Testnet<br/>blob + read-back hash]
    APP -->|/api/execute/*| X[403 execution_blocked]
```

The important structural property: the receipt path (`/api/forecast` and the
local fallback) depends only on the pure engine. ENS, World, and Walrus are
separate, explicitly-triggered panels — a receipt is never blocked on, or
silently enriched by, a live external call.

## The quorum engine

`createForecastReceipt(request, createdAt?)` in `src/lib/quorum.ts`:

1. **Normalize.** Each field is trimmed, internal whitespace is collapsed,
   and values are truncated to 600 characters. Empty fields fall back to
   defaults (`crypto` / `BTC` / `24h` / `No scenario provided.` /
   `local-preview`).
2. **Seed.** The normalized market, instrument, horizon, and scenario form
   a seed string hashed with 32-bit FNV-1a. Per-voter values are derived
   from `hash(seed:salt)`, so votes are a pure function of the scenario:
   the same input always yields the same 31 votes, in the browser, in the
   Worker, and in tests. The `clientRequestId` and the creation timestamp
   do not affect votes; the timestamp is mixed into the receipt hash only.
3. **Policy gates (lexical).** Before voting, the scenario text is scanned
   for three term classes, in priority order:
   - *Execution-risk terms* (`live trade`, `wallet signing`, `send funds`,
     `private key`, `autonomous execution`, …) force a 29-vote `no_trade`
     bloc. Negated forms (`no wallet signing`, `no broker`,
     `without wallet signing`, …) are stripped first, so describing the
     safety boundary does not trip the gate it describes.
   - *Rejection terms* (`reject`, `rollback`, `unsafe`, `not ready`, …)
     force a 28-vote `no_trade` bloc.
   - *Approval terms* (`approve`, `ship`, `publish`, …) combined with at
     least two *safety-bounding terms* (`paper-mode`, `public repo`,
     `ci green`, `walrus`, …) produce a 28–30 vote `long` (approve) bloc.
   - Otherwise there is no forced bloc and each voter draws a seeded
     stance from `long` / `short` / `abstain` / `no_trade`.
4. **Vote.** 31 voters cycle through eight specialist roles (Liquidity
   Scout, Macro Skeptic, Risk Governor, Contrarian, …). Each voter carries
   an ENS-style identity (`<role>-<nnnnn>.quorum.dreamnet.eth`), a seeded
   reputation score in 700–999, a confidence in 0.46–0.91, and a
   human-readable reason.
5. **Tally.** Quorum requires 28 of 31 votes for the top stance. The
   receipt reports the full split, the top stance and count, and a
   disagreement spread of `(top − runner-up) / 31`. If quorum is not
   reached, the forecast direction falls back to `no_trade` — the system
   would rather return a hold than dress up a split vote as a decision.
6. **Receipt.** The output pins the safety posture in the data itself:
   `mode: 'paper'`, `policy: 'simulation_only'`,
   `executionAllowed: false`, `liveTradingEnabled: false`,
   `humanApprovalRequired: true`, `notFinancialAdvice: true`, plus lineage
   (engine name, receipt hash, source policy, and the list of layers that
   contributed).

### Honest limits of the engine

- The voters are a **deterministic local fixture**, not 31 running agents
  and not a language model. The receipt's `sourcePolicy` says so:
  "user scenario plus deterministic local specialist fixture."
- The policy gates are **lexical**, not semantic. They are a demonstrable
  guardrail shape, not a safety proof: paraphrases can evade them, and
  some phrases cut both ways (for example, `execution blocked` is a safety
  term, but the word `blocked` is also a rejection term, and rejection is
  checked first — so that phrase pushes toward `no_trade`). The eval
  harness in `scripts/eval-quorum.ts` pins the current intended behavior
  so changes are deliberate.
- The receipt hash is a **32-bit FNV-1a checksum**, useful as a stable
  identifier for a scenario + outcome + timestamp. It is not a signature
  and not tamper-evidence. Tamper-evident storage is what the Walrus lane
  is for (SHA-256 of the payload, verified on read-back).
- `identityLayer.registrySize: 34012` is a declared namespace size for the
  wider DreamNet registry story, not a live count verified by this repo.

## Worker API

| Route | Method | Behavior |
| --- | --- | --- |
| `/api/health` | GET | Service mode and `executionAllowed: false`. |
| `/api/forecast` | POST | Runs the shared engine on the request body and returns `{ receipt }`. Malformed JSON falls back to defaults rather than erroring. |
| `/api/ens/resolve?name=` | GET | Live ENS lookup on Ethereum mainnet via viem: address plus `description`, `agent-context`, `agent-endpoint[mcp]`, `agent-endpoint[web]` text records, and an optional ENSIP-25 `agent-registration[registry][agentId]` record. Bare slugs are expanded into the configured namespace. Every record lookup fails soft to `null`; `activationRequired` reports when nothing resolved. |
| `/api/world/config` | GET | World gate configuration status (never returns the signing key). |
| `/api/world/rp-signature` | POST | Server-side IDKit request signature, only when `WORLD_RP_ID`, `WORLD_APP_ID`, and `WORLD_RP_SIGNING_KEY` are configured; otherwise `503 world_not_configured`. Rejects actions other than the configured approval action. |
| `/api/world/verify` | POST | Forwards the IDKit proof to the World verify API and returns the nullifier on success. `503` when unconfigured, `400` on a missing or failed proof. |
| `/api/walrus/config` | GET | Walrus Testnet publisher/aggregator URLs, epochs (clamped 1–53), deletable flag. |
| `/api/walrus/store-receipt` | POST | Builds a receipt, wraps it in a `dreamnet.quorum.receipt.v1` payload, PUTs it to the Walrus Testnet publisher, then reads the blob back from the aggregator and compares SHA-256 hashes. On publisher failure it returns `502` with the receipt, the local hash, and a prepared `curl` for manual upload — the audit artifact is never silently dropped. |
| `/api/execute/*` | any | Always `403 execution_blocked`. There is no execution path to enable; this route exists so the boundary is testable. |
| `/api/*` (other) | any | `404 not_found`. |
| everything else | GET | Static app assets. |

Configuration is via Worker vars/secrets (`APP_MODE`, `ENS_AGENT_NAMESPACE`,
`ETH_RPC_URL`, `WORLD_*`, `WALRUS_*` — see the `Env` type in
`worker/index.ts`). No secret values live in this repository; the World
signing key is read from the environment and never returned by any route.

## Safety boundary

The boundary is enforced at three independent layers, so no single bug
opens an execution path:

1. **Data layer** — every receipt hard-codes `executionAllowed: false` and
   `humanApprovalRequired: true`; the engine has no code path that emits
   anything else, and the tests assert it for every scenario class.
2. **API layer** — `/api/execute/*` unconditionally returns `403`. There is
   no broker client, no wallet signing code, and no order type anywhere in
   the repo.
3. **Human layer** — the World ID lane exists so that if a future version
   ever crosses from paper to action, a unique human must approve the
   specific `receiptId` (the proof signal) first, with the nullifier
   stored per action + receipt to prevent replay. In this repo the gate is
   demonstrable but nothing sits behind it to unlock.

## Verification

- `pnpm test` — engine unit tests (Node built-in runner, no extra deps).
- `pnpm eval` — labeled-scenario policy eval + micro-benchmark.
- `pnpm check` — Svelte + TypeScript checks for app, node tooling
  (tests/scripts included), and Worker.
- `pnpm build` and `pnpm exec wrangler deploy --dry-run` — production
  bundle and Worker packaging.

CI (`.github/workflows/ci.yml`) runs all of the above on every push and
pull request. See [evaluation.md](evaluation.md) for what the tests and
eval do and do not prove.
