import type { AutonomousBatchWorkerCheckpointRequest, AutonomousBatchWorkerCheckpointResponse } from '@workspace/api-client-react';
import { B00104_BATCH_ID, B00104_JOB_KEY } from './b00104-owner-bridge-link.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const EVIDENCE_FILE = /^C:\\Users\\user\\AppData\\Local\\AI-Core\\b00104-evidence\\[A-Za-z0-9][A-Za-z0-9._-]*\.json$/;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function text(value: unknown, max: number, min = 1): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max && value.trim() === value;
}

export function isB00104FunctionalTarget(hostname: string, batchId: string, jobKey: string): boolean {
  return hostname === 'dev-ai-task.cstlogistic.co.id' && batchId === B00104_BATCH_ID && jobKey === B00104_JOB_KEY;
}

export function canRecordB00104Checkpoint(hostname: string, owner: boolean, batchId: string, jobKey: string, status: string, bridgeJobId: unknown, callbackId: unknown): boolean {
  return isB00104FunctionalTarget(hostname, batchId, jobKey) && owner && ['PENDING', 'RUNNING'].includes(status) &&
    typeof bridgeJobId === 'string' && UUID.test(bridgeJobId) && text(callbackId, 180);
}

// Native values are copied unchanged. This projection is never a worker receipt generator.
export function prepareB00104WorkerCheckpoint(raw: string, context: Pick<AutonomousBatchWorkerCheckpointRequest, 'bridgeJobId' | 'callbackId' | 'expectedUpdatedAt'>) {
  if (!UUID.test(context.bridgeJobId) || !text(context.callbackId, 180) || !Number.isFinite(Date.parse(context.expectedUpdatedAt)))
    throw new Error('Identitas atau versi batch belum tersedia. Muat ulang detail batch.');
  if (!raw.trim() || raw.length > 262144) throw new Error('Tempel laporan JSON asli OpenClaw, maksimal 262.144 karakter.');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('Laporan bukan JSON yang valid. Gunakan keluaran asli OpenClaw.'); }
  const report = record(parsed);
  const result = record(report?.result);
  const meta = record(result?.meta);
  const agentMeta = record(meta?.agentMeta);
  const receipt = record(agentMeta?.terminalReceipt);
  if (report?.status !== 'ok' || typeof report.runId !== 'string' || !UUID.test(report.runId) ||
      receipt?.runId !== report.runId || receipt?.turnId !== report.runId ||
      typeof receipt?.sessionId !== 'string' || !UUID.test(receipt.sessionId) ||
      receipt.terminalDisposition !== 'visible' || receipt.rerouted !== false ||
      !Array.isArray(receipt.successfulToolNames) || receipt.successfulToolNames.length === 0 || receipt.successfulToolNames.length > 20 ||
      !receipt.successfulToolNames.every(name => text(name, 100) && /^[a-z0-9_.:/-]+$/i.test(name)))
    throw new Error('Receipt native OpenClaw belum lengkap atau tidak cocok dengan run ID.');
  if (!Array.isArray(result?.payloads) || result.payloads.length !== 1)
    throw new Error('Laporan harus berisi satu payload JSON checkpoint terstruktur.');
  const payload = record(result.payloads[0]);
  if (!text(payload?.text, 6000)) throw new Error('Payload checkpoint kosong atau terlalu besar.');
  let content: unknown;
  try { content = JSON.parse(payload.text); } catch { throw new Error('Payload worker harus berupa JSON checkpoint terstruktur.'); }
  const checkpoint = record(content);
  if (checkpoint?.kind !== 'B00104_CONTROLLED_CHECKPOINT' || checkpoint.outcome !== 'PARTIAL')
    throw new Error('Laporan ini bukan checkpoint jeda terkontrol B001-04 dengan hasil PARTIAL.');
  if (checkpoint.batchId !== B00104_BATCH_ID || checkpoint.jobKey !== B00104_JOB_KEY ||
      checkpoint.bridgeJobId !== context.bridgeJobId || checkpoint.callbackId !== context.callbackId)
    throw new Error('Identitas pada laporan tidak cocok dengan bridge dan callback B001-04 yang tersimpan.');
  const evidenceFile = record(checkpoint.evidenceFile);
  if (typeof checkpoint.sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(checkpoint.sourceCommit) ||
      !text(checkpoint.completedStep, 500) || !text(checkpoint.remainingStep, 500) ||
      !text(evidenceFile?.path, 260) || !EVIDENCE_FILE.test(evidenceFile.path) ||
      typeof evidenceFile.sha256 !== 'string' || !SHA256.test(evidenceFile.sha256) ||
      !Array.isArray(checkpoint.evidence) || checkpoint.evidence.length < 1 || checkpoint.evidence.length > 5 ||
      !checkpoint.evidence.every(item => text(item, 240)))
    throw new Error('Langkah, commit, atau referensi bukti faktual pada laporan belum lengkap.');
  const fields = ['kind', 'outcome', 'batchId', 'jobKey', 'bridgeJobId', 'callbackId', 'sourceCommit', 'completedStep', 'remainingStep', 'evidenceFile', 'evidence'];
  if (Object.keys(checkpoint).some(key => !fields.includes(key)) || Object.keys(evidenceFile).some(key => !['path', 'sha256'].includes(key)))
    throw new Error('Payload worker memuat field di luar kontrak checkpoint B001-04.');
  const request: AutonomousBatchWorkerCheckpointRequest = {
    ...context,
    workerRun: {
      status: report.status,
      runId: report.runId,
      result: {
        payloads: [{ text: payload.text }],
        meta: { agentMeta: { terminalReceipt: {
          runId: receipt.runId, sessionId: receipt.sessionId, turnId: receipt.turnId,
          terminalDisposition: receipt.terminalDisposition, rerouted: receipt.rerouted,
          successfulToolNames: receipt.successfulToolNames,
        } } },
      },
    },
  };
  return {
    request, runId: report.runId, sessionId: receipt.sessionId,
    completedStep: checkpoint.completedStep, remainingStep: checkpoint.remainingStep,
    sourceCommit: checkpoint.sourceCommit, evidenceFile: { path: evidenceFile.path, sha256: evidenceFile.sha256 },
    evidence: checkpoint.evidence,
  };
}

export function isB00104CheckpointRecorded(payload: unknown, runId: string): payload is AutonomousBatchWorkerCheckpointResponse {
  const response = record(payload);
  return response?.recorded === true && typeof response.duplicate === 'boolean' &&
    response.jobKey === B00104_JOB_KEY && response.status === 'PARTIAL' && response.runId === runId &&
    typeof response.checkpointProofHash === 'string' && SHA256.test(response.checkpointProofHash) &&
    typeof response.evidenceCount === 'number' && Number.isInteger(response.evidenceCount) && response.evidenceCount > 0 &&
    typeof response.updatedAt === 'string' && Number.isFinite(Date.parse(response.updatedAt));
}

export function isB00104FunctionalAcceptance(payload: unknown): boolean {
  const response = record(payload);
  return response?.accepted === true && response.jobKey === B00104_JOB_KEY &&
    response.status === 'PASS' && response.acceptanceKind === 'FUNCTIONAL';
}
