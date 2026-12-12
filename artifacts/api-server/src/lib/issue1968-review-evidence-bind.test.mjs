import test from "node:test";
import assert from "node:assert/strict";
import { bindOpenClawReviewEvidence } from "./issue1968-review-evidence-bind.mjs";

const RUN = "resp_issue1968_bind_0001";
const SOURCE_SHA = "a".repeat(40);
const BUNDLE_SHA = "b".repeat(64);
const RESULT = {
  kind: "ISSUE1968_REVIEW_RESULT_V1",
  verdict: "PASS_SCOPED_SOURCE_ONLY",
  reviewedSignerSourceSha: SOURCE_SHA,
  reviewedHeadSha: "f".repeat(40),
  repository: "Travelintrips/AI-Task-Hub",
  pullRequest: 360,
  changedFileCount: 44,
  reviewedDiffLines: 8695,
  reviewBundleSha256: BUNDLE_SHA,
  findings: [],
};
const text = JSON.stringify(RESULT);
const capture = {
  kind: "ISSUE1968_OPENCLAW_REVIEW_CAPTURE_V1",
  reviewerAgent: "cst-engineering-reviewer",
  sessionKey: "agent:cst-engineering-reviewer:issue1968",
  runId: RUN,
  resultText: text,
  resultSha256: "a".repeat(64),
  resultBytes: Buffer.byteLength(text),
};
capture.resultSha256 = (await import("node:crypto")).createHash("sha256").update(text).digest("hex");

function audit(overrides = {}) {
  return {
    kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V1",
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
    coverageState: "attribution-only",
    contextSha256: "c".repeat(64),
    startedAtMs: 1_800_000_001_000,
    finishedAtMs: 1_800_000_002_000,
    terminalAction: "agent.run.finished",
    terminalStatus: "succeeded",
    terminalEventSha256: "d".repeat(64),
    ...overrides,
  };
}
const expected = {
  reviewerAgent: "cst-engineering-reviewer",
  sourceRepo: "Travelintrips/AI-Task-Hub",
  sourcePr: 360,
  sourceSha: SOURCE_SHA,
  sourceHeadSha: "f".repeat(40),
  changedFileCount: 44,
  reviewedDiffLines: 8695,
  bundleSha256: BUNDLE_SHA,
};

test("binds exact structured review result to native Gateway identity", async () => {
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
  assert.equal(bound.sourceHeadSha, "f".repeat(40));
  assert.equal(bound.changedFileCount, 44);
  assert.equal(bound.reviewedDiffLines, 8695);
  assert.equal(bound.bundleSha256, BUNDLE_SHA);
  assert.equal(bound.verdict, "PASS_SCOPED_SOURCE_ONLY");
  assert.equal(request.runId, RUN);
  assert.equal(request.reviewerAgentId, "cst-engineering-reviewer");
  assert.equal(bound.kind, "ISSUE1968_BOUND_REVIEW_EVIDENCE_V1");
});

test("rejects caller supplied audit for another run", async () => {
  await assert.rejects(
    bindOpenClawReviewEvidence({ capture, expected, readAuditDiscovery: async () => audit({ runId: "resp_other" }) }),
    { code: "NATIVE_AUDIT_DISCOVERY_MISMATCH" },
  );
});

test("rejects wrong runtime, ingress and incomplete identity coverage", async () => {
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
      bindOpenClawReviewEvidence({ capture, expected, readAuditDiscovery: async () => audit(override) }),
      { code: "NATIVE_AUDIT_DISCOVERY_MISMATCH" },
    );
  }
});

test("rejects a result for another source SHA or bundle digest", async () => {
  for (const altered of [
    { ...RESULT, reviewedSignerSourceSha: "e".repeat(40) },
    { ...RESULT, reviewedHeadSha: "0".repeat(40) },
    { ...RESULT, repository: "Travelintrips/Other-Repo" },
    { ...RESULT, pullRequest: 361 },
    { ...RESULT, changedFileCount: 43 },
    { ...RESULT, reviewedDiffLines: 8694 },
    { ...RESULT, reviewBundleSha256: "f".repeat(64) },
    { ...RESULT, verdict: "PASS" },
    { ...RESULT, findings: "none" },
  ]) {
    const alteredText = JSON.stringify(altered);
    const alteredCapture = {
      ...capture,
      resultText: alteredText,
      resultSha256: (await import("node:crypto")).createHash("sha256").update(alteredText).digest("hex"),
      resultBytes: Buffer.byteLength(alteredText),
    };
    await assert.rejects(
      bindOpenClawReviewEvidence({ capture: alteredCapture, expected, readAuditDiscovery: async () => audit() }),
      { code: "REVIEW_RESULT_CONTRACT_OR_SOURCE_MISMATCH" },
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

test("rejects extra audit response fields instead of trusting an expanded payload", async () => {
  await assert.rejects(
    bindOpenClawReviewEvidence({
      capture,
      expected,
      readAuditDiscovery: async () => audit({ extra: "untrusted" }),
    }),
    { code: "NATIVE_AUDIT_DISCOVERY_MISMATCH" },
  );
});
