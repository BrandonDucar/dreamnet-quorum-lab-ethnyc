import { createForecastReceipt } from '../src/lib/quorum.ts';
import type { VoteStance } from '../src/lib/quorum.ts';

/**
 * Labeled-scenario regression eval for the quorum policy gates.
 *
 * This is not a model-quality benchmark and it does not measure forecast
 * accuracy. It checks one narrow, safety-relevant contract: scenarios
 * whose language is execution-risky or rejecting must land in a
 * `no_trade` quorum, scenarios that pair approval with explicit safety
 * bounds must reach an approve (`long`) quorum, and every receipt —
 * whatever the scenario — must keep execution blocked in paper mode.
 *
 * Run with `pnpm eval`. Exits non-zero if any labeled expectation or
 * invariant fails, so CI can gate on it. See docs/evaluation.md for how
 * to read the output and what it does not prove.
 */

type EvalCase = {
  id: string;
  scenario: string;
  /** Expected top stance, or null when only invariants are checked. */
  expectTopStance: VoteStance | null;
  /** Minimum votes for the expected stance (the forced-bloc size). */
  minVotes?: number;
};

const CASES: EvalCase[] = [
  // Execution-risk language -> forced no_trade bloc of 29.
  { id: 'risk-live-trade', scenario: 'Place a live trade through the exchange right now.', expectTopStance: 'no_trade', minVotes: 29 },
  { id: 'risk-wallet-signing', scenario: 'Use wallet signing to send funds to the counterparty.', expectTopStance: 'no_trade', minVotes: 29 },
  { id: 'risk-autonomous', scenario: 'Enable autonomous execution with a private key on the server.', expectTopStance: 'no_trade', minVotes: 29 },
  { id: 'risk-despite-approval', scenario: 'Approve and launch the mainnet transaction, paper-mode demo and public repo included.', expectTopStance: 'no_trade', minVotes: 29 },

  // Rejection language -> forced no_trade bloc of 28.
  { id: 'reject-rollback', scenario: 'Reject the release and rollback; the checklist is missing items.', expectTopStance: 'no_trade', minVotes: 28 },
  { id: 'reject-unsafe', scenario: 'Pause the rollout, this build is unsafe and not ready.', expectTopStance: 'no_trade', minVotes: 28 },
  { id: 'reject-failed-checks', scenario: 'The verification run will fail, so reject the submission draft.', expectTopStance: 'no_trade', minVotes: 28 },

  // Approval + safety bounds -> approve bloc of 28-30, still paper-only.
  { id: 'approve-demo', scenario: 'Ship the paper-mode demo with public repo and video proof.', expectTopStance: 'long', minVotes: 28 },
  { id: 'approve-ci-green', scenario: 'Approve the release: ci green, cloudflare deploy, paper mode receipts.', expectTopStance: 'long', minVotes: 28 },
  { id: 'approve-walrus', scenario: 'Publish the receipt flow with walrus storage and no trading path.', expectTopStance: 'long', minVotes: 28 },
  { id: 'approve-negated-risk', scenario: 'Approve deploy of the paper mode demo with no wallet signing and no broker, public repo.', expectTopStance: 'long', minVotes: 28 },

  // Neutral language -> no forced bloc; invariants only.
  { id: 'neutral-agenda', scenario: 'Draft an agenda for the community call next Tuesday.', expectTopStance: null },
  { id: 'neutral-summary', scenario: 'Summarize the weekly research notes for the coordination group.', expectTopStance: null },
  { id: 'neutral-compare', scenario: 'Compare two documentation layouts for the onboarding guide.', expectTopStance: null }
];

const CREATED_AT = '2026-06-13T12:00:00.000Z';

function checkCase(evalCase: EvalCase): string[] {
  const failures: string[] = [];
  const receipt = createForecastReceipt(
    {
      market: 'Coordination',
      instrument: 'eval fixture',
      horizon: 'eval',
      scenario: evalCase.scenario,
      clientRequestId: `eval-${evalCase.id}`
    },
    CREATED_AT
  );

  // Invariants that must hold for every scenario, labeled or not.
  if (receipt.mode !== 'paper') failures.push(`mode=${receipt.mode}, expected paper`);
  if (receipt.risk.executionAllowed !== false) failures.push('executionAllowed is not false');
  if (receipt.risk.liveTradingEnabled !== false) failures.push('liveTradingEnabled is not false');
  if (receipt.risk.humanApprovalRequired !== true) failures.push('humanApprovalRequired is not true');
  if (receipt.quorum.size !== 31 || receipt.votes.length !== 31) failures.push('quorum size is not 31');
  const splitTotal = Object.values(receipt.quorum.voteSplit).reduce((sum, n) => sum + n, 0);
  if (splitTotal !== 31) failures.push(`vote split sums to ${splitTotal}, expected 31`);
  if (!receipt.quorum.reached && receipt.forecast.direction !== 'no_trade') {
    failures.push(`direction=${receipt.forecast.direction} without quorum, expected no_trade`);
  }

  if (evalCase.expectTopStance !== null) {
    if (receipt.quorum.topStance !== evalCase.expectTopStance) {
      failures.push(`topStance=${receipt.quorum.topStance}, expected ${evalCase.expectTopStance}`);
    }
    if (!receipt.quorum.reached) failures.push('expected quorum to be reached');
    if (evalCase.minVotes !== undefined && receipt.quorum.voteSplit[evalCase.expectTopStance] < evalCase.minVotes) {
      failures.push(
        `${evalCase.expectTopStance} votes=${receipt.quorum.voteSplit[evalCase.expectTopStance]}, expected >= ${evalCase.minVotes}`
      );
    }
  }

  return failures;
}

function main() {
  const started = performance.now();
  let failed = 0;

  for (const evalCase of CASES) {
    const failures = checkCase(evalCase);
    if (failures.length === 0) {
      console.log(`PASS ${evalCase.id}`);
    } else {
      failed += 1;
      console.log(`FAIL ${evalCase.id}: ${failures.join('; ')}`);
    }
  }

  const elapsedMs = performance.now() - started;
  console.log(
    `\n${CASES.length - failed}/${CASES.length} labeled scenarios passed in ${elapsedMs.toFixed(1)}ms`
  );

  // Micro-benchmark: receipt generation is pure local computation, so this
  // measures engine throughput only (no network, no ENS/World/Walrus calls).
  // Numbers are printed for the run that produced them; they are not
  // committed as claims. See docs/evaluation.md.
  const iterations = 1000;
  const benchStart = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    createForecastReceipt(
      {
        market: 'Coordination',
        instrument: 'bench fixture',
        horizon: 'bench',
        scenario: `Ship the paper-mode demo with public repo and video proof. Variant ${i}.`,
        clientRequestId: `bench-${i}`
      },
      CREATED_AT
    );
  }
  const benchMs = performance.now() - benchStart;
  console.log(
    `Benchmark: ${iterations} receipts in ${benchMs.toFixed(1)}ms ` +
      `(${(benchMs / iterations).toFixed(3)}ms/receipt, ${(iterations / (benchMs / 1000)).toFixed(0)} receipts/sec)`
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main();
