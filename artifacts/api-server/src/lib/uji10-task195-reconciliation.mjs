// DEV-only candidate: proof validation for an already completed OpenClaw run.
// This module does not dispatch, sign, write a ledger, or authorize production.
import { createHash, createPublicKey, verify } from 'node:crypto';

export const SCOPE = Object.freeze({
  environment: 'CST-DEV',
  companyId: 'default',
  taskId: 195,
  taskNumber: 'WA-2612-4116',
  checkpoint: 'TEST-195-BETA',
  result: 'UJI10-195-SYNTHETIC-15',
});

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sha256 = /^[0-9a-f]{64}$/;
const maxAgeMs = 5 * 60_000;
const digest = value => createHash('sha256').update(value).digest('hex');
const refuse = reason => { throw new Error(reason); };
const isoTime = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))
    refuse('INVALID_TIME');
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== value) refuse('INVALID_TIME');
  return parsed;
};

function exactKeys(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).length !== keys.length ||
    keys.some(key => !Object.hasOwn(value, key))) refuse('INVALID_PROOF_SHAPE');
}

function keyMaterial(pem) {
  try {
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') refuse('TRUST_KEY_INVALID');
    return { key, fingerprint: digest(key.export({ type: 'spki', format: 'der' })) };
  } catch { refuse('TRUST_KEY_INVALID'); }
}

// Trust is passed exclusively by the server from its own scoped configuration.
// Never pass request-supplied public keys, environment, identity or ledger state.
export function verifyTrustConfiguration(trust) {
  if (trust?.environment !== 'CST-DEV' || trust?.enabled !== true ||
      trust?.companyId !== SCOPE.companyId || trust?.taskId !== SCOPE.taskId) refuse('DEV_SCOPE_DENIED');
  if (!uuid.test(trust.sessionId ?? '') ||
      typeof trust.runId !== 'string' || !/^uji10-195-[a-z0-9-]{1,100}$/.test(trust.runId) ||
      !sha256.test(trust.resultSha256 ?? '') || !sha256.test(trust.sourceLogSha256 ?? ''))
    refuse('TRUST_SCOPE_NOT_PINNED');
  const scope = { ...SCOPE, sessionId: trust.sessionId, runId: trust.runId,
    resultSha256: trust.resultSha256, sourceLogSha256: trust.sourceLogSha256 };
  const source = keyMaterial(trust.sourcePublicKey);
  const receiver = keyMaterial(trust.receiverPublicKey);
  if (source.fingerprint !== trust.sourceFingerprint ||
      receiver.fingerprint !== trust.receiverFingerprint ||
      source.fingerprint === receiver.fingerprint) refuse('TRUST_CUSTODY_DENIED');
  return { source, receiver, scope };
}

function context(trust, ledger, now) {
  const {source,receiver,scope}=verifyTrustConfiguration(trust);
  if (!Number.isFinite(now)) refuse('INVALID_TIME');
  if (!ledger || ledger.environment !== SCOPE.environment ||
      ledger.companyId !== SCOPE.companyId || ledger.taskId !== SCOPE.taskId ||
      ledger.taskNumber !== SCOPE.taskNumber || ledger.runId !== scope.runId ||
      ledger.sessionId !== scope.sessionId ||
      !uuid.test(ledger.bindingId ?? '') || !sha256.test(ledger.nonce ?? '') ||
      ledger.dispatched !== false || ledger.originalExecutionId !== null)
    refuse('LEDGER_BINDING_DENIED');
  const issued = isoTime(ledger.challengeIssuedAt);
  const expires = isoTime(ledger.challengeExpiresAt);
  if (issued > now || expires <= now || expires <= issued || expires - issued > maxAgeMs)
    refuse('CHALLENGE_EXPIRED');
  if (ledger.status !== 'RECONCILIATION_PENDING' && ledger.status !== 'WAITING_FOR_ACK')
    refuse('LEDGER_STATE_DENIED');
  return { source, receiver, issued, expires, scope };
}

const scopeFields = [...Object.keys(SCOPE), 'sessionId', 'runId', 'resultSha256', 'sourceLogSha256'];
const sourceFields = ['kind', ...scopeFields, 'bindingId', 'nonce', 'observedAt',
  'requestCount', 'assistantResultCount', 'hasActiveRun', 'provenance', 'signedAt'];
const receiverFields = ['kind', ...scopeFields, 'bindingId', 'nonce', 'sourceProofSha256',
  'resultReceiptId', 'verifiedAt', 'dispatched', 'verification'];

function validateScope(payload, ledger, scope) {
  for (const k of scopeFields) if (payload[k] !== scope[k]) refuse('PROOF_SCOPE_MISMATCH');
  if (payload.bindingId !== ledger.bindingId || payload.nonce !== ledger.nonce)
    refuse('PROOF_BINDING_MISMATCH');
}
function bytes(payload, fields) {
  exactKeys(payload, fields);
  // A fixed, ordered JSON array makes the representation unambiguous.
  return Buffer.from(JSON.stringify(fields.map(key => [key, payload[key]])), 'utf8');
}
export const sourceSigningBytes = payload => bytes(payload, sourceFields);
export const receiverSigningBytes = payload => bytes(payload, receiverFields);

