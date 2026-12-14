import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { bindOpenClawReviewEvidence } from "./issue1968-review-evidence-bind.mjs";

const RUN = "resp_issue1968_bind_0001";
const SOURCE_SHA = "a".repeat(40);
const HEAD_SHA = "f".repeat(40);
const BUNDLE_SHA = "b".repeat(64);
const BUNDLE_PATH = "/home/node/.openclaw/workspace/cst-engineering-reviewer/review/PR360.diff";
const BUNDLE_LINES = 9678;
const BUNDLE_PATH_SHA = createHash("sha256").update(BUNDLE_PATH, "utf8").digest("hex");
const RESULT = {
  kind: "ISSUE1968_REVIEW_RESULT_V1",
  verdict: "PASS_SCOPED_SOURCE_ONLY",
  reviewedSignerSourceSha: SOURCE_SHA,
  reviewedHeadSha: HEAD_SHA,
  repository: "Travelintrips/AI-Task-Hub",
  pullRequest: 360,
  changedFileCount: 45,
  reviewedDiffLines: BUNDLE_LINES,
  reviewBundleSha256: BUNDLE_SHA,
  findings: [],
};
const resultText = JSON.stringify(RESULT);
const capture = {
  kind: "ISSUE1968_OPENCLAW_REVIEW_CAPTURE_V1",
  reviewerAgent: "cst-engineering-reviewer",
  sessionKey: "agent:cst-engineering-reviewer:issue1968",
  runId: RUN,
  resultText,
  resultSha256: createHash("sha256").update(resultText).digest("hex"),
  resultBytes: Buffer.byteLength(resultText),
};
const expected = {
  reviewerAgent: "cst-engineering-reviewer",
  sourceRepo: "Travelintrips/AI-Task-Hub",
  sourcePr: 360,
  sourceSha: SOURCE_SHA,
  sourceHeadSha: HEAD_SHA,
  changedFileCount: 45,
  reviewedDiffLines: BUNDLE_LINES,
  bundlePath: BUNDLE_PATH,
  bundleSha256: BUNDLE_SHA,
};

function audit(overrides = {}) {
  return {
    kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V2",
    runId: RUN,
    executionId: "11111111-1111-4111-8111-111111111111",
    contextId: "22222222-2222-4222-8222-222222222222",
    createdAtMs: 1_800_000_000_000,
    agentId: "cst-engineering-reviewer",
    agentPrincipalVerified: true,
    agentDefinitionVerified: true,
    runtimeInstanceKind: "embedded",
    gatewayTrustDomainKind: "gateway-cell",
    ingressKind: "gateway-client",
    ingressState: "present",
    coverageState: "unattributed",
    contextSha256: "c".repeat(64),
    startedAtMs: 1_800_000_001_000,
    finishedAtMs: 1_800_000_002_000,
    terminalAction: "agent.run.finished",
    terminalStatus: "succeeded",
    terminalEventSha256: "d".repeat(64),
    bundlePathSha256: BUNDLE_PATH_SHA,
    bundleSha256: BUNDLE_SHA,
    bundleLineCount: BUNDLE_LINES,
    readCoverageState: "complete",
    readCoverageSha256: "e".repeat(64),
    readEventCount: 25,
    readCoveredLineCount: BUNDLE_LINES,
    readRanges: [{ startLine: 1, endLine: BUNDLE_LINES }],
    ...overrides,
  };
}

test("binds structured review result to exact native identity and complete read coverage", async () => {
  let request;
  const bound = await bindOpenClawReviewEvidence({
    capture,
    expected,
    readAuditDiscovery: async (value) => { request = value; return audit(); },
  });
  assert.equal(bound.runId, RUN);
  assert.equal(bound.executionId, audit().executionId);
  assert.equal(bound.contextId, audit().contextId);
  assert.equal(bound.sourceSha, SOURCE_SHA);
  assert.equal(bound.sourceHeadSha, HEAD_SHA);
  assert.equal(bound.changedFileCount, 45);
  assert.equal(bound.reviewedDiffLines, BUNDLE_LINES);
  assert.equal(bound.bundlePath, BUNDLE_PATH);
  assert.equal(bound.bundleSha256, BUNDLE_SHA);
  assert.equal(bound.readCoverageSha256, audit().readCoverageSha256);
  assert.equal(bound.readEventCount, 25);
  assert.equal(bound.readCoveredLineCount, BUNDLE_LINES);
  assert.deepEqual(bound.readRanges, [{ startLine: 1, endLine: BUNDLE_LINES }]);
  assert.equal(bound.verdict, "PASS_SCOPED_SOURCE_ONLY");
  assert.deepEqual(request, {
    kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V2",
    runId: RUN,
    reviewerAgentId: "cst-engineering-reviewer",
    bundlePath: BUNDLE_PATH,
    bundleSha256: BUNDLE_SHA,
    bundleLineCount: BUNDLE_LINES,
  });
  assert.equal(bound.kind, "ISSUE1968_BOUND_REVIEW_EVIDENCE_V1");
});

