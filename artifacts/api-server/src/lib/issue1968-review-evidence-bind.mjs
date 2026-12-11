import { createHash } from "node:crypto";

const REVIEWER_AGENT = "cst-engineering-reviewer";
const REVIEW_KIND = "ISSUE1968_REVIEW_RESULT_V1";
const AUDIT_KIND = "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V1";
const GIT40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
const PRINTABLE = /^[\x21-\x7e]{1,256}$/;

function deny(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Bind the exact captured Gateway assistant result to the independently read
 * native execution identity. This is evidence preparation only: no signer,
 * private key, database writer, OTP or receipt issuance is called here.
 */
export async function bindOpenClawReviewEvidence({ capture, readAuditDiscovery, expected }) {
  if (!isRecord(capture) || capture.kind !== "ISSUE1968_OPENCLAW_REVIEW_CAPTURE_V1") {
    deny("REVIEW_CAPTURE_INVALID");
  }
  if (typeof readAuditDiscovery !== "function") deny("NATIVE_AUDIT_READER_REQUIRED");
  if (!isRecord(expected) ||
      expected.reviewerAgent !== REVIEWER_AGENT ||
      expected.sourceRepo !== "Travelintrips/AI-Task-Hub" ||
      expected.sourcePr !== 360 ||
      typeof expected.sourceSha !== "string" || !GIT40.test(expected.sourceSha) ||
      typeof expected.sourceHeadSha !== "string" || !GIT40.test(expected.sourceHeadSha) ||
      !Number.isSafeInteger(expected.changedFileCount) || expected.changedFileCount < 1 ||
      !Number.isSafeInteger(expected.reviewedDiffLines) || expected.reviewedDiffLines < 1 ||
      typeof expected.bundleSha256 !== "string" || !HEX64.test(expected.bundleSha256)) {
    deny("REVIEW_EXPECTED_SOURCE_PIN_INVALID");
  }
  if (capture.reviewerAgent !== REVIEWER_AGENT ||
      typeof capture.runId !== "string" || !RUN_ID.test(capture.runId) ||
      typeof capture.resultText !== "string" ||
      sha256(capture.resultText) !== capture.resultSha256 ||
      Buffer.byteLength(capture.resultText, "utf8") !== capture.resultBytes) {
    deny("REVIEW_CAPTURE_INTEGRITY_INVALID");
  }

  let review;
  try {
    review = JSON.parse(capture.resultText);
  } catch {
    deny("REVIEW_RESULT_NOT_JSON");
  }
  if (!isRecord(review) ||
      review.kind !== REVIEW_KIND ||
      review.verdict !== "PASS_SCOPED_SOURCE_ONLY" ||
      review.reviewedSignerSourceSha !== expected.sourceSha ||
      review.reviewedHeadSha !== expected.sourceHeadSha ||
      review.repository !== expected.sourceRepo ||
      review.pullRequest !== expected.sourcePr ||
      review.changedFileCount !== expected.changedFileCount ||
      review.reviewedDiffLines !== expected.reviewedDiffLines ||
      review.reviewBundleSha256 !== expected.bundleSha256 ||
      !Array.isArray(review.findings)) {
    deny("REVIEW_RESULT_CONTRACT_OR_SOURCE_MISMATCH");
  }

  const audit = await readAuditDiscovery({
    kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V1",
    runId: capture.runId,
    reviewerAgentId: REVIEWER_AGENT,
  });
  const auditKeys = [
    "kind", "runId", "executionId", "contextId", "createdAtMs", "agentId",
    "agentPrincipalVerified", "agentDefinitionVerified", "runtimeInstanceKind", "gatewayTrustDomainKind",
    "ingressKind", "ingressState", "coverageState", "contextSha256",
    "startedAtMs", "finishedAtMs", "terminalAction", "terminalStatus",
    "terminalEventSha256",
  ];
  if (!isRecord(audit) ||
      Object.keys(audit).length !== auditKeys.length ||
      auditKeys.some((key) => !Object.hasOwn(audit, key)) ||
      audit.kind !== AUDIT_KIND ||
      audit.runId !== capture.runId ||
      audit.agentId !== REVIEWER_AGENT ||
      audit.agentPrincipalVerified !== true ||
      audit.agentDefinitionVerified !== true ||
      audit.runtimeInstanceKind !== "embedded" ||
      audit.gatewayTrustDomainKind !== "gateway-cell" ||
      audit.terminalAction !== "agent.run.finished" ||
      audit.terminalStatus !== "succeeded" ||
      !["unattributed", "attribution-only"].includes(audit.coverageState) ||
      audit.ingressKind !== "gateway-client" ||
      audit.ingressState !== "present" ||
      typeof audit.executionId !== "string" || !PRINTABLE.test(audit.executionId) ||
      typeof audit.contextId !== "string" || !PRINTABLE.test(audit.contextId) ||
      !HEX64.test(audit.contextSha256) ||
      !HEX64.test(audit.terminalEventSha256) ||
      !Number.isSafeInteger(audit.startedAtMs) ||
      !Number.isSafeInteger(audit.finishedAtMs) ||
      audit.finishedAtMs < audit.startedAtMs ||
      !Number.isSafeInteger(audit.createdAtMs) ||
      audit.startedAtMs < audit.createdAtMs - 30_000) {
    deny("NATIVE_AUDIT_DISCOVERY_MISMATCH");
  }

  return Object.freeze({
    kind: "ISSUE1968_BOUND_REVIEW_EVIDENCE_V1",
    reviewerAgent: REVIEWER_AGENT,
    executorAgent: "gpt02-dev",
    sourceRepo: expected.sourceRepo,
    sourcePr: expected.sourcePr,
    sourceSha: expected.sourceSha,
    sourceHeadSha: expected.sourceHeadSha,
    changedFileCount: expected.changedFileCount,
    reviewedDiffLines: expected.reviewedDiffLines,
    bundleSha256: expected.bundleSha256,
    runId: capture.runId,
    executionId: audit.executionId,
    contextId: audit.contextId,
    contextSha256: audit.contextSha256,
    terminalEventSha256: audit.terminalEventSha256,
    reviewResultSha256: capture.resultSha256,
    verdict: review.verdict,
    findings: review.findings,
    startedAtMs: audit.startedAtMs,
    finishedAtMs: audit.finishedAtMs,
  });
}
