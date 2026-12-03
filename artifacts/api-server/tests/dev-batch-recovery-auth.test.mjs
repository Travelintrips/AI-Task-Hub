import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const auth=readFileSync(new URL('../src/lib/dev-batch-recovery-auth.ts',import.meta.url),'utf8');
const route=readFileSync(new URL('../src/routes/job-bridge.ts',import.meta.url),'utf8');
test('recovery credential is distinct, DEV-only and exact-batch scoped',()=>{
 for(const rule of ["AI_TASK_DEV_BATCH_RECOVERY_ENABLED === 'true'","env.NODE_ENV === 'development'","env.APP_ENV !== 'production'","token.length >= 32","token !== env.AI_TASK_BRIDGE_TOKEN","token !== env.AI_TASK_BRIDGE_ACK_TOKEN","token !== env.AI_TASK_DEV_BATCH_READ_TOKEN","AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID","AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID"] )assert.ok(auth.includes(rule),rule);
 assert.match(auth,/matchServiceSecret/);assert.match(auth,/safeUuid/);
});
test('recovery auth uses a dedicated header and fails closed',()=>{
 assert.match(route,/req\.headers\["x-ai-task-recovery-token"\]/);
 assert.match(route,/DEV_BATCH_RECOVERY_NOT_CONFIGURED/);
 assert.match(route,/DEV_BATCH_RECOVERY_AUTH_REQUIRED/);
});
test('only recovery preflight, recovery claim and recovery result use the restricted credential',()=>{
 assert.match(route,/recovery\/batches\/:batchId\/preflight", requireDevBatchRecovery/);
 assert.match(route,/jobs\/:jobKey\/recovery-claim", requireDevBatchRecovery/);
 assert.match(route,/jobs\/:jobKey\/recovery-result", requireDevBatchRecovery/);
 assert.match(route,/CALLBACK_ACK/);
});
test('recovery result requires the exact live recovery lease and claim receipt',()=>{
 const r=route.slice(route.indexOf('router.post("/bridge/dev/batches/:batchId/jobs/:jobKey/recovery-result"'),route.indexOf('// Atomic leasing.'));
 for(const rule of [`job.batch_status!=="PARTIAL"`,`job.status!=="RUNNING"`,"job.owner!==worker","job.lease_token!==leaseToken","job.lease_until","recovery-claimed:","payload->>'recovery'='true'","'RESULT_RECORDED'","WAITING_FOR_ACK"])assert.ok(r.includes(rule),rule);
 assert.doesNotMatch(r,/CALLBACK_ACK|status='COMPLETED'|status='PASS'/);
});
test('recovery credential never replaces receiver ACK credential',()=>{
 const ack=route.slice(route.indexOf('router.post("/bridge/jobs/:id/ack"'),route.indexOf('router.post("/bridge/jobs/:id/fail"'));
 assert.match(ack,/requireReceipt/);assert.doesNotMatch(ack,/requireDevBatchRecovery/);
});
