import { createOpenClawAuditDiscoveryReader } from "./issue1968-openclaw-audit-reader-socket-port.mjs";
import { captureOpenClawReview } from "./issue1968-openclaw-review-capture.mjs";
import { bindOpenClawReviewEvidence } from "./issue1968-review-evidence-bind.mjs";

const REVIEWER_AGENT = "cst-engineering-reviewer";
const REVIEW_BUNDLE_ROOT = "/home/node/.openclaw/workspace/cst-engineering-reviewer/";
const GIT40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;

function deny(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validateExpected(expected) {
  if (
    !isRecord(expected) ||
    expected.reviewerAgent !== REVIEWER_AGENT ||
    expected.sourceRepo !== "Travelintrips/AI-Task-Hub" ||
    expected.sourcePr !== 360 ||
    typeof expected.sourceSha !== "string" || !GIT40.test(expected.sourceSha) ||
    typeof expected.sourceHeadSha !== "string" || !GIT40.test(expected.sourceHeadSha) ||
    !Number.isSafeInteger(expected.changedFileCount) || expected.changedFileCount < 1 ||
    !Number.isSafeInteger(expected.reviewedDiffLines) || expected.reviewedDiffLines < 1 ||
    typeof expected.bundlePath !== "string" ||
    expected.bundlePath.length > 1024 ||
    !expected.bundlePath.startsWith(REVIEW_BUNDLE_ROOT) ||
    expected.bundlePath.includes(String.fromCharCode(0)) ||
    expected.bundlePath.includes(String.fromCharCode(92)) ||
    expected.bundlePath.split("/").slice(1).some((part) => !part || part === "." || part === "..") ||
    typeof expected.bundleSha256 !== "string" || !HEX64.test(expected.bundleSha256)
  ) {
    deny("REVIEW_EXPECTED_SOURCE_PIN_INVALID");
  }
}

function createPinnedReviewPrompt(reviewPrompt, expected) {
  const sourcePin = {
    repository: expected.sourceRepo,
    pullRequest: expected.sourcePr,
    reviewedSignerSourceSha: expected.sourceSha,
    reviewedHeadSha: expected.sourceHeadSha,
    changedFileCount: expected.changedFileCount,
    reviewedDiffLines: expected.reviewedDiffLines,
    reviewBundlePath: expected.bundlePath,
    reviewBundleSha256: expected.bundleSha256,
  };
  const resultShape = {
    kind: "ISSUE1968_REVIEW_RESULT_V1",
    verdict: "PASS_SCOPED_SOURCE_ONLY",
    repository: expected.sourceRepo,
    pullRequest: expected.sourcePr,
    reviewedSignerSourceSha: expected.sourceSha,
    reviewedHeadSha: expected.sourceHeadSha,
    changedFileCount: expected.changedFileCount,
    reviewedDiffLines: expected.reviewedDiffLines,
    reviewBundleSha256: expected.bundleSha256,
    findings: [],
  };
  return [
    reviewPrompt,
    "",
    "FINAL OUTPUT CONTRACT — mandatory:",
    "Return exactly one JSON object and no Markdown fence or prose.",
    "The object must have kind ISSUE1968_REVIEW_RESULT_V1, verdict exactly one of PASS_SCOPED_SOURCE_ONLY, REVISE, or FAIL, the pinned source fields below, and a findings array.",
    "Use PASS_SCOPED_SOURCE_ONLY only if every changed file and every line in the exact immutable review bundle was actually inspected and no blocking finding remains. If any file, line, or material requirement was not inspected, use REVISE. If a critical security defect exists, use FAIL.",
    "Each finding must include severity, exact path, line range, evidence, impact, and concrete repair.",
    "Do not claim tests, runtime, OTP delivery, signing, or production behavior were verified unless direct evidence is included in the supplied source.",
    "Do not approve, sign, merge, deploy, or claim owner authorization.",
    "An independent host-side audit reader separately verifies successful read-tool events for the exact bundle path, digest, and complete line range. Do not fabricate or self-report read-coverage evidence.",
    "Pinned source fields:",
    JSON.stringify(sourcePin, null, 2),
    "Required JSON shape:",
    JSON.stringify(resultShape, null, 2),
  ].join("\n");
}

/**
 * DEV-only evidence preparation. This composes Gateway capture and the native
 * identity/coverage reader. It does not sign, write receipts, activate OTP or
 * dispatch workers.
 */
export async function prepareOpenClawReviewEvidence({
  callGateway,
  auditSocketPath,
  testOnlyAuditSocket = false,
  expected,
  reviewPrompt,
  sessionKey,
  timeoutMs = 120_000,
  idempotencyKey,
}) {
  if (typeof callGateway !== "function") deny("GATEWAY_CALL_REQUIRED");
  if (typeof reviewPrompt !== "string" || !reviewPrompt.trim()) deny("REVIEW_PROMPT_REQUIRED");
  validateExpected(expected);

  const capture = await captureOpenClawReview({
    callGateway,
    reviewPrompt: createPinnedReviewPrompt(reviewPrompt, expected),
    sessionKey,
    timeoutMs,
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });
  const readAuditDiscovery = createOpenClawAuditDiscoveryReader({
    socketPath: auditSocketPath,
    testOnlySocket: testOnlyAuditSocket,
  });
  const evidence = await bindOpenClawReviewEvidence({
    capture,
    readAuditDiscovery,
    expected,
  });
  return Object.freeze({
    kind: "ISSUE1968_PREPARED_REVIEW_EVIDENCE_V1",
    captureKind: capture.kind,
    evidence,
  });
}
