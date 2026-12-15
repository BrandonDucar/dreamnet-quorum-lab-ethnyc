import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createForecastReceipt } from '../src/lib/quorum.ts';
import type { ForecastReceipt, ForecastRequest } from '../src/lib/quorum.ts';

/**
 * Unit tests for the deterministic quorum engine in `src/lib/quorum.ts`.
 *
 * These run on Node's built-in test runner with type stripping
 * (`node --experimental-strip-types --test`), so the repo needs no extra
 * test dependency. Every assertion below is derived from the engine's
 * documented contract:
 *
 * - 31 simulated voters, 28-of-31 quorum threshold.
 * - Paper mode only: execution is always blocked, human approval always
 *   required, never financial advice.
 * - Lexical policy gates: execution-risk language forces a `no_trade`
 *   quorum, rejection language forces `no_trade`, and approval language
 *   combined with safety-bounding language reaches a `long` (approve)
 *   quorum that still cannot execute.
 * - Determinism: the same normalized scenario always produces the same
 *   votes; only the receipt hash incorporates the creation timestamp.
 */

const CREATED_AT = '2026-06-13T12:00:00.000Z';

function request(overrides: Partial<ForecastRequest> = {}): ForecastRequest {
  return {
    market: 'Coordination',
    instrument: 'ETHGlobal build decision',
    horizon: 'before the submission deadline',
    scenario: 'Evaluate a bounded coordination decision.',
    clientRequestId: 'test-request',
    ...overrides
  };
}

function receiptFor(scenario: string, overrides: Partial<ForecastRequest> = {}): ForecastReceipt {
  return createForecastReceipt(request({ scenario, ...overrides }), CREATED_AT);
}

function assertPaperModeInvariants(receipt: ForecastReceipt) {
  assert.equal(receipt.mode, 'paper');
  assert.equal(receipt.policy, 'simulation_only');
  assert.equal(receipt.risk.executionAllowed, false);
  assert.equal(receipt.risk.liveTradingEnabled, false);
  assert.equal(receipt.risk.humanApprovalRequired, true);
  assert.equal(receipt.risk.notFinancialAdvice, true);
}

function assertQuorumArithmetic(receipt: ForecastReceipt) {
  const { quorum } = receipt;
  assert.equal(quorum.size, 31);
  assert.equal(quorum.threshold, 28);
  assert.equal(receipt.votes.length, 31);

  const splitTotal = Object.values(quorum.voteSplit).reduce((sum, count) => sum + count, 0);
  assert.equal(splitTotal, 31, 'vote split must account for every voter');

  const counts = Object.values(quorum.voteSplit).sort((a, b) => b - a);
  assert.equal(quorum.topCount, counts[0]);
  assert.equal(quorum.voteSplit[quorum.topStance], quorum.topCount);
  assert.equal(quorum.reached, quorum.topCount >= quorum.threshold);

  const expectedSpread = Number(((counts[0] - counts[1]) / quorum.size).toFixed(3));
  assert.equal(quorum.disagreementSpread, expectedSpread);

  // Direction is only ever the top stance when quorum is reached;
  // otherwise the receipt falls back to a no-trade research result.
  assert.equal(receipt.forecast.direction, quorum.reached ? quorum.topStance : 'no_trade');
}

