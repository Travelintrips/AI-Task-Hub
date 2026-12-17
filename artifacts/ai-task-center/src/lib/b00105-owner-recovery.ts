import type { B00105AdmissionResponse, B00105FailureCheckpointRequest, B00105FailureCheckpointResponse, B00105FunctionalAcceptanceResponse, AutonomousBatchBridgeLinkRequest, AutonomousBatchBridgeLinkResponse } from '@workspace/api-client-react';

export const B00105_BATCH_ID = 'cca69bba-0582-474b-aec8-1c478afbf09e';
export const B00105_JOB_KEY = 'B001-05';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const SOURCE = 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00105-source\\';
const EVIDENCE = 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00105-evidence\\';
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value;
}
export function isB00105Target(hostname: string, batchId: string, jobKey: string): boolean {
  return hostname === 'dev-ai-task.cstlogistic.co.id' && batchId === B00105_BATCH_ID && jobKey === B00105_JOB_KEY;
}
export function parseB00105Admission(value: unknown): B00105AdmissionResponse {
  const response = record(value);
  if (response?.enabled === false && response.proposal === true && response.admissionId === null)
    return { enabled: false, proposal: true, admissionId: null };
  if (response?.enabled === true && response.proposal === false && text(response.admissionId, 120) && /^[a-z0-9][a-z0-9._:-]{2,119}$/i.test(response.admissionId))
    return { enabled: true, proposal: false, admissionId: response.admissionId };
  throw new Error('Status admission B001-05 belum terkonfirmasi. Muat ulang sebelum melanjutkan.');
}
export type B00105OwnerContext = {
  hostname: string; owner: boolean; batchId: string; jobKey: string; status: string;
  bridgeJobId: string | null; callbackId: string | null; updatedAt: string;
};
export function canUseB00105Action(context: B00105OwnerContext, admission: unknown, action: 'checkpoint' | 'accept'): boolean {
  let admitted: B00105AdmissionResponse;
  try { admitted = parseB00105Admission(admission); } catch { return false; }
  return admitted.enabled && context.owner && isB00105Target(context.hostname, context.batchId, context.jobKey) &&
    typeof context.bridgeJobId === 'string' && UUID.test(context.bridgeJobId) && text(context.callbackId, 180) &&
    Number.isFinite(Date.parse(context.updatedAt)) &&
    (action === 'checkpoint' ? ['PENDING', 'RUNNING'].includes(context.status) : context.status === 'FAILED');
}
export function b00105ReviewKey(raw: string, failureReceiptId: string, context: B00105OwnerContext, admissionId: string | null): string {
  return JSON.stringify([raw, failureReceiptId, context.hostname, context.owner, context.batchId, context.jobKey, context.status,
    context.bridgeJobId, context.callbackId, context.updatedAt, admissionId]);
}
export function isB00105ReviewConfirmed(confirmed: string | null, current: string, preview: string | null): boolean {
  return confirmed !== null && confirmed === current && preview === current;
}

