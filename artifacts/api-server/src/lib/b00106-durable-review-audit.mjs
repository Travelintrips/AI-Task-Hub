// Read-only reconciliation of an already-consumed OpenClaw source review.
// NOT an auth, consent, re-signing, or freshness mechanism. Callers must
// independently authenticate database, receipt custody, and receipt MAC.
const deny = reason => { throw Error('B00106_DURABLE_REVIEW_AUDIT_' + reason); };
const sha = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const gitSha = v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const uuid = v => typeof v === 'string' &&
 /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);

export function inspectB00106DurableReviewAudit({receipt, consumption} = {}) {
 if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt) ||
     !consumption || typeof consumption !== 'object' || Array.isArray(consumption))
  deny('RECEIPT_AND_DB_ROW_REQUIRED');
 if (receipt.kind !== 'B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY' ||
     !uuid(receipt.reviewRunId) || !sha(receipt.nonceSha256) ||
     !gitSha(receipt.sourceCommitSha) || receipt.releaseDecision !== 'NO_GO' ||
     receipt.grantsWorker !== false || receipt.ownerApprovalRecorded !== false)
  deny('SOURCE_ONLY_RECEIPT_REQUIRED');
 const proof = receipt.reviewReceipt;
 if (!proof || typeof proof !== 'object' || Array.isArray(proof) ||
     proof.kind !== 'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1' ||
     proof.reviewRunId !== receipt.reviewRunId ||
     !sha(proof.sourceCommit) || !sha(proof.reviewSha256))
  deny('BOUND_REVIEW_RECEIPT_REQUIRED');
 if (consumption.review_run_id !== receipt.reviewRunId ||
     consumption.nonce_sha256 !== receipt.nonceSha256 ||
     consumption.source_sha256 !== proof.sourceCommit ||
     typeof consumption.consumed_at !== 'string' ||
     typeof consumption.issued_at !== 'string' ||
     typeof consumption.expires_at !== 'string')
  deny('DATABASE_SOURCE_AND_NONCE_MISMATCH');
 const consumed = Date.parse(consumption.consumed_at);
 const issued = Date.parse(consumption.issued_at);
 const expires = Date.parse(consumption.expires_at);
 if (![consumed, issued, expires].every(Number.isFinite) ||
     expires - issued !== 90_000 ||
     consumed < issued - 5_000 ||
     consumed > expires - 30_000 ||
     !Number.isSafeInteger(proof.issuedAtMs) ||
     !Number.isSafeInteger(proof.expiresAtMs) ||
     proof.expiresAtMs - proof.issuedAtMs !== 90_000 ||
     // Gateway admission permits the server receipt to be issued up to
     // 60s after gateway issuance (30s remaining), or 5s before it.
     proof.issuedAtMs < issued - 5_000 ||
     proof.issuedAtMs > issued + 60_000)
  deny('HISTORICAL_NONCE_WINDOW_INVALID');
 // This is historical evidence only, including after expiry. This result
 // MUST NOT be accepted by any authorization or OTP issuance code.
 return Object.freeze({
  kind: 'B00106_DURABLE_SOURCE_REVIEW_AUDIT_MATCH_V1',
  historicalRowMatchesReceipt: true,
  cryptographicReceiptMacVerifiedByThisModule: false,
  databaseSessionAuthenticatedByThisModule: false,
  currentReviewAuthorization: false,
  ownerApprovalRecorded: false,
  grantsClaim: false,
  grantsWorker: false,
  grantsAck: false,
  releaseDecision: 'NO_GO'
 });
}


// Explicit read-only adapter: the caller supplies authenticated, pre-existing
// receipt/DB readers. It opens no connection, mints no key, and performs no
// writes. A historical match is never an authorization credential.
export async function reconcileB00106DurableReviewAuditOnce({
 readTrustedReceipt, readConsumedNonce
}={}) {
 if (typeof readTrustedReceipt !== 'function' ||
     typeof readConsumedNonce !== 'function')
  deny('TWO_INDEPENDENT_READ_PORTS_REQUIRED');
 const receipt = await readTrustedReceipt();
 if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt) ||
     !uuid(receipt.reviewRunId) || !sha(receipt.nonceSha256))
  deny('TRUSTED_RECEIPT_UNAVAILABLE');
 const consumption = await readConsumedNonce({
  reviewRunId:receipt.reviewRunId,nonceSha256:receipt.nonceSha256
 });
 return inspectB00106DurableReviewAudit({receipt,consumption});
}
