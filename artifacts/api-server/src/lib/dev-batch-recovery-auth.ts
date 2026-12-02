import { matchServiceSecret, safeUuid } from './job-bridge-validation';

export type DevBatchRecoveryEnv = NodeJS.ProcessEnv;

export function devBatchRecoveryConfigured(env: DevBatchRecoveryEnv): boolean {
  const token = env.AI_TASK_DEV_BATCH_RECOVERY_TOKEN;
  const worker = env.AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID;
  return env.AI_TASK_DEV_BATCH_RECOVERY_ENABLED === 'true' &&
    env.NODE_ENV === 'development' && env.APP_ENV !== 'production' &&
    !!token && token.length >= 32 &&
    token !== env.AI_TASK_BRIDGE_TOKEN && token !== env.AI_TASK_BRIDGE_ACK_TOKEN &&
    token !== env.AI_TASK_DEV_BATCH_READ_TOKEN && token !== env.AI_TASK_ENGINE_SERVICE_KEY &&
    safeUuid(env.AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID) &&
    typeof worker === 'string' && /^[a-z0-9][a-z0-9._-]{2,79}$/.test(worker);
}

export function devBatchRecoveryCredentialMatches(env: DevBatchRecoveryEnv, candidate: string | undefined): boolean {
  return devBatchRecoveryConfigured(env) &&
    matchServiceSecret(env.AI_TASK_DEV_BATCH_RECOVERY_TOKEN, candidate);
}

export function devBatchRecoveryBatchAllowed(env: DevBatchRecoveryEnv, batchId: string): boolean {
  return devBatchRecoveryConfigured(env) && env.AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID === batchId;
}

export function devBatchRecoveryWorkerId(env: DevBatchRecoveryEnv): string | null {
  return devBatchRecoveryConfigured(env) ? env.AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID! : null;
}
