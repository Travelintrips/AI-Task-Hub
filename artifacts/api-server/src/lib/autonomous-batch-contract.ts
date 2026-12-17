/** DEV autonomous batch identity contract. Human labels are not AI Core UUIDs. */
export const BATCH_JOB_STATUSES = ["PENDING", "RUNNING", "PARTIAL", "FAILED", "BLOCKED", "PASS"] as const;
export type BatchJobStatus = (typeof BATCH_JOB_STATUSES)[number];
export interface BatchJobRecord {
  jobKey: string;
  title: string;
  status: BatchJobStatus;
  assignedWorker: string | null;
  aiTaskId: number | null;
  coreTaskId: string | null;
  checkpoint: string | null;
  evidence: string[];
}
export interface BatchRecord {
  batchId: string;
  label: string;
  companyId: string;
  jobs: BatchJobRecord[];
}
export function assertBatchRecord(batch: BatchRecord): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batch.batchId)) throw new Error("BATCH_UUID_REQUIRED");
  if (!batch.label.trim() || !batch.companyId.trim()) throw new Error("BATCH_SCOPE_REQUIRED");
  const keys = new Set<string>();
  for (const job of batch.jobs) {
    if (!job.jobKey.trim() || keys.has(job.jobKey)) throw new Error("DUPLICATE_JOB_KEY");
    keys.add(job.jobKey);
    if (job.aiTaskId !== null && (!Number.isSafeInteger(job.aiTaskId) || job.aiTaskId <= 0)) throw new Error("INVALID_AI_TASK_ID");
    if (job.coreTaskId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(job.coreTaskId)) throw new Error("INVALID_CORE_TASK_UUID");
    if (job.status === "PASS" && job.evidence.length === 0) throw new Error("PASS_REQUIRES_EVIDENCE");
  }
}
