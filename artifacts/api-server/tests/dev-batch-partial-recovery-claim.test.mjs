import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/routes/job-bridge.ts',import.meta.url),'utf8');
const route=source.slice(source.indexOf('router.post("/bridge/dev/batches/:batchId/jobs/:jobKey/recovery-claim"'),source.indexOf('// Atomic leasing.'));
test('recovery claim is DEV-only and service authenticated',()=>{assert.match(route,/requireDevBatchRecovery/);assert.match(route,/AI_TASK_DEV_BATCH_RECOVERY_ENABLED/);assert.match(route,/APP_ENV==='production'/);assert.match(route,/safeUuid\(batchId\)/);assert.match(route,/devBatchRecoveryBatchAllowed/);assert.match(route,/devBatchRecoveryWorkerId/);});
test('claim is restricted to matching OPENCLAW identity and PARTIAL checkpoint',()=>{for(const p of ["j.status='PARTIAL'","a.company_id='default'","b.source='OPENCLAW'","b.external_id=","b.callback_id IS NULL","b.result_verified_at IS NULL","b.lease_until<=now()"]){assert.ok(route.includes(p),p)}});
test('recovery records fenced lease but never promotes batch or ACK',()=>{assert.match(route,/gen_random_uuid\(\)/);assert.match(route,/recovery-claimed:/);assert.match(route,/JOB_CLAIMED/);assert.doesNotMatch(route,/UPDATE autonomous_batch_jobs|CALLBACK_ACK|status='PASS'/);});
