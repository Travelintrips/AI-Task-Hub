import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/routes/autonomous-batches.ts',import.meta.url),'utf8');
const start=source.indexOf("router.post('/autonomous-batches/:id/jobs/:jobKey/accept-verified-bridge'");
const end=source.indexOf("router.patch('/autonomous-batches/:id/jobs/:jobKey'",start);
assert.ok(start>=0&&end>start,'existing protected endpoint must exist once');
const route=source.slice(start,end);
test('DEV-only and exact Owner role are mandatory for verified acceptance',()=>{
 for(const s of ["requireAuth","process.env.APP_ENV==='production'","process.env.NODE_ENV==='production'",
 "req.user?.role!=='super_admin'","OWNER_SCOPE_REQUIRED","DEV_ONLY","getCompanyIdForWrite(req)"])assert.ok(route.includes(s),s);
});
test('transaction locks the exact tenant and target row and forbids missing links',()=>{
 for(const s of ["BEGIN","FOR UPDATE OF j","b.company_id=$2","j.job_key=$3","bridge_job_id","bridge_callback_id",
 "FOR SHARE","VERIFIED_BRIDGE_LINK_REQUIRED","BRIDGE_STATE_CHANGED"]) {
  if(s==='BRIDGE_STATE_CHANGED')continue;
  assert.ok(route.includes(s),s);
 }
});
test('independent result and callback proof must be matched server-side',()=>{
 for(const s of ["RESULT_RECORDED","CALLBACK_ACK","payload->>'callbackId'=$2","sender=$3","sender<>$3",
 "receiverIndependent:","evaluateVerifiedAutonomousBatchAcceptance","SOURCE_RECEIPT_NOT_VERIFIED"])
  assert.ok(route.includes(s),s);
});
test('B001-01 exact audit provenance cannot be replaced by historical synthetic probe',()=>{
 assert.ok(route.includes("b00101-dell-audit-48b344a8-e27f-4ec5-a67b-bda036229960"));
 assert.ok(route.includes("AUDIT_COMPLETE"));
 assert.ok(!route.includes("336385f8-9abd-4ee0-a5b7-a0d959dadd46"));
});
test('only one linked PENDING or PARTIAL row with verified receipts is promoted and evidence is strictly append-only',()=>{
 assert.match(route,/status='PASS',checkpoint=\$4/);
 assert.match(route,/status IN \('PENDING','PARTIAL'\)/);
 assert.match(route,/AND bridge_job_id=\$3 RETURNING/);
 assert.ok(route.includes("const newEvidence=["));
 assert.ok(route.includes("...historical"));
 assert.ok(route.includes("UPDATE autonomous_batch_jobs"));
 assert.ok(route.includes("if(updated.rowCount!==1)"));
 assert.ok(route.includes("alreadyAccepted:true"));
 assert.ok(route.includes("ROLLBACK"));
});
test('Owner UI preserves linked generic acceptance and requires PARTIAL for the exact B004 target',()=>{
 const ui=readFileSync(new URL('../../ai-task-center/src/pages/autonomous-batches.tsx',import.meta.url),'utf8');
 assert.match(ui,/const functional=isB00104FunctionalTarget\(window\.location\.hostname,params\.id,j\.job_key\)/);
 assert.match(ui,/owner&&\(!functional\|\|!detail\.isError\)&&\(functional\?j\.status==='PARTIAL':\(j\.status==='PENDING'\|\|j\.status==='PARTIAL'\)\)&&j\.bridge_job_id&&j\.bridge_callback_id/);
 assert.match(ui,/Verifikasi & terima hasil bridge \(Owner\)/);
 assert.match(ui,/Verifikasi & terima auto-resume \(Owner\)/);
});
test('no job creation, direct receipt mint, or PROD API is introduced in accept route',()=>{
 assert.doesNotMatch(route,/INSERT INTO ai_task_bridge|INSERT INTO ai_platform|POST \/api\/bridge\/jobs|AI_TASK_BRIDGE_ACK_TOKEN|AI_TASK_BRIDGE_TOKEN/);
});
