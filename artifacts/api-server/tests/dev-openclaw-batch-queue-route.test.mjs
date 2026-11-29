import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
const s=readFileSync(new URL('../src/routes/job-bridge.ts',import.meta.url),'utf8');
test('queue requires service auth and is DEV-only',()=>{assert.match(s,/openclaw-batch-queue", requireBridge/);assert.match(s,/AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED!=='true'/);assert.match(s,/APP_ENV==='production'/)});
test('queue restricts source, batch UUID, and active states',()=>{assert.match(s,/source='OPENCLAW'/);assert.match(s,/j.bridge_job_id=b.id/);assert.match(s,/a.company_id='default'/);assert.match(s,/status IN \('QUEUED','WAITING_FOR_WORKER'\)/);assert.match(s,/j.status='PENDING'/);assert.match(s,/o.status='DELIVERED'/);assert.match(s,/autonomous_batch_dispatch_outbox o/)});
