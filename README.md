# DreamNet Quorum Lab

[![CI](https://github.com/BrandonDucar/dreamnet-quorum-lab-ethnyc/actions/workflows/ci.yml/badge.svg)](https://github.com/BrandonDucar/dreamnet-quorum-lab-ethnyc/actions/workflows/ci.yml)

Clean-room ETHGlobal New York 2026 build.

Live demo: https://dreamnet-quorum-lab-ethnyc.dreamnet-intel.workers.dev

DreamNet Quorum Lab is a paper-mode decision-support app for agent swarms. A user submits a market or research scenario, thirty-one simulated specialist agents vote, and the app produces a forecast receipt that shows quorum strength, disagreement, provenance, and safety gates.

This is the public hackathon wedge for the larger DreamNet Agent OS. The full system gives persistent agents names, reputation, memory, permissions, and receipts. This repo demonstrates the smallest judge-friendly primitive: ENS-style agent identities making a quorum decision that cannot execute without a human gate.

The project is intentionally not a trading bot:

- No broker integration.
- No wallet signing path.
- No autonomous execution.
- No financial advice.
- Human approval is required before any real-world action.

## Hackathon Goal

Build a judge-friendly demo that proves a simple idea:

> Agentic systems should not just answer. They should show their vote, evidence, uncertainty, and execution boundaries.

## How It Works

1. **Scenario in.** The user describes a decision (market, subject, horizon, scenario text). Fields are normalized and bounded to 600 characters.
2. **Policy gates first.** The scenario text is scanned for execution-risk language (`live trade`, `wallet signing`, `send funds`, …), rejection language (`reject`, `unsafe`, `not ready`, …), and approval-plus-safety language (`ship` + `paper-mode` + `public repo`, …). Risk and rejection force a `no_trade` bloc; approval with explicit safety bounds reaches an approve bloc. Negated phrases like `no wallet signing` describe the boundary without tripping it.
3. **31 agents vote.** Voters cycle through eight specialist roles, each with an ENS-style identity (`<role>-<nnnnn>.quorum.dreamnet.eth`), a reputation score, a confidence, and a written reason. Voting is deterministic: the same scenario always produces the same votes, in the browser, in the Worker, and in tests.
4. **28-of-31 quorum.** The receipt reports the full vote split, the top stance, and a disagreement spread. Without quorum, the direction falls back to `no_trade` — a split vote is never dressed up as a decision.
5. **Receipt out, execution blocked.** Every receipt hard-codes `executionAllowed: false` and `humanApprovalRequired: true`, and `/api/execute/*` always returns `403 execution_blocked`. Optional lanes can resolve live ENS records, gate approval behind a World ID Proof of Human, or archive the receipt as a Walrus Testnet blob with read-back hash verification.

The engine is a deterministic local fixture, not 31 running agents and not a model — the receipt says so in its lineage. See [docs/architecture.md](docs/architecture.md) for the full design, API table, safety boundary, and honest limits.

Try the API against the live demo:

```bash
curl -s https://dreamnet-quorum-lab-ethnyc.dreamnet-intel.workers.dev/api/health

curl -s -X POST https://dreamnet-quorum-lab-ethnyc.dreamnet-intel.workers.dev/api/forecast \
  -H 'content-type: application/json' \
  -d '{"market":"Coordination","instrument":"ETHGlobal build decision","horizon":"before the deadline","scenario":"Ship the paper-mode demo with public repo and video proof.","clientRequestId":"readme-demo"}'
```

## Tech Stack

- Svelte + Vite for the app.
- Cloudflare Worker for the forecast receipt API.
- TypeScript throughout.
- ENS-compatible demo namespace for agent identities.
- World-ready human approval gate in the receipt model.
- Public GitHub repository with small, readable commits.

## Agent OS Direction

The app is intentionally small, but it maps to the larger product:

- **ENS:** the app includes a live ENS resolver for agent identity and discovery, plus a namespace plan for the 34,012-agent registry.
- **World:** the app includes backend World ID proof validation endpoints and a human approval gate for scarce or risky agent actions.
- **Sui / Walrus:** the app can store quorum receipts as Walrus Testnet blobs and verify read-back hashes.
- **Google for Startups:** the startup story is the Agent OS control plane: identity, memory, governance, observability, and receipts for large agent fleets.

See `docs/agent-os-roadmap.md` for the sponsor and accelerator framing, and `docs/ens-world-activation.md` for the exact ENS + World activation path.

## Local Setup

```powershell
pnpm install
pnpm test
pnpm eval
pnpm check
pnpm build
pnpm exec wrangler deploy --dry-run
```

Run the app and Worker in separate terminals:

```powershell
pnpm worker:dev
pnpm dev
```

Then open `http://127.0.0.1:5178`.

## Testing and Evaluation

- `pnpm test` — unit tests for the quorum engine (Node's built-in test runner, no extra dependencies): receipt shape, safety invariants, determinism, normalization, and the lexical policy gates.
- `pnpm eval` — a 14-case labeled-scenario regression eval for the policy gates (execution-risk and rejection scenarios must land `no_trade`; approval-plus-safety scenarios must reach an approve quorum that still cannot execute), plus a receipt-generation micro-benchmark printed per run.
- CI runs tests, eval, typechecks, the production build, and a Wrangler dry-run deploy on every push and pull request.

See [docs/evaluation.md](docs/evaluation.md) for what each check proves and what it does not.

## API

- `GET /api/health` returns service mode and safety status.
- `POST /api/forecast` returns a paper-mode quorum receipt.
- `GET /api/ens/resolve?name=<ens-name>` resolves live ENS records.
- `GET /api/world/config` returns World gate configuration status.
- `POST /api/world/rp-signature` creates a server-side World ID request signature when secrets are configured.
- `POST /api/world/verify` validates IDKit proofs in the backend.
- `GET /api/walrus/config` returns Walrus Testnet publisher/aggregator config.
- `POST /api/walrus/store-receipt` stores a receipt JSON blob and verifies read-back hash.
- `/api/execute/*` returns `403 execution_blocked`.

## Demo Flow

1. Enter a scenario.
2. Generate a 31-agent quorum receipt.
3. Inspect vote split, disagreement, confidence, and lineage.
4. Confirm execution remains blocked in paper mode.
5. Export or copy the receipt for review.

Use `docs/demo-rehearsal-runbook.md` for live endpoint checks and Wi-Fi fallback commands.
Use `docs/booth-card.md` for the 45-second in-person pitch.

## Video

Use `docs/demo-video-script.md` for the 2-4 minute ETHGlobal video.
Use `docs/video-capture-checklist.md` while recording so the sponsor proof points are visible.

## ETHGlobal Notes

This repository is the public, from-scratch hackathon implementation for the submitted project. It may reference DreamNet concepts as inspiration, but code in this repo is written for this event repository.

See `docs/ethglobal.md` for submission and AI-attribution notes.
See `docs/submission-packet.md` for the live demo URL, GitHub repo, verification evidence, and booth checklist.
See `docs/ethglobal-submission-copy.md` for paste-ready ETHGlobal project page copy.
See `docs/judge-q-and-a.md` for likely judge questions and concise answers.
See `docs/antigravity-handoff.md` for the companion-agent context and boundaries.
See `docs/world-receipt-proof-flow.md` for the exact World ID receipt-gated proof flow.
See `docs/architecture.md` for component design, the quorum algorithm, and the safety boundary.
See `docs/evaluation.md` for the test suite, policy eval, and benchmark methodology.