test("rejects caller-supplied audit for another run", async () => {
  await assert.rejects(
    bindOpenClawReviewEvidence({
      capture, expected,
      readAuditDiscovery: async () => audit({ runId: "resp_other" }),
    }),
    { code: "NATIVE_AUDIT_DISCOVERY_MISMATCH" },
  );
});

test("rejects wrong runtime, ingress or incomplete identity attribution", async () => {
  for (const override of [
    { runtimeInstanceKind: "gateway" },
    { gatewayTrustDomainKind: "local-runtime" },
    { ingressKind: "local-cli" },
    { ingressState: "missing" },
    { coverageState: "complete" },
    { agentPrincipalVerified: false },
    { agentDefinitionVerified: false },
  ]) {
    await assert.rejects(
      bindOpenClawReviewEvidence({
        capture, expected,
        readAuditDiscovery: async () => audit(override),
      }),
      { code: "NATIVE_AUDIT_DISCOVERY_MISMATCH" },
    );
  }
});

test("rejects missing, incomplete or wrong-bundle read coverage", async () => {
  for (const override of [
    { readCoverageState: "incomplete" },
    { readCoverageSha256: "not-a-digest" },
    { readEventCount: 0 },
    { readCoveredLineCount: BUNDLE_LINES - 1 },
    { bundlePathSha256: "0".repeat(64) },
    { bundleSha256: "0".repeat(64) },
    { bundleLineCount: BUNDLE_LINES - 1 },
    { readRanges: [{ startLine: 1, endLine: BUNDLE_LINES - 1 }] },
    { readRanges: [{ startLine: 2, endLine: BUNDLE_LINES }] },
    { readRanges: [{ startLine: 1, endLine: BUNDLE_LINES }, { startLine: 1, endLine: 1 }] },
  ]) {
    await assert.rejects(
      bindOpenClawReviewEvidence({
        capture, expected,
        readAuditDiscovery: async () => audit(override),
      }),
      { code: "NATIVE_AUDIT_DISCOVERY_MISMATCH" },
    );
  }
});

test("rejects a result for another source SHA, head, PR, count or bundle", async () => {
  for (const altered of [
    { ...RESULT, reviewedSignerSourceSha: "e".repeat(40) },
    { ...RESULT, reviewedHeadSha: "0".repeat(40) },
    { ...RESULT, repository: "Travelintrips/Other-Repo" },
    { ...RESULT, pullRequest: 361 },
    { ...RESULT, changedFileCount: 44 },
    { ...RESULT, reviewedDiffLines: BUNDLE_LINES - 1 },
    { ...RESULT, reviewBundleSha256: "f".repeat(64) },
    { ...RESULT, verdict: "PASS" },
    { ...RESULT, findings: "none" },
  ]) {
    const alteredText = JSON.stringify(altered);
    const alteredCapture = {
      ...capture,
      resultText: alteredText,
      resultSha256: createHash("sha256").update(alteredText).digest("hex"),
      resultBytes: Buffer.byteLength(alteredText),
    };
    await assert.rejects(
      bindOpenClawReviewEvidence({
        capture: alteredCapture, expected,
        readAuditDiscovery: async () => audit(),
      }),
      { code: "REVIEW_RESULT_CONTRACT_OR_SOURCE_MISMATCH" },
    );
  }
});

test("rejects unsafe or non-canonical expected bundle paths", async () => {
  for (const bundlePath of [
    "/etc/passwd",
    BUNDLE_PATH + "/../secret",
    BUNDLE_PATH + String.fromCharCode(92) + "other",
    BUNDLE_PATH + String.fromCharCode(0),
  ]) {
    await assert.rejects(
      bindOpenClawReviewEvidence({
        capture, expected: { ...expected, bundlePath },
        readAuditDiscovery: async () => audit(),
      }),
      { code: "REVIEW_EXPECTED_SOURCE_PIN_INVALID" },
    );
  }
});

test("rejects altered result digest independently of byte length", async () => {
  await assert.rejects(
    bindOpenClawReviewEvidence({
      capture: { ...capture, resultSha256: "0".repeat(64) },
      expected,
      readAuditDiscovery: async () => audit(),
    }),
    { code: "REVIEW_CAPTURE_INTEGRITY_INVALID" },
  );
});

test("rejects altered capture bytes or digest", async () => {
  await assert.rejects(
    bindOpenClawReviewEvidence({
      capture: { ...capture, resultBytes: capture.resultBytes + 1 },
      expected,
      readAuditDiscovery: async () => audit(),
    }),
    { code: "REVIEW_CAPTURE_INTEGRITY_INVALID" },
  );
});

test("rejects extra audit response fields instead of trusting expanded payloads", async () => {
  await assert.rejects(
    bindOpenClawReviewEvidence({
      capture, expected,
      readAuditDiscovery: async () => audit({ extra: "untrusted" }),
    }),
    { code: "NATIVE_AUDIT_DISCOVERY_MISMATCH" },
  );
});
