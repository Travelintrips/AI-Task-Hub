import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
const s=readFileSync(new URL('../src/routes/job-bridge.ts',import.meta.url),'utf8');
test('DEV dispatch lease and confirmation require producer authentication and feature flag',()=>{
 assert.match(s,/dispatch-claim",requireBridge/);assert.match(s,/dispatch-confirm",requireBridge/);
 assert.match(s,/AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED!=='true'/);
});
test('dispatch claim uses durable SQL lease and confirmation uses fencing token',()=>{
 assert.match(s,/SELECT autonomous_batch_claim_dispatch\(\$1,\$2,\$3\)/);
 assert.match(s,/SELECT autonomous_batch_confirm_dispatch\(\$1,\$2,\$3\)/);
 assert.match(s,/DISPATCH_NOT_VERIFIED/);
});
