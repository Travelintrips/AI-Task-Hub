// Issue #1968 — SOURCE-ONLY, DEFAULT-OFF one-shot Owner decision evidence.
// No production key, SMTP, HTTP, DB migration or release authority exists here.
// The signing callback must be supplied by a separately authenticated server
// signer; writer and reader must be independent scoped DB principals at binding.
import {createHash, createPublicKey, verify as verifySignature} from 'node:crypto';
import {
  inspectIssue1968OwnerOtpOnce,
  ISSUE1968_OWNER_OTP_SCOPE as S
} from './issue1968-owner-otp-contract.mjs';

const deny = code => {throw Error('ISSUE1968_OWNER_DECISION_' + code);};
const sha = x => createHash('sha256').update(x).digest('hex');
const HEX64 = /^[a-f0-9]{64}$/;
const BASE64URL_SIG = /^[A-Za-z0-9_-]{86}$/;
const PURPOSE = 'CST_DEV_ISSUE1968_OWNER_DECISION_V1\0';
const decisionKeys = [
  'action','archiveSha256','baselineSha','candidateSha','decision',
  'environment','issuedAtMs','issue','kind','otpAttemptSha256',
  'otpTicketIdSha256','ownerSubjectSha256','reviewReceiptSha256',
  'rollbackPlanSha256'
];
const receiptKeys = ['kind','decision','signerSpkiSha256','signatureBase64url'];

// Recursive stable JSON: PostgreSQL jsonb may reorder nested decision keys.
const canonical = x => {
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (x !== null && typeof x === 'object')
    return '{' + Object.keys(x).sort().map(k =>
      JSON.stringify(k) + ':' + canonical(x[k])).join(',') + '}';
  return JSON.stringify(x);
};
const exactKeys = (value, keys) => !!value && typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join('|') === keys.slice().sort().join('|');
function publicKey(pem, pin) {
  if (typeof pem !== 'string' || pem.length > 2048 ||
      !HEX64.test(pin || '')) deny('PINNED_PUBLIC_KEY_REQUIRED');
  let key;
  try {key = createPublicKey(pem);} catch {deny('PUBLIC_KEY_INVALID');}
  if (key.asymmetricKeyType !== 'ed25519') deny('ED25519_ONLY');
  const fingerprint = sha(key.export({type:'spki',format:'der'}));
  if (fingerprint !== pin) deny('SIGNER_PIN_MISMATCH');
  return key;
}
function signatureBytes(raw) {
  if (typeof raw !== 'string' || !BASE64URL_SIG.test(raw))
    deny('SIGNATURE_FORMAT');
  const b = Buffer.from(raw,'base64url');
  if (b.length !== 64 || b.toString('base64url') !== raw)
    deny('SIGNATURE_NONCANONICAL');
  return b;
}
function validateDecision(d) {
  if (!exactKeys(d,decisionKeys) ||
      d.kind !== 'ISSUE1968_OWNER_DEV_DECISION_V1' ||
      d.issue !== S.issue || d.environment !== S.environment ||
      d.action !== S.action || d.baselineSha !== S.baselineSha ||
      d.candidateSha !== S.candidateSha || d.archiveSha256 !== S.archiveSha256 ||
      d.decision !== 'APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY' ||
      !Number.isSafeInteger(d.issuedAtMs) || d.issuedAtMs <= 0 ||
      !HEX64.test(d.otpAttemptSha256||'') ||
      !HEX64.test(d.otpTicketIdSha256||'') ||
      !HEX64.test(d.ownerSubjectSha256||'') ||
      !HEX64.test(d.reviewReceiptSha256||'') ||
      d.rollbackPlanSha256 !== S.rollbackPlanSha256 ||
      !HEX64.test(d.rollbackPlanSha256||''))
    deny('DECISION_SCOPE_OR_DIGEST_INVALID');
}
export function verifyIssue1968SignedDecisionReceipt({
  receipt, signerPublicKeyPem, signerSpkiSha256
} = {}) {
  if (!exactKeys(receipt, receiptKeys) ||
      receipt.kind !== 'ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1')
    deny('RECEIPT_SHAPE');
  validateDecision(receipt.decision);
  const key = publicKey(signerPublicKeyPem,signerSpkiSha256);
  if (receipt.signerSpkiSha256 !== signerSpkiSha256)
    deny('RECEIPT_SIGNER_PIN_MISMATCH');
  const bytes = signatureBytes(receipt.signatureBase64url);
  const signingBytes = Buffer.from(PURPOSE + canonical(receipt.decision),'utf8');
  if (!verifySignature(null,signingBytes,key,bytes))
    deny('SIGNATURE_NOT_VERIFIED');
  return Object.freeze({
    verifiedSignature:true,
    decisionSha256:sha(canonical(receipt.decision)),
    receiptSha256:sha(canonical(receipt)),
    candidateSha:S.candidateSha,
    archiveSha256:S.archiveSha256,
    // Signature is evidence of a decision, not a deployment capability.
    releaseAuthorized:false, workerDispatchAuthorized:false,
    releaseDecision:'NO_GO'
  });
}