// Copy a bounded projection of actual native output unchanged. No run ID, outcome or receipt is generated here.
export async function prepareB00105FailureCheckpoint(raw: string, context: Pick<B00105FailureCheckpointRequest, 'bridgeJobId' | 'callbackId' | 'expectedUpdatedAt' | 'failureReceiptId'>) {
  if (!UUID.test(context.bridgeJobId) || !UUID.test(context.failureReceiptId) || !text(context.callbackId, 180) ||
      !Number.isFinite(Date.parse(context.expectedUpdatedAt)))
    throw new Error('Identitas bridge, receipt kegagalan, atau versi batch belum valid. Muat ulang dan periksa receipt resmi.');
  if (!raw.trim() || raw.length > 262144) throw new Error('Tempel laporan JSON asli OpenClaw, maksimal 262.144 karakter.');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('Laporan bukan JSON asli OpenClaw yang valid.'); }
  const native = record(parsed), result = record(native?.result), meta = record(result?.meta), agent = record(meta?.agentMeta), receipt = record(agent?.terminalReceipt);
  if (native?.status !== 'ok' || typeof native.runId !== 'string' || !UUID.test(native.runId) ||
      receipt?.runId !== native.runId || receipt?.turnId !== native.runId ||
      typeof receipt?.sessionId !== 'string' || !UUID.test(receipt.sessionId) ||
      receipt.terminalDisposition !== 'visible' || receipt.rerouted !== false ||
      !Array.isArray(receipt.successfulToolNames) || receipt.successfulToolNames.length < 1 || receipt.successfulToolNames.length > 20 ||
      !receipt.successfulToolNames.every(name => text(name, 100) && /^[a-z0-9_.:/-]+$/i.test(name)))
    throw new Error('Receipt native OpenClaw belum lengkap atau tidak cocok dengan run ID.');
  if (!Array.isArray(result?.payloads) || result.payloads.length !== 1) throw new Error('Laporan harus memuat satu payload FAILED terstruktur.');
  const payload = record(result.payloads[0]);
  if (!text(payload?.text, 6000)) throw new Error('Payload FAILED kosong atau melebihi batas kontrak.');
  let content: unknown;
  try { content = JSON.parse(payload.text); } catch { throw new Error('Payload worker harus berupa JSON FAILED terstruktur.'); }
  const failureReport = record(content), failure = record(failureReport?.failure), command = record(failureReport?.command), file = record(failureReport?.evidenceFile);
  if (failureReport?.kind !== 'B00105_FAILED_CHECKPOINT' || failureReport.outcome !== 'FAILED' ||
      failureReport.scenarioId !== 'B00105_TRANSIENT_EXIT75_V1' ||
      failureReport.batchId !== B00105_BATCH_ID || failureReport.jobKey !== B00105_JOB_KEY ||
      failureReport.bridgeJobId !== context.bridgeJobId || failureReport.callbackId !== context.callbackId ||
      failureReport.operationId !== context.bridgeJobId)
    throw new Error('Laporan harus cocok dengan skenario terkontrol, bridge asli, dan callback B001-05 yang tersimpan.');
  if (failure?.classification !== 'TRANSIENT' || failure.code !== 'CONTROLLED_TRANSIENT_EXIT75' || failure.exitCode !== 75)
    throw new Error('Hanya kegagalan terkontrol TRANSIENT dengan exit 75 yang sesuai proposal ini.');
  if (typeof failureReport.sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(failureReport.sourceCommit) ||
      !text(failureReport.completedStep, 500) || !text(failureReport.remainingStep, 500) ||
      file?.path !== EVIDENCE + context.bridgeJobId + '.attempt1.json' || typeof file.sha256 !== 'string' || !SHA256.test(file.sha256) ||
      !Array.isArray(failureReport.evidence) || failureReport.evidence.length < 1 || failureReport.evidence.length > 5 ||
      !failureReport.evidence.every(item => text(item, 240)))
    throw new Error('Langkah, commit, atau file bukti kegagalan faktual belum lengkap.');
  if (!text(command?.executable, 260) || !/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(command.executable) ||
      command.cwd !== SOURCE + failureReport.sourceCommit || !Array.isArray(command.args) ||
      command.args.length !== 3 || command.args[0] !== 'scripts/dev/b00105-controlled-recovery-probe.mjs' ||
      command.args[1] !== context.bridgeJobId || command.args[2] !== failureReport.sourceCommit ||
      typeof failureReport.commandHash !== 'string' || !SHA256.test(failureReport.commandHash))
    throw new Error('Perintah harus sama dengan probe terkontrol pada snapshot sumber yang tercatat.');
  const fields = ['kind', 'outcome', 'scenarioId', 'batchId', 'jobKey', 'bridgeJobId', 'callbackId', 'operationId', 'sourceCommit',
    'completedStep', 'remainingStep', 'command', 'commandHash', 'failure', 'evidenceFile', 'evidence'];
  if (Object.keys(failureReport).some(key => !fields.includes(key)) ||
      Object.keys(failure).some(key => !['classification', 'code', 'exitCode'].includes(key)) ||
      Object.keys(command).some(key => !['executable', 'args', 'cwd'].includes(key)) ||
      Object.keys(file).some(key => !['path', 'sha256'].includes(key)))
    throw new Error('Payload worker memuat field di luar kontrak kegagalan B001-05.');
  const canonicalCommand = JSON.stringify({ args: command.args, cwd: command.cwd, executable: command.executable });
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalCommand));
  const measuredHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (measuredHash !== failureReport.commandHash) throw new Error('Hash perintah tidak cocok dengan perintah asli pada laporan.');
  const request: B00105FailureCheckpointRequest = { ...context, workerRun: {
    status: native.status, runId: native.runId, result: {
      payloads: [{ text: payload.text }], meta: { agentMeta: { terminalReceipt: {
        runId: receipt.runId, sessionId: receipt.sessionId, turnId: receipt.turnId, terminalDisposition: receipt.terminalDisposition,
        rerouted: receipt.rerouted, successfulToolNames: receipt.successfulToolNames,
      } } },
    },
  } };
  return { request, runId: native.runId, sessionId: receipt.sessionId, completedStep: failureReport.completedStep,
    remainingStep: failureReport.remainingStep, sourceCommit: failureReport.sourceCommit, command: { executable: command.executable, args: command.args as string[], cwd: command.cwd },
    commandHash: failureReport.commandHash, evidenceFile: { path: file.path, sha256: file.sha256 }, evidence: failureReport.evidence };
}
export function isB00105CheckpointRecorded(value: unknown, runId: string, admissionId: string): value is B00105FailureCheckpointResponse {
  const r = record(value);
  return r?.recorded === true && typeof r.duplicate === 'boolean' && r.jobKey === B00105_JOB_KEY && r.status === 'FAILED' &&
    r.runId === runId && r.admissionId === admissionId && typeof r.failureProofHash === 'string' && SHA256.test(r.failureProofHash) &&
    typeof r.evidenceCount === 'number' && Number.isInteger(r.evidenceCount) && r.evidenceCount > 0 &&
    typeof r.updatedAt === 'string' && Number.isFinite(Date.parse(r.updatedAt));
}
export function isB00105FunctionalAcceptance(value: unknown): value is B00105FunctionalAcceptanceResponse {
  const r = record(value);
  return r?.accepted === true && typeof r.alreadyAccepted === 'boolean' && r.jobKey === B00105_JOB_KEY && r.status === 'PASS' && r.acceptanceKind === 'FUNCTIONAL';
}

