import type { AutonomousBatchBridgeLinkRequest, AutonomousBatchBridgeLinkResponse } from '@workspace/api-client-react';

export const B00104_BATCH_ID = 'cca69bba-0582-474b-aec8-1c478afbf09e';
export const B00104_JOB_KEY = 'B001-04';
const B00104_EXTERNAL_ID = `batch:${B00104_BATCH_ID}:job:${B00104_JOB_KEY}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

// UI scope only. The existing authenticated server route remains authoritative.
export function canLinkB00104Bridge(hostname: string, owner: boolean, batchId: string, job: unknown): boolean {
  const row = record(job);
  return hostname === 'dev-ai-task.cstlogistic.co.id' && owner && batchId === B00104_BATCH_ID &&
    row?.job_key === B00104_JOB_KEY && row.status === 'PENDING' &&
    row.bridge_job_id === null && row.bridge_callback_id === null;
}

// Read the existing registry response defensively; titles never establish identity.
export function resolveB00104BridgeLink(payload: unknown): AutonomousBatchBridgeLinkRequest {
  const registry = record(payload);
  if (!Array.isArray(registry?.jobs)) throw new Error('Respons registri bridge tidak valid. Periksa kembali.');
  const matches = registry.jobs.map(record).filter(row =>
    row?.source === 'OPENCLAW' && row.external_id === B00104_EXTERNAL_ID);
  if (matches.length === 0) throw new Error('Bridge B001-04 belum ditemukan pada registri terbaru. Registrasikan melalui jalur OpenClaw yang sah, lalu periksa kembali.');
  if (matches.length !== 1) throw new Error('Identitas bridge B001-04 tidak unik. Perlu rekonsiliasi sebelum dihubungkan.');
  const bridge = matches[0]!;
  if (typeof bridge.id !== 'string' || !UUID.test(bridge.id)) throw new Error('ID bridge B001-04 tidak valid.');
  if (bridge.status !== 'QUEUED') throw new Error('Bridge B001-04 sudah bukan QUEUED. Periksa status terbaru sebelum melanjutkan.');
  return { bridgeJobId: bridge.id, callbackId: `b00104-owner-${bridge.id}` };
}

export function isB00104BridgeLinkConfirmed(payload: unknown, bridgeJobId: string): payload is AutonomousBatchBridgeLinkResponse {
  const result = record(payload);
  const job = record(result?.job);
  return result?.linked === true && job?.job_key === B00104_JOB_KEY && job.bridge_job_id === bridgeJobId;
}