function signedEnvelope(envelope, signingBytes, key) {
  exactKeys(envelope, ['payload', 'signature']);
  const data = signingBytes(envelope.payload);
  if (typeof envelope.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(envelope.signature))
    refuse('SIGNATURE_REQUIRED');
  const signature = Buffer.from(envelope.signature, 'base64url');
  if (signature.length !== 64 || signature.toString('base64url') !== envelope.signature ||
      !verify(null, data, key, signature)) refuse('SIGNATURE_INVALID');
  return digest(Buffer.concat([data, signature]));
}

// Authenticate source before any database lock; the durable challenge and
// full record are still validated again inside the transaction.
export function verifySourceSignatureAdmission(trust, sourceProof) {
  const { source, scope } = verifyTrustConfiguration(trust);
  signedEnvelope(sourceProof, sourceSigningBytes, source.key);
  const payload=sourceProof.payload;
  for(const k of scopeFields) if(payload[k]!==scope[k]) refuse('PROOF_SCOPE_MISMATCH');
  if(payload.kind!=='UJI10_OPENCLAW_AUTHENTICATED_HISTORY_V1') refuse('SOURCE_EVIDENCE_DENIED');
  return true;
}
function validateSource({ trust, ledger, sourceProof, now }) {
  const ctx = context(trust, ledger, now);
  const proofHash = signedEnvelope(sourceProof, sourceSigningBytes, ctx.source.key);
  const p = sourceProof.payload;
  validateScope(p, ledger, ctx.scope);
  if (p.kind !== 'UJI10_OPENCLAW_AUTHENTICATED_HISTORY_V1' ||
      p.provenance !== 'AUTHENTICATED_GATEWAY_READBACK' ||
      p.requestCount !== 1 || p.assistantResultCount !== 1 || p.hasActiveRun !== false)
    refuse('SOURCE_EVIDENCE_DENIED');
  const observed = isoTime(p.observedAt), signed = isoTime(p.signedAt);
  if (observed < ctx.issued || signed < observed || signed > now || signed >= ctx.expires)
    refuse('SOURCE_STALE');
  return { ctx, proofHash };
}

// The caller must atomically persist this exact hash and a unique resultReceiptId,
// under a locked task/binding row, using an authenticated source endpoint.
export function verifyRecoveredSource({ trust, ledger, sourceProof, now = Date.now() }) {
  if (ledger?.status !== 'RECONCILIATION_PENDING' ||
      ledger.sourceProofSha256 !== null || ledger.resultReceiptId !== null)
    refuse('SOURCE_ALREADY_RECORDED');
  const { proofHash } = validateSource({ trust, ledger, sourceProof, now });
  return Object.freeze({ nextStatus: 'WAITING_FOR_ACK', sourceProofSha256: proofHash,
    result: SCOPE.result, finalAckVerified: false, dispatched: false });
}

// The caller must atomically consume the challenge and persist an ACK receipt
// under the locked binding row. This return is NOT a durable final ACK.
export function verifyRecoveredReceiver({ trust, ledger, sourceProof, receiverProof, now = Date.now() }) {
  if (ledger?.status !== 'WAITING_FOR_ACK' ||
      !uuid.test(ledger.resultReceiptId ?? '') || !sha256.test(ledger.sourceProofSha256 ?? '') ||
      ledger.ackReceiptId !== null)
    refuse('RECEIVER_STATE_DENIED');
  const { ctx, proofHash } = validateSource({ trust, ledger, sourceProof, now });
  if (proofHash !== ledger.sourceProofSha256) refuse('SOURCE_RECEIPT_MISMATCH');
  const receiverHash = signedEnvelope(receiverProof, receiverSigningBytes, ctx.receiver.key);
  const p = receiverProof.payload;
  validateScope(p, ledger, ctx.scope);
  if (p.kind !== 'UJI10_INDEPENDENT_RECEIVER_READBACK_V1' ||
      p.verification !== 'PERSISTED_RESULT_AND_SOURCE_MATCH' ||
      p.dispatched !== false || p.sourceProofSha256 !== proofHash ||
      p.resultReceiptId !== ledger.resultReceiptId) refuse('RECEIVER_EVIDENCE_DENIED');
  const verified = isoTime(p.verifiedAt);
  const persisted = isoTime(ledger.resultPersistedAt);
  if (persisted < isoTime(sourceProof.payload.signedAt) || verified < persisted ||
      verified > now || verified >= ctx.expires) refuse('RECEIVER_STALE');
  return Object.freeze({ eligibleForAtomicAck: true, receiverProofSha256: receiverHash,
    finalAckVerified: false, dispatched: false });
}

// Receiver process calls this on the actual readback, before it signs.
// Verification is independent from the producer and does not mint an ACK.
export function verifyPersistedSourceForReceiver({trust,ledger,sourceProof,now=Date.now()}) {
  if (ledger?.status !== 'WAITING_FOR_ACK' || !uuid.test(ledger.resultReceiptId ?? '') ||
      !sha256.test(ledger.sourceProofSha256 ?? '') || ledger.ackReceiptId !== null)
    refuse('RECEIVER_STATE_DENIED');
  const {proofHash}=validateSource({trust,ledger,sourceProof,now});
  if(proofHash!==ledger.sourceProofSha256) refuse('SOURCE_RECEIPT_MISMATCH');
  if(isoTime(ledger.resultPersistedAt)<isoTime(sourceProof.payload.signedAt) ||
     isoTime(ledger.resultPersistedAt)>now) refuse('SOURCE_PERSISTENCE_TIME_DENIED');
  return Object.freeze({verified:true,sourceProofSha256:proofHash,resultReceiptId:ledger.resultReceiptId});
}