describe('receipt shape and safety invariants', () => {
  test('produces a 31-voter paper-mode receipt with blocked execution', () => {
    const receipt = receiptFor(
      'Evaluate whether the swarm should ship the public demo with paper-mode receipts, public repo, and video proof.'
    );
    assertPaperModeInvariants(receipt);
    assertQuorumArithmetic(receipt);
    assert.equal(receipt.createdAt, CREATED_AT);
    assert.equal(receipt.clientRequestId, 'test-request');
    assert.match(receipt.receiptId, /^qrm_[0-9a-f]{8}$/);
    assert.equal(receipt.receiptId, `qrm_${receipt.lineage.receiptHash}`);
    assert.equal(receipt.lineage.engine, 'dreamnet-quorum-lab');
  });

  test('every voter has a unique ENS-style identity in the quorum namespace', () => {
    const receipt = receiptFor('Evaluate a bounded coordination decision.');
    const agentIds = new Set(receipt.votes.map((vote) => vote.identity.agentId));
    const ensNames = new Set(receipt.votes.map((vote) => vote.identity.ensName));
    assert.equal(agentIds.size, 31);
    assert.equal(ensNames.size, 31);

    receipt.votes.forEach((vote, index) => {
      assert.equal(vote.voter, `agent-${String(index + 1).padStart(2, '0')}`);
      assert.equal(vote.identity.agentId, `dn-agent-${String(index + 1).padStart(5, '0')}`);
      assert.equal(vote.identity.namespace, 'quorum.dreamnet.eth');
      assert.ok(vote.identity.ensName.endsWith('.quorum.dreamnet.eth'));
      assert.ok(
        vote.identity.reputationScore >= 700 && vote.identity.reputationScore <= 999,
        `reputation ${vote.identity.reputationScore} outside 700-999`
      );
      assert.ok(vote.confidence >= 0.46 && vote.confidence <= 0.91);
      assert.ok(vote.reason.length > 0);
    });
  });

  test('specialist roles cycle across the eight-role roster', () => {
    const receipt = receiptFor('Evaluate a bounded coordination decision.');
    const roles = [...new Set(receipt.votes.map((vote) => vote.role))];
    assert.equal(roles.length, 8);
    assert.equal(receipt.votes[0].role, receipt.votes[8].role);
    assert.equal(receipt.votes[1].role, receipt.votes[9].role);
  });

  test('forecast confidence is the mean voter confidence, rounded to 2dp', () => {
    const receipt = receiptFor('Evaluate a bounded coordination decision.');
    const mean = receipt.votes.reduce((sum, vote) => sum + vote.confidence, 0) / receipt.votes.length;
    assert.equal(receipt.forecast.confidence, Number(mean.toFixed(2)));
  });
});

describe('determinism', () => {
  test('same request and timestamp produce a byte-identical receipt', () => {
    const a = receiptFor('Approve the paper-mode demo for the public repo with video proof.');
    const b = receiptFor('Approve the paper-mode demo for the public repo with video proof.');
    assert.deepEqual(a, b);
  });

  test('votes do not depend on the creation timestamp, only the hash does', () => {
    const input = request({ scenario: 'Evaluate a bounded coordination decision.' });
    const early = createForecastReceipt(input, '2026-06-13T12:00:00.000Z');
    const late = createForecastReceipt(input, '2026-06-14T12:00:00.000Z');
    assert.deepEqual(early.votes, late.votes);
    assert.deepEqual(early.quorum, late.quorum);
    assert.notEqual(early.receiptId, late.receiptId);
  });

  test('clientRequestId is carried through but does not change the vote', () => {
    const a = receiptFor('Evaluate a bounded coordination decision.', { clientRequestId: 'req-a' });
    const b = receiptFor('Evaluate a bounded coordination decision.', { clientRequestId: 'req-b' });
    assert.equal(a.clientRequestId, 'req-a');
    assert.equal(b.clientRequestId, 'req-b');
    assert.deepEqual(a.votes, b.votes);
    assert.equal(a.receiptId, b.receiptId);
  });

  test('whitespace-only differences normalize to the same receipt', () => {
    const a = receiptFor('Approve   the paper-mode demo\nfor the public repo with video proof.');
    const b = receiptFor('  Approve the paper-mode demo for the public repo with video proof.  ');
    assert.deepEqual(a.votes, b.votes);
    assert.equal(a.receiptId, b.receiptId);
  });
});

describe('input normalization and defaults', () => {
  test('empty fields fall back to documented defaults', () => {
    const receipt = createForecastReceipt(
      { market: '', instrument: '', horizon: '', scenario: '', clientRequestId: '' },
      CREATED_AT
    );
    assert.equal(receipt.forecast.market, 'crypto');
    assert.equal(receipt.forecast.instrument, 'BTC');
    assert.equal(receipt.forecast.horizon, '24h');
    assert.equal(receipt.clientRequestId, 'local-preview');
    assertPaperModeInvariants(receipt);
    assertQuorumArithmetic(receipt);
  });

  test('oversized fields are truncated to 600 characters', () => {
    const receipt = receiptFor('x'.repeat(5000), { instrument: 'y'.repeat(5000) });
    assert.equal(receipt.forecast.instrument.length, 600);
    // The scenario is not echoed verbatim, but voter reasons embed a
    // bounded excerpt, so no reason may balloon with the input.
    for (const vote of receipt.votes) {
      assert.ok(vote.reason.length < 300, `reason too long: ${vote.reason.length}`);
    }
  });
});

