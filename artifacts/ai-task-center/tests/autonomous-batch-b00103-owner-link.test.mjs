import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const page=readFileSync(new URL('../src/pages/autonomous-batches.tsx',import.meta.url),'utf8');
const registry=readFileSync(new URL('../src/pages/bridge-jobs.tsx',import.meta.url),'utf8');
const route=readFileSync(new URL('../../api-server/src/routes/autonomous-batches.ts',import.meta.url),'utf8');
const spec=readFileSync(new URL('../../../lib/api-spec/openapi.yaml',import.meta.url),'utf8');
const generated=readFileSync(new URL('../../../lib/api-client-react/src/generated/api.ts',import.meta.url),'utf8');

test('Owner bridge-link is restricted to the existing B001-03 DEV identity',()=>{
 assert.match(page,/B00103_BATCH_ID = "cca69bba-0582-474b-aec8-1c478afbf09e"/);
 assert.match(page,/B00103_BRIDGE_ID = "82d36717-b041-4891-8b17-83ab903db9cb"/);
 assert.match(page,/params:\{companyId:'default'\}/);
});

test('Owner action uses generated OpenAPI mutation hook and authenticated session',()=>{
 assert.match(page,/useLinkAutonomousBatchJobBridge/);
 assert.match(page,/getStoredUser\(\)\?\.role==='super_admin'/);
 assert.match(page,/window\.confirm/);
 assert.match(generated,/export const useLinkAutonomousBatchJobBridge/);
 assert.match(spec,/operationId: linkAutonomousBatchJobBridge/);
 assert.match(route,/bridge-link', requireAuth/);
 assert.match(route,/OWNER_SCOPE_REQUIRED/);
});

test('OpenAPI contract declares tenant scope and strict bridge link body',()=>{
 assert.match(spec,/name: companyId[\s\S]{0,100}enum: \[default\]/);
 assert.match(spec,/AutonomousBatchBridgeLinkRequest/);
 assert.match(spec,/additionalProperties: false/);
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

// Run the independent monitoring regression within the existing UI CI lane.
import './autonomous-batch-monitor-readback.test.mjs';