export async function recordIssue1968OwnerDecisionOnce({
  owner,sessionToken,csrfVerified,env,review,nowMs,secretBase64url,
  ticket,otp,reserveAttemptOnce,readAttemptOnce,
  signDecision,insertDecisionOnce,readDecisionOnce,
  signerPublicKeyPem
}={}) {
  if (env?.NODE_ENV !== 'development' || env?.APP_ENV !== 'development' ||
      env?.CST_DEV_ISSUE1968_OWNER_OTP_ENABLED !== 'true' ||
      env?.CST_DEV_ISSUE1968_OWNER_DECISION_STAGE_ENABLED !== 'true')
    deny('DEFAULT_OFF');
  if (![signDecision,insertDecisionOnce,readDecisionOnce]
      .every(fn => typeof fn === 'function'))
    deny('SEPARATE_SIGNER_WRITER_AND_READER_REQUIRED');
  const pin = env.CST_DEV_ISSUE1968_OWNER_SIGNER_SPKI_SHA256;
  // Fail before spending an OTP when signer key custody is unconfigured.
  publicKey(signerPublicKeyPem,pin);

  // The token and review are checked by the purpose-specific OTP core.
  // No signing callback is invoked until a real one-time attempt is consumed,
  // OTP is correct and an independent attempt readback has matched.
  const confirmed = await inspectIssue1968OwnerOtpOnce({
    owner,sessionToken,csrfVerified,env,review,nowMs,secretBase64url,
    ticket,otp,reserveAttemptOnce,readAttemptOnce
  });
  if (confirmed?.kind !== 'ISSUE1968_OTP_VALUE_VERIFIED_SOURCE_ONLY' ||
      confirmed.otpCodeVerified !== true ||
      confirmed.independentAttemptReadback !== true ||
      confirmed.ownerApprovalRecorded !== false ||
      confirmed.releaseAuthorized !== false ||
      !HEX64.test(confirmed.otpAttemptSha256 || '') ||
      !HEX64.test(confirmed.otpTicketIdSha256 || '') ||
      !HEX64.test(confirmed.verifiedOwnerSubjectSha256 || ''))
    deny('INDEPENDENT_OTP_VERIFICATION_REQUIRED');

  const decision = Object.freeze({
    kind:'ISSUE1968_OWNER_DEV_DECISION_V1',issue:S.issue,
    environment:S.environment,action:S.action,
    baselineSha:S.baselineSha,candidateSha:S.candidateSha,
    archiveSha256:S.archiveSha256,
    decision:'APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY',
    issuedAtMs:Math.max(nowMs,confirmed.otpVerifiedAtMs),
    otpAttemptSha256:confirmed.otpAttemptSha256,
    otpTicketIdSha256:confirmed.otpTicketIdSha256,
    ownerSubjectSha256:confirmed.verifiedOwnerSubjectSha256,
    reviewReceiptSha256:review.reviewReceiptSha256,
    rollbackPlanSha256:review.rollbackPlanSha256
  });
  validateDecision(decision);
  const signingBytes=Buffer.from(PURPOSE+canonical(decision),'utf8');
  const signResult=await signDecision(Object.freeze({
    kind:'ISSUE1968_DECISION_ED25519_SIGN_REQUEST_V1',
    signingBytes:signingBytes.toString('base64url'),
    decisionSha256:sha(canonical(decision)),
    signerSpkiSha256:pin
  }));
  const receipt=Object.freeze({
    kind:'ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1',
    decision,signerSpkiSha256:pin,
    signatureBase64url:signResult?.signatureBase64url
  });
  const proof=verifyIssue1968SignedDecisionReceipt({
    receipt,signerPublicKeyPem,signerSpkiSha256:pin
  });
  // Writer must provide a CAS/UNIQUE constraint on otp_attempt_sha256.
  const inserted=await insertDecisionOnce(Object.freeze({
    kind:'ISSUE1968_APPEND_ONLY_DEV_DECISION_V1',
    receipt,receiptSha256:proof.receiptSha256,
    otpAttemptSha256:confirmed.otpAttemptSha256
  }));
  if (inserted?.accepted !== true || inserted?.rowCount !== 1 ||
      inserted?.persistedInScopedDevDatabase !== true)
    deny('ATOMIC_APPEND_ONLY_INSERT_REQUIRED');

  const read=await readDecisionOnce(Object.freeze({
    kind:'ISSUE1968_INDEPENDENT_DECISION_READ_REQUEST_V1',
    receiptSha256:proof.receiptSha256,
    otpAttemptSha256:confirmed.otpAttemptSha256
  }));
  if (read?.kind !== 'ISSUE1968_INDEPENDENT_SIGNED_DECISION_READBACK_V1' ||
      read.verifiedDistinctReader !== true ||
      read.persistedInScopedDevDatabase !== true ||
      read.rowCount !== 1 ||
      read.receiptSha256 !== proof.receiptSha256 ||
      canonical(read.receipt) !== canonical(receipt))
    deny('INDEPENDENT_SIGNED_READBACK_REQUIRED');
  // Verify cryptography on what the independent reader actually returned.
  const stored=verifyIssue1968SignedDecisionReceipt({
    receipt:read.receipt,signerPublicKeyPem,signerSpkiSha256:pin
  });
  if (stored.receiptSha256 !== proof.receiptSha256)
    deny('READBACK_DIGEST_MISMATCH');
  return Object.freeze({
    kind:'ISSUE1968_SIGNED_DEV_DECISION_LOCAL_SOURCE_ONLY',
    signedReceiptSha256:stored.receiptSha256,
    appendOnlyRecordStoredAndRead:true,
    // These are synthetic source ports, NOT active DEV Owner authorization.
    ownerApprovalRecorded:false,releaseAuthorized:false,
    workerDispatchAuthorized:false,releaseDecision:'NO_GO',
    nextGate:'REAL_VERIFIED_OWNER_AND_INDEPENDENT_DEV_DB_SIGNER_CUTOVER'
  });
}
