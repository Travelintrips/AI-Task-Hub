import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('postnative route is separate from no-effect and requires three principal guards',()=>{
 const s=read('../../artifacts/api-server/src/routes/b00106-postnative-recovery.ts');
 const registry=read('../../artifacts/api-server/src/routes/job-bridge.ts');
 assert.match(s,/postnative-custodian-verify',requireCustodian/);
 assert.match(s,/postnative-owner-approve',requireAuth/);
 assert.match(s,/postnative-claim',requireProducer/);
 assert.match(s,/AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='true'/);
 assert.match(s,/lease_token=gen_random_uuid\(\)/);
 assert.match(s,/lease_until<clock_timestamp\(\)/);
 assert.match(s,/callback_received_at IS NULL AND result_verified_at IS NULL/);
 assert.match(s,/NOT EXISTS\(SELECT 1 FROM ai_task_bridge\.job_events/);
 assert.match(s,/POSTNATIVE_CUSTODIAN/);
 assert.match(s,/POSTNATIVE_OWNER/);
 assert.match(s,/B00106_POSTNATIVE_ATOMIC_FENCE_MISMATCH/);
 assert.match(registry,/attachB006PostnativeRoutes\(router,/);
 assert.doesNotMatch(s,/UPDATE autonomous_batch_jobs/);
 assert.doesNotMatch(s,/CALLBACK_ACK'.*VALUES|RESULT_RECORDED'.*VALUES/);
});
test('post-native renewal uses new independently authenticated custodian and Owner endpoints only',()=>{
 const route=read('../../artifacts/api-server/src/routes/b00106-postnative-recovery.ts');
 const logic=read('../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs');
 const shared=read('../../artifacts/api-server/src/routes/b00106-noeffect-reclaim.ts');
 assert.match(route,/postnative-refresh-custodian-verify',requireCustodian/);
 assert.match(route,/postnative-owner-reapprove',requireAuth/);
 assert.match(route,/postnative-claim',requireProducer/);
 assert.match(route,/POSTNATIVE_REFRESH_CUSTODIAN/);
 assert.match(route,/POSTNATIVE_REFRESH_OWNER/);
 assert.match(logic,/POSTNATIVE_APPROVAL_EXPIRED/);
 assert.match(logic,/READY_POSTNATIVE_OWNER_REAPPROVAL/);
 assert.match(logic,/POSTNATIVE_OWNER_REAPPROVED/);
 assert.match(logic,/POSTNATIVE_RENEWAL_EXHAUSTED/);
 assert.match(logic,/events.length<8\|\|events.length>13/);
 assert.match(logic,/!freshReceipt\(custodian,at\)\|\|!freshReceipt\(owner,at\)/);
 assert.match(shared,/ORDER BY received_at,id LIMIT 14/);
 assert.doesNotMatch(route,/UPDATE autonomous_batch_jobs/);
 assert.doesNotMatch(route,/CALLBACK_ACK'.*VALUES|RESULT_RECORDED'.*VALUES/);
});
test('renewed Owner control explicitly re-reads and cannot auto-approve on render',()=>{
 const source=read('../../artifacts/ai-task-center/src/components/b00106-postnative-owner.tsx');
 const api=read('../../artifacts/ai-task-center/src/lib/auth-api.ts');
 assert.match(source,/getStoredUser\(\)\?\.role!=='super_admin'/);
 assert.match(source,/current.readiness!=='READY_POSTNATIVE_OWNER_REAPPROVAL'/);
 assert.match(source,/await reapproveB00106PostnativeOwner\(/);
 assert.match(source,/Setujui ulang pemulihan post-native B001-06 \(Owner\)/);
 assert.match(source,/onClick=\{\(\)=>renewedApproval\.mutate\(\)\}/);
 assert.match(source,/POSTNATIVE_APPROVAL_EXPIRED/);
 assert.match(api,/B006_OWNER_PATH \+ '\/postnative-owner-reapprove'/);
 assert.doesNotMatch(source,/useEffect.*renewedApproval\.mutate/);
});
test('new Owner control never approves on render or from cached state',()=>{
 const c=read('../../artifacts/ai-task-center/src/components/b00106-postnative-owner.tsx');
 const main=read('../../artifacts/ai-task-center/src/components/b00106-owner-solution.tsx');
 const api=read('../../artifacts/ai-task-center/src/lib/auth-api.ts');
 assert.match(c,/getStoredUser\(\)\?\.role!=='super_admin'/);
 assert.match(c,/READY_POSTNATIVE_OWNER/);
 assert.match(c,/await readB00106PostnativeReadiness\(\)/);
 assert.match(c,/await approveB00106PostnativeOwner/);
 assert.match(c,/Setujui pemulihan post-native B001-06 \(Owner\)/);
 assert.match(c,/onClick=\{\(\)=>approval\.mutate\(\)\}/);
 assert.match(main,/<B00106PostnativeOwner /);
 assert.match(api,/B006_OWNER_PATH \+ '\/postnative-owner-approve'/);
 assert.doesNotMatch(c,/useEffect.*approval\.mutate/);
});
test('immutable evidence SHA list is pinned; post-native claim flag is OFF by default',()=>{
 const code=read('../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs');
 const docs=read('../../docs/ops/b00106-postnative-two-party-recovery.md');
 assert.match(code,/AI_TASK_DEV_B00106_POSTNATIVE_ENABLED==='true'/);
 assert.match(code,/AI_TASK_DEV_B00106_SOURCE_COMMIT===POSTNATIVE_SOURCE/);
 assert.match(code,/POSTNATIVE_IMMUTABLE/);
 for(const part of ['instructionSha256','intentSha256','stdoutSha256','captureSha256',
  'receiptSha256','qaArtifactSha256','protectedReadbackSha256','retry1JournalSha256','postnativeJournalSha256'])
  assert.ok(code.includes(part),part);
 assert.match(docs,/DO NOT|NOT delivered|NOT/);
 assert.match(docs,/two.*separate default-OFF flags/i);
});
