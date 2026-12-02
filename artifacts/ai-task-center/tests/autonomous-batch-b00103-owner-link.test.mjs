import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const page=readFileSync(new URL('../src/pages/autonomous-batches.tsx',import.meta.url),'utf8');
const registry=readFileSync(new URL('../src/pages/bridge-jobs.tsx',import.meta.url),'utf8');
const route=readFileSync(new URL('../../api-server/src/routes/autonomous-batches.ts',import.meta.url),'utf8');

test('Owner bridge-link is restricted to the existing B001-03 DEV identity',()=>{
 assert.match(page,/B00103_BATCH_ID = "cca69bba-0582-474b-aec8-1c478afbf09e"/);
 assert.match(page,/B00103_BRIDGE_ID = "82d36717-b041-4891-8b17-83ab903db9cb"/);
 assert.match(page,/batchId!==B00103_BATCH_ID\|\|jobKey!=='B001-03'\|\|bridgeJobId!==B00103_BRIDGE_ID/);
});

test('Owner action uses stored super-admin session and official transactional endpoint',()=>{
 assert.match(page,/getStoredToken\(\)/);
 assert.match(page,/\/api\/autonomous-batches\/.*\/bridge-link/);
 assert.match(page,/method:'POST'/);
 assert.match(page,/owner&&params\.id===B00103_BATCH_ID&&j\.job_key==='B001-03'/);
 assert.match(page,/window\.confirm/);
 assert.match(route,/bridge-link', requireAuth/);
 assert.match(route,/OWNER_SCOPE_REQUIRED/);
});

test('batch detail readback includes persisted bridge link fields',()=>{
 assert.match(route,/bridge_job_id,bridge_callback_id,updated_at FROM autonomous_batch_jobs/);
});

test('registry page remains read-only and links to Owner batch action',()=>{
 assert.doesNotMatch(registry,/method:\s*["'](?:POST|PUT|PATCH|DELETE)["']/);
 assert.match(registry,/Buka tindakan Owner untuk B001-03/);
});

test('link action does not claim lease or create result/ACK',()=>{
 assert.match(page,/Tidak mengambil lease, menjalankan worker, atau membuat ACK/);
 assert.doesNotMatch(page,/dispatch-claim|RESULT_RECORDED|CALLBACK_ACK/);
});
