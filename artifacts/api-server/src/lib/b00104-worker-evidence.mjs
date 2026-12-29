import { createHash } from 'node:crypto';

// This proof binds Owner-observed native output to persisted bridge receipts.
// It does not authenticate OpenClaw by itself: independent receiver verification remains required.
export const B00104_BATCH_ID = 'cca69bba-0582-474b-aec8-1c478afbf09e';
export const B00104_JOB_KEY = 'B001-04';
export const B00104_NORMAL_WORKER = 'gpt02-dev';
export const B00104_RECOVERY_WORKER = 'gpt02-dev-recovery';
export const B00104_EVIDENCE_DIRECTORY = 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00104-evidence\\';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const fail = code => { throw Error(code); };
const nonempty = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value;
export const isB00104 = (batchId, jobKey) => batchId === B00104_BATCH_ID && jobKey === B00104_JOB_KEY;
export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
export const evidenceHash = value => createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
export function projectNativeWorkerRun(value) {
  const r = value?.result?.meta?.agentMeta?.terminalReceipt;
  if (value?.status !== 'ok' || !UUID.test(value?.runId ?? '') || r?.runId !== value.runId || r?.turnId !== value.runId ||
      !UUID.test(r?.sessionId ?? '') || r?.terminalDisposition !== 'visible' || r?.rerouted !== false ||
      !Array.isArray(r?.successfulToolNames) || r.successfulToolNames.length < 1 || r.successfulToolNames.length > 20 ||
      r.successfulToolNames.some(name => !nonempty(name, 100) || !/^[a-z0-9_.:/-]+$/i.test(name)) ||
      !Array.isArray(value?.result?.payloads) || value.result.payloads.length !== 1 ||
      !nonempty(value.result.payloads[0]?.text, 6000)) fail('B00104_NATIVE_WORKER_RECEIPT_REQUIRED');
  return { status:'ok', runId:value.runId, result:{payloads:[{text:value.result.payloads[0].text}],meta:{agentMeta:{terminalReceipt:{
    runId:r.runId,sessionId:r.sessionId,turnId:r.turnId,terminalDisposition:'visible',rerouted:false,successfulToolNames:[...r.successfulToolNames]
  }}}}};
}
function parsePayload(run) {
  let payload;
  try { payload = JSON.parse(run.result.payloads[0].text); } catch { fail('B00104_STRUCTURED_WORKER_OUTPUT_REQUIRED'); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('B00104_STRUCTURED_WORKER_OUTPUT_REQUIRED');
  return payload;
}
function fileEvidence(value) {
  if (!value || typeof value.path !== 'string' || value.path.length > 260 || !value.path.startsWith(B00104_EVIDENCE_DIRECTORY) ||
      !/^[a-z0-9][a-z0-9_.-]*\.json$/i.test(value.path.slice(B00104_EVIDENCE_DIRECTORY.length)) || !SHA.test(value.sha256 ?? ''))
    fail('B00104_FILE_EVIDENCE_REQUIRED');
  return {path:value.path,sha256:value.sha256};
}
function assertScope(value, expected) {
  if (!isB00104(value.batchId, value.jobKey) || value.batchId !== expected.batchId || value.jobKey !== expected.jobKey ||
      !UUID.test(value.bridgeJobId ?? '') || value.bridgeJobId !== expected.bridgeJobId ||
      !nonempty(value.callbackId, 180) || value.callbackId !== expected.callbackId) fail('B00104_WORKER_CORRELATION_MISMATCH');
}
export function parseControlledCheckpoint(value, expected) {
  const workerRun = projectNativeWorkerRun(value), report = parsePayload(workerRun);
  assertScope(report, expected);
  if (report.kind !== 'B00104_CONTROLLED_CHECKPOINT' || report.outcome !== 'PARTIAL' || !COMMIT.test(report.sourceCommit ?? '') ||
      !nonempty(report.completedStep, 500) || !nonempty(report.remainingStep, 500) ||
      !Array.isArray(report.evidence) || report.evidence.length < 1 || report.evidence.length > 5 ||
      report.evidence.some(item => !nonempty(item, 240))) fail('B00104_CONTROLLED_CHECKPOINT_EVIDENCE_REQUIRED');
  fileEvidence(report.evidenceFile);
  const allowed = ['kind','outcome','batchId','jobKey','bridgeJobId','callbackId','sourceCommit','completedStep','remainingStep','evidenceFile','evidence'];
  if (Object.keys(report).some(key => !allowed.includes(key)) || Object.keys(report.evidenceFile).some(key => !['path','sha256'].includes(key)))
    fail('B00104_UNEXPECTED_WORKER_FIELDS');
  return {workerRun,report};
}
export function checkpointInputHash(workerRun, scope) { return evidenceHash({scope,workerRun}); }
export function makeCheckpointProof({workerRun,scope,normalClaim,previousCheckpoint,recordedAt}) {
  const parsed = parseControlledCheckpoint(workerRun, scope);
  if (!UUID.test(normalClaim?.receiptId ?? '') || normalClaim?.owner !== B00104_NORMAL_WORKER ||
      !Number.isFinite(Date.parse(normalClaim?.receivedAt)) || !Number.isFinite(Date.parse(recordedAt))) fail('B00104_NORMAL_CLAIM_PROOF_REQUIRED');
  const proof = {kind:'B00104_CHECKPOINT_PROOF',version:1,...scope,
    inputHash:checkpointInputHash(parsed.workerRun, scope),normalClaim,
    workerRun:parsed.workerRun,previousCheckpoint:typeof previousCheckpoint === 'string' ? previousCheckpoint : null,recordedAt};
  return {...proof,checkpointProofHash:evidenceHash(proof)};
}
export function readCheckpointProof(evidence, scope) {
  if (!Array.isArray(evidence)) fail('B00104_CHECKPOINT_PROOF_REQUIRED');
  const candidates = evidence.flatMap(item => {
    if (typeof item !== 'string') return [];
    try { const parsed = JSON.parse(item); return parsed?.kind === 'B00104_CHECKPOINT_PROOF' ? [parsed] : []; } catch { return []; }
  });
  if (candidates.length !== 1) fail('B00104_CHECKPOINT_PROOF_REQUIRED');
  const proof = candidates[0], {checkpointProofHash,...unsigned} = proof;
  assertScope(proof, scope);
  if (proof.version !== 1 || !SHA.test(checkpointProofHash ?? '') || evidenceHash(unsigned) !== checkpointProofHash ||
      proof.normalClaim?.owner !== B00104_NORMAL_WORKER || !UUID.test(proof.normalClaim?.receiptId ?? '') ||
      !Number.isFinite(Date.parse(proof.normalClaim?.receivedAt)) || !Number.isFinite(Date.parse(proof.recordedAt)))
    fail('B00104_CHECKPOINT_PROOF_INVALID');
  const parsed = parseControlledCheckpoint(proof.workerRun, scope);
  if (proof.inputHash !== checkpointInputHash(parsed.workerRun, scope)) fail('B00104_CHECKPOINT_PROOF_INVALID');
  return {...proof,report:parsed.report};
}
function validateFunctionalFields(result, proof) {
  if (result?.kind !== 'B00104_FUNCTIONAL_RESULT' || result.outcome !== 'PASS' ||
      result.checkpointProofHash !== proof.checkpointProofHash || result.initialSourceCommit !== proof.report.sourceCommit ||
      !COMMIT.test(result.sourceCommit ?? '') || !nonempty(result.completedStep, 300) ||
      result.checks?.checkpointRead !== true || result.checks?.priorEvidenceSha256 !== proof.report.evidenceFile.sha256 ||
      result.checks?.continuationExitCode !== 0 || result.checks?.failedTests !== 0 ||
      !Number.isInteger(result.checks?.passedTests) || result.checks.passedTests < 1 || result.checks.passedTests > 10000)
    fail('B00104_FUNCTIONAL_EVIDENCE_REQUIRED');
  fileEvidence(result.evidenceFile);
  if (result.evidenceFile.path === proof.report.evidenceFile.path) fail('B00104_PHASE_EVIDENCE_MUST_BE_DISTINCT');
}
export function parseFunctionalWorkerRun(value, proof, scope) {
  const workerRun = projectNativeWorkerRun(value), result = parsePayload(workerRun);
  assertScope(result, scope);
  validateFunctionalFields(result, proof);
  if (workerRun.runId === proof.workerRun.runId) fail('B00104_DISTINCT_RESUME_RUN_REQUIRED');
  return {workerRun,result};
}
export function buildFunctionalSummary({workerRun,result,proof,nativeReceiptFile}) {
  const r = workerRun.result.meta.agentMeta.terminalReceipt;
  const summary = {kind:'B00104_FUNCTIONAL_RESULT',outcome:'PASS',workerId:B00104_RECOVERY_WORKER,
    runId:workerRun.runId,sessionId:r.sessionId,terminalReceiptHash:evidenceHash(r),
    checkpointProofHash:proof.checkpointProofHash,initialSourceCommit:result.initialSourceCommit,sourceCommit:result.sourceCommit,
    completedStep:result.completedStep,checks:result.checks,evidenceFile:fileEvidence(result.evidenceFile),
    nativeReceiptFile:fileEvidence(nativeReceiptFile)};
  const text = JSON.stringify(summary);
  if (text.length > 2000) fail('B00104_WORKER_EVIDENCE_EXCEEDS_RECEIPT_LIMIT');
  validateFunctionalSummary(text, proof);
  return text;
}
export function validateFunctionalSummary(text, proof) {
  let result;
  try { result = JSON.parse(text); } catch { fail('B00104_FUNCTIONAL_EVIDENCE_REQUIRED'); }
  validateFunctionalFields(result, proof);
  if (text.length > 2000 || result.workerId !== B00104_RECOVERY_WORKER || !UUID.test(result.runId ?? '') ||
      !UUID.test(result.sessionId ?? '') || result.runId === proof.workerRun.runId || !SHA.test(result.terminalReceiptHash ?? ''))
    fail('B00104_FUNCTIONAL_RUN_PROOF_REQUIRED');
  const native = fileEvidence(result.nativeReceiptFile);
  if (native.path !== B00104_EVIDENCE_DIRECTORY + result.runId + '.receipt.json' ||
      native.path === result.evidenceFile.path) fail('B00104_NATIVE_RECEIPT_FILE_REQUIRED');
  return result;
}
