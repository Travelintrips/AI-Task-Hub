import type {
  B00106AdmissionResponse, B00106Configuration, B00106FunctionalAcceptanceResponse,
  AutonomousBatchBridgeLinkRequest, AutonomousBatchBridgeLinkResponse,
} from '@workspace/api-client-react';

export const B00106_BATCH_ID = 'cca69bba-0582-474b-aec8-1c478afbf09e';
export const B00106_JOB_KEY = 'B001-06';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const EXTERNAL_ID = 'batch:' + B00106_BATCH_ID + ':job:' + B00106_JOB_KEY;
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown, maximum: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= maximum && value.trim() === value;
const validDate = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));

export type B00106OwnerContext = {
  hostname: string; owner: boolean; batchId: string; jobKey: string; status: string;
  bridgeJobId: string | null; callbackId: string | null; updatedAt: string; checkpoint: string | null;
};
export type B00106OwnerReview = { context: B00106OwnerContext; admission: unknown };

export function isB00106Job(batchId: string, jobKey: string): boolean {
  return batchId.toLowerCase() === B00106_BATCH_ID && jobKey === B00106_JOB_KEY;
}
export function isB00106Target(hostname: string, batchId: string, jobKey: string): boolean {
  return hostname === 'dev-ai-task.cstlogistic.co.id' && isB00106Job(batchId, jobKey);
}
function parseConfiguration(value: unknown): B00106Configuration {
  const c = record(value);
  if (!c || !text(c.releaseId, 120) || !/^[a-z0-9._:-]+$/i.test(c.releaseId) ||
      typeof c.sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(c.sourceCommit) || c.provider !== 'openai' ||
      !text(c.model, 100) || !/^[a-z0-9._:-]+$/i.test(c.model) || /codex/i.test(c.model) ||
      !text(c.node, 260) || !/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(c.node))
    throw new Error('Konfigurasi OpenAI B001-06 belum terkonfirmasi. Muat ulang kesiapan.');
  return { releaseId: c.releaseId, sourceCommit: c.sourceCommit, provider: 'openai', model: c.model, node: c.node };
}
export function parseB00106Admission(value: unknown): B00106AdmissionResponse {
  const r = record(value);
  if (r?.enabled === false && r.proposal === true && r.predecessorReady === false && r.config === null)
    return { enabled: false, proposal: true, predecessorReady: false, config: null };
  if (r?.proposal === false && typeof r.enabled === 'boolean' && r.predecessorReady === r.enabled)
    return { enabled: r.enabled, proposal: false, predecessorReady: r.enabled, config: parseConfiguration(r.config) };
  throw new Error('Kesiapan B001-06 belum terkonfirmasi. Muat ulang sebelum melanjutkan.');
}
export function b00106ReviewKey(review: B00106OwnerReview): string {
  const c = review.context, a = parseB00106Admission(review.admission);
  return JSON.stringify([c.hostname, c.owner, c.batchId.toLowerCase(), c.jobKey, c.status, c.bridgeJobId, c.callbackId,
    c.updatedAt, c.checkpoint, a.enabled, a.proposal, a.predecessorReady, a.config]);
}
function eligible(context: B00106OwnerContext, admission: unknown): boolean {
  try {
    return context.owner && isB00106Target(context.hostname, context.batchId, context.jobKey) &&
      validDate(context.updatedAt) && parseB00106Admission(admission).enabled;
  } catch { return false; }
}
export function canLinkB00106Bridge(context: B00106OwnerContext, admission: unknown): boolean {
  return eligible(context, admission) && context.status === 'PENDING' && context.bridgeJobId === null && context.callbackId === null;
}
export function canAcceptB00106Solution(context: B00106OwnerContext, admission: unknown): boolean {
  return eligible(context, admission) && context.status === 'FAILED' && typeof context.bridgeJobId === 'string' &&
    UUID.test(context.bridgeJobId) && context.callbackId === 'b00106-owner-' + context.bridgeJobId &&
    typeof context.checkpoint === 'string' && context.checkpoint.startsWith('EXECUTION_VERIFIED_B00106 ');
}
export function readB00106OwnerContext(payload: unknown, current: B00106OwnerContext): B00106OwnerContext {
  const response = record(payload), batch = record(response?.batch);
  if (batch?.id !== B00106_BATCH_ID || batch.company_id !== 'default' || !Array.isArray(response?.jobs))
    throw new Error('Batch B001-06 tidak cocok dengan sumber terbaru.');
  const matches = response.jobs.map(record).filter(row => row?.job_key === B00106_JOB_KEY);
  if (matches.length !== 1) throw new Error('Identitas job B001-06 tidak unik.');
  const row = matches[0]!;
  if (!text(row.status, 64) || !validDate(row.updated_at) ||
      !(row.checkpoint === null || typeof row.checkpoint === 'string') ||
      !(row.bridge_job_id === null || typeof row.bridge_job_id === 'string' && UUID.test(row.bridge_job_id)) ||
      !(row.bridge_callback_id === null || text(row.bridge_callback_id, 180)))
    throw new Error('Status B001-06 belum dapat diverifikasi.');
  return { ...current, batchId: B00106_BATCH_ID, jobKey: B00106_JOB_KEY, status: row.status,
    bridgeJobId: row.bridge_job_id as string | null, callbackId: row.bridge_callback_id as string | null,
    updatedAt: row.updated_at, checkpoint: row.checkpoint as string | null };
}
export function resolveB00106BridgeLink(payload: unknown): AutonomousBatchBridgeLinkRequest {
  const response = record(payload);
  if (!Array.isArray(response?.jobs) || response.jobs.length > 100) throw new Error('Registri bridge belum dapat diverifikasi.');
  const matches = response.jobs.map(record).filter(row => row?.source === 'OPENCLAW' && row.external_id === EXTERNAL_ID);
  if (matches.length === 0) throw new Error('Bridge B001-06 belum ditemukan. Tunggu registrasi resmi lalu muat ulang.');
  if (matches.length !== 1) throw new Error('Identitas bridge B001-06 tidak unik. Perlu rekonsiliasi.');
  const bridge = matches[0]!;
  if (typeof bridge.id !== 'string' || !UUID.test(bridge.id) || bridge.status !== 'QUEUED' ||
      bridge.owner !== null || bridge.callback_received_at !== null || bridge.result_verified_at !== null)
    throw new Error('Bridge B001-06 sudah berubah atau tidak siap dihubungkan.');
  return { bridgeJobId: bridge.id, callbackId: 'b00106-owner-' + bridge.id };
}
export function isB00106BridgeLinked(value: unknown, request: AutonomousBatchBridgeLinkRequest): value is AutonomousBatchBridgeLinkResponse {
  const result = record(value), job = record(result?.job);
  return result?.linked === true && job?.job_key === B00106_JOB_KEY && job.bridge_job_id === request.bridgeJobId;
}
export function isB00106StoredLink(context: B00106OwnerContext, request: AutonomousBatchBridgeLinkRequest): boolean {
  return isB00106Job(context.batchId, context.jobKey) && context.bridgeJobId === request.bridgeJobId &&
    request.callbackId === 'b00106-owner-' + request.bridgeJobId && context.callbackId === request.callbackId;
}
export function isB00106FunctionalAcceptance(value: unknown): value is B00106FunctionalAcceptanceResponse {
  const r = record(value);
  return r?.accepted === true && typeof r.alreadyAccepted === 'boolean' && r.jobKey === B00106_JOB_KEY &&
    r.status === 'PASS' && r.acceptanceKind === 'FUNCTIONAL' &&
    (r.evidenceCount === undefined || typeof r.evidenceCount === 'number' && Number.isSafeInteger(r.evidenceCount) && r.evidenceCount > 0);
}
export type B00106OwnerReads = {
  current: () => B00106OwnerReview;
  readAdmission: () => Promise<unknown>;
  readBatch: () => Promise<unknown>;
};
function ensureCurrent(review: B00106OwnerReview, reads: B00106OwnerReads, action: 'link' | 'accept'): void {
  const current = reads.current(), allowed = action === 'link' ? canLinkB00106Bridge : canAcceptB00106Solution;
  if (!allowed(review.context, review.admission) || !allowed(current.context, current.admission) ||
      b00106ReviewKey(current) !== b00106ReviewKey(review))
    throw new Error('Status atau kesiapan B001-06 berubah. Muat ulang sebelum melanjutkan.');
}
async function verifyFreshReview(review: B00106OwnerReview, reads: B00106OwnerReads, action: 'link' | 'accept'): Promise<void> {
  ensureCurrent(review, reads, action);
  const admission = parseB00106Admission(await reads.readAdmission());
  ensureCurrent(review, reads, action);
  const context = readB00106OwnerContext(await reads.readBatch(), reads.current().context);
  ensureCurrent(review, reads, action);
  if (b00106ReviewKey({ context, admission }) !== b00106ReviewKey(review))
    throw new Error('Sumber B001-06 berubah sejak ditampilkan. Muat ulang status terbaru.');
}
export async function linkB00106ReviewedBridge(review: B00106OwnerReview, request: AutonomousBatchBridgeLinkRequest,
  api: B00106OwnerReads & { readRegistry: () => Promise<unknown>; link: (request: AutonomousBatchBridgeLinkRequest) => Promise<unknown> }) {
  await verifyFreshReview(review, api, 'link');
  const candidate = resolveB00106BridgeLink(await api.readRegistry());
  ensureCurrent(review, api, 'link');
  if (candidate.bridgeJobId !== request.bridgeJobId || candidate.callbackId !== request.callbackId)
    throw new Error('Bridge B001-06 berubah sejak ditampilkan. Periksa kandidat terbaru.');
  const result = await api.link(candidate);
  if (!isB00106BridgeLinked(result, candidate)) throw new Error('Link B001-06 belum terkonfirmasi. Muat ulang sebelum mencoba kembali.');
  const stored = readB00106OwnerContext(await api.readBatch(), api.current().context);
  if (!isB00106StoredLink(stored, candidate)) throw new Error('Callback B001-06 belum cocok pada pembacaan ulang batch.');
  return result;
}
export async function acceptB00106ReviewedSolution(review: B00106OwnerReview,
  api: B00106OwnerReads & { accept: () => Promise<unknown> }) {
  await verifyFreshReview(review, api, 'accept');
  ensureCurrent(review, api, 'accept');
  const result = await api.accept();
  if (!isB00106FunctionalAcceptance(result)) throw new Error('PASS fungsional B001-06 belum terkonfirmasi. Muat ulang batch.');
  return result;
}