export function canLinkB00105Bridge(context: B00105OwnerContext, admission: unknown): boolean {
  let admitted: B00105AdmissionResponse;
  try { admitted = parseB00105Admission(admission); } catch { return false; }
  return admitted.enabled && context.owner && isB00105Target(context.hostname, context.batchId, context.jobKey) &&
    context.status === 'PENDING' && context.bridgeJobId === null && context.callbackId === null;
}
export function prepareB00105BridgeLink(raw: string, admissionId: string) {
  if (!raw.trim() || raw.length > 32768) throw new Error('Tempel keluaran registrasi producer resmi, maksimal 32.768 karakter.');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('Keluaran registrasi producer harus berupa JSON asli.'); }
  const wrapper = record(parsed), receipt = record(wrapper?.registrationReceipt), job = record(receipt?.task), plan = record(wrapper?.plan);
  if (wrapper?.stage !== 'REGISTERED' || receipt?.accepted !== true || typeof receipt.created !== 'boolean' ||
      typeof job?.id !== 'string' || !UUID.test(job.id) || job.source !== 'OPENCLAW' ||
      job.external_id !== 'batch:' + B00105_BATCH_ID + ':job:' + B00105_JOB_KEY || job.status !== 'QUEUED')
    throw new Error('Receipt registrasi harus menunjukkan bridge OPENCLAW asli B001-05 berstatus QUEUED.');
  if (plan?.kind !== 'B00105_INITIAL_PLAN' || plan.batchId !== B00105_BATCH_ID || plan.jobKey !== B00105_JOB_KEY ||
      plan.bridgeJobId !== job.id || plan.callbackId !== 'b00105-owner-' + job.id || plan.admissionId !== admissionId ||
      typeof plan.sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(plan.sourceCommit))
    throw new Error('UUID bridge, callback, commit, atau admission pada rencana registrasi tidak cocok.');
  const request: AutonomousBatchBridgeLinkRequest = { bridgeJobId: job.id, callbackId: plan.callbackId };
  return { request, sourceCommit: plan.sourceCommit, admissionId, created: receipt.created };
}
export function isB00105BridgeLinked(value: unknown, request: AutonomousBatchBridgeLinkRequest): value is AutonomousBatchBridgeLinkResponse {
  const result = record(value), job = record(result?.job);
  return result?.linked === true && job?.job_key === B00105_JOB_KEY &&
    job.bridge_job_id === request.bridgeJobId;
}
// The existing link response omits callback. Only batch readback confirms the stored correlation.
export function isB00105StoredLinkConfirmed(context: B00105OwnerContext, request: AutonomousBatchBridgeLinkRequest): boolean {
  return context.batchId === B00105_BATCH_ID && context.jobKey === B00105_JOB_KEY &&
    context.bridgeJobId === request.bridgeJobId && context.callbackId === request.callbackId;
}
