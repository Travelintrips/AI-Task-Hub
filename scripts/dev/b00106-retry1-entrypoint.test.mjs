import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const at=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('retry1 routes preserve independent identities and default-off activation',()=>{
 const s=at('../../artifacts/api-server/src/routes/b00106-reclaim-retry1.ts');
 const g=at('../../artifacts/api-server/src/lib/b00106-reclaim-retry1.mjs');
 assert.match(s,/no-effect-retry1-verify',requireCustodian/);
 assert.match(s,/no-effect-retry1-owner-approve',requireAuth/);
 assert.match(s,/no-effect-retry1-claim',requireProducer/);
 assert.match(g,/AI_TASK_DEV_B00106_RETRY1_ENABLED==='true'/);
 assert.match(s,/lease_token=gen_random_uuid\(\)/);
 assert.match(s,/lease_until<clock_timestamp\(\)/);
 assert.match(s,/callback_received_at IS NULL AND result_verified_at IS NULL/);
 assert.doesNotMatch(s,/UPDATE autonomous_batch_jobs SET status/);
 assert.doesNotMatch(s,/CALLBACK_ACK|RESULT_RECORDED/);
});
test('retry1 Owner UI requires a distinct live explicit click and readback',()=>{
 const s=at('../../artifacts/ai-task-center/src/components/b00106-owner-solution.tsx');
 assert.match(s,/READY_RETRY_OWNER_APPROVAL/);
 assert.match(s,/getStoredUser\(\)\?\.role !== 'super_admin'/);
 // The revised Owner UI exposes exactly one guarded primary action instead
 // of the legacy second approval button inside a hidden technical panel.
 assert.match(s,/simple\.action === 'retry' \? 'Setujui pemulihan ulang DEV'/);
 assert.match(s,/if \(busy \|\| simple\.state !== 'ready_owner'\) return/);
 assert.match(s,/case 'retry': approveRetry1\.mutate\(\); break/);
 assert.match(s,/onClick=\{runOneOwnerAction\}/);
 assert.doesNotMatch(s,/simple\.action !== 'retry'/);
 assert.match(s,/await readB00106Retry1Readiness\(\)/);
 assert.match(s,/await approveB00106Retry1\(/);
 assert.match(s,/RETRY_OWNER_APPROVED/);
 assert.doesNotMatch(s,/approveRetry1\.mutate\(\);\s*\}\s*\)\s*;/);
});
test('second custody does not replace first successor and no worker call is possible',()=>{
 const root=at('./b00106-retry1-root-custody.mjs');
 const coord=at('./b00106-retry1-coordinator.mjs');
 const dell=at('./b00106-retry1-dell-stage.mjs');
 assert.match(root,/AI_TASK_DEV_B00106_RETRY1_ROOT_EXECUTE/);
 assert.match(root,/PREVIOUS_CHANGED_AFTER_STAGE/);
 assert.match(root,/originalDir:authorizedDir,targetDir/);
 assert.match(coord,/AI_TASK_DEV_B00106_RETRY1_COORD_EXECUTE/);
 assert.match(coord,/request:async\(\)=>fail\('NO_PRODUCER_CALL_ALLOWED'\)/);
 assert.match(coord,/!\['inspect','initial'\]\.includes\(stage\)/);
 assert.match(dell,/AI_TASK_DEV_B00106_RETRY1_DELL_STAGE_EXECUTE/);
 assert.match(dell,/stageReclaimedInstruction\(\{handoffDir\}\)/);
 assert.doesNotMatch(dell,/openclaw run|spawn\(/i);
});
