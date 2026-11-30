import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../src/routes/job-bridge.ts',import.meta.url),'utf8');
test('recovery preflight is authenticated and DEV only',()=>{assert.match(s,/recovery-preflight", requireBridge/);assert.match(s,/APP_ENV==='production'/);});
test('recovery preflight reads canonical identity and evidence without mutations',()=>{const r=s.slice(s.indexOf('router.get("/bridge/dev/batches/:batchId/recovery-preflight"'),s.indexOf('// DEV recovery claim for an existing PARTIAL checkpoint.'));assert.match(r,/identity_valid/);assert.match(r,/result_verified_at/);assert.match(r,/autonomous_batch_dispatch_outbox/);assert.doesNotMatch(r,/\b(?:UPDATE|INSERT|DELETE)\b/);});
