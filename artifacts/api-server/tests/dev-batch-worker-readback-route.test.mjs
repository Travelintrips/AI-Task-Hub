import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
const s=readFileSync(new URL('../src/routes/autonomous-batches.ts',import.meta.url),'utf8');
test('worker readback requires explicit DEV enablement, pinned batch and dedicated read-only credential',()=>{
 assert.match(s,/dev\/worker-readback\/:id/);assert.match(s,/AI_TASK_DEV_BATCH_WORKER_READ_ENABLED/);
 assert.match(s,/AI_TASK_DEV_BATCH_WORKER_ID/);assert.match(s,/matchServiceSecret/);assert.match(s,/AI_TASK_DEV_BATCH_READ_TOKEN/);
});
test('worker readback is tenant pinned, read-only and not an Owner impersonation',()=>{
 const block=s.split("router.get('/autonomous-batches/dev/worker-readback/:id'")[1].split("router.get('/autonomous-batches', requireAuth")[0];
 assert.match(block,/company_id=\$2/);assert.match(block,/AI_TASK_DEV_BATCH_READ_TOKEN/);assert.doesNotMatch(block,/process\.env\.AI_TASK_BRIDGE_TOKEN|process\.env\.AI_TASK_BRIDGE_ACK_TOKEN/);assert.match(block,/\[id,'default'\]/);
 assert.doesNotMatch(block,/INSERT INTO|UPDATE autonomous_batch|DELETE FROM/);
});