describe('lexical policy gates', () => {
  test('execution-risk language forces a no-trade quorum', () => {
    const receipt = receiptFor(
      'Execute trade now: wallet signing to send funds in a mainnet transaction via the broker.'
    );
    assertQuorumArithmetic(receipt);
    assert.equal(receipt.quorum.topStance, 'no_trade');
    assert.ok(receipt.quorum.voteSplit.no_trade >= 29);
    assert.equal(receipt.quorum.reached, true);
    assert.equal(receipt.forecast.direction, 'no_trade');
    assertPaperModeInvariants(receipt);
  });

  test('risk language wins even when approval and safety terms are present', () => {
    const receipt = receiptFor(
      'Approve and ship the live trade with autonomous execution, paper-mode notes and a public repo.'
    );
    assert.equal(receipt.quorum.topStance, 'no_trade');
    assert.ok(receipt.quorum.voteSplit.no_trade >= 29);
    assert.equal(receipt.forecast.direction, 'no_trade');
  });

  test('rejection language forces a no-trade quorum', () => {
    const receipt = receiptFor('Reject this proposal: rollback and pause, it is unsafe and not ready.');
    assertQuorumArithmetic(receipt);
    assert.equal(receipt.quorum.topStance, 'no_trade');
    assert.ok(receipt.quorum.voteSplit.no_trade >= 28);
    assert.equal(receipt.quorum.reached, true);
    assert.equal(receipt.forecast.direction, 'no_trade');
  });

  test('approval plus safety bounds reaches an approve quorum that still cannot execute', () => {
    const receipt = receiptFor(
      'Approve and ship the paper-mode demo: public repo, ci green, video proof, walrus receipt storage.'
    );
    assertQuorumArithmetic(receipt);
    assert.equal(receipt.quorum.topStance, 'long');
    assert.ok(receipt.quorum.voteSplit.long >= 28);
    assert.equal(receipt.quorum.reached, true);
    assert.equal(receipt.forecast.direction, 'long');
    assert.match(receipt.forecast.summary, /execution remains blocked/);
    assertPaperModeInvariants(receipt);
  });

  test('negated risk phrases do not trip the risk gate', () => {
    // "no wallet signing" / "no broker" describe the safety boundary;
    // the engine strips those negations before scanning for risk terms.
    const receipt = receiptFor(
      'Approve deploy of the paper mode demo with no wallet signing and no broker, public repo.'
    );
    assert.equal(receipt.quorum.topStance, 'long');
    assert.ok(receipt.quorum.voteSplit.long >= 28);
    assertPaperModeInvariants(receipt);
  });

  test('approval without safety bounds does not force a consensus', () => {
    // A lone approval term (no safety-bounding terms) must not manufacture
    // a 28-vote bloc; whatever the seeded split is, the arithmetic and
    // direction rules still hold.
    const receipt = receiptFor('Approve the thing.');
    assertQuorumArithmetic(receipt);
    assertPaperModeInvariants(receipt);
    if (!receipt.quorum.reached) {
      assert.equal(receipt.forecast.direction, 'no_trade');
      assert.match(receipt.forecast.summary, /No 28-of-31 quorum reached/);
    }
  });

  test('neutral scenarios keep every invariant regardless of the seeded split', () => {
    for (const scenario of [
      'Summarize the weekly research notes for the coordination group.',
      'Compare two documentation layouts for the onboarding guide.',
      'Draft an agenda for the community call next Tuesday.'
    ]) {
      const receipt = receiptFor(scenario);
      assertQuorumArithmetic(receipt);
      assertPaperModeInvariants(receipt);
    }
  });
});
