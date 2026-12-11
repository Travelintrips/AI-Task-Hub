import { captureOpenClawReview } from "./issue1968-openclaw-review-capture.mjs";
import { createOpenClawAuditDiscoveryReader } from "./issue1968-openclaw-audit-reader-socket-port.mjs";
import { bindOpenClawReviewEvidence } from "./issue1968-review-evidence-bind.mjs";

/**
 * Compose the DEV-only review evidence path.
 * This prepares bound evidence only. It does not sign, write receipts, activate
 * OTP, call the Owner signer, or dispatch workers.
 */
export async function prepareOpenClawReviewEvidence({
  callGateway,
  auditSocketPath,
  expected,
  reviewPrompt,
  sessionKey,
  timeoutMs = 120_000,
  idempotencyKey,
}) {
  if (typeof callGateway !== "function") {
    const error = new Error("GATEWAY_CALL_REQUIRED");
    error.code = "GATEWAY_CALL_REQUIRED";
    throw error;
  }
  const capture = await captureOpenClawReview({
    callGateway,
    reviewPrompt,
    sessionKey,
    timeoutMs,
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });
  const readAuditDiscovery = createOpenClawAuditDiscoveryReader({
    socketPath: auditSocketPath,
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
