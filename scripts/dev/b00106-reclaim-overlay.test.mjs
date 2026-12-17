import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {scopeFor,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {deriveReclaimOverlay} from './b00106-reclaim-overlay.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c',SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const oldToken='00000000-0000-4000-8000-000000000101',newToken='00000000-0000-4000-8000-000000000102';
const origReceipt='00000000-0000-4000-8000-000000000103',custReceipt='00000000-0000-4000-8000-000000000104',ownerReceipt='00000000-0000-4000-8000-000000000105';
const now=Date.parse('2026-12-03T11:56:00Z');
const fixture=()=>{
 const original={version:1,planHash:'bda2e03ba35aee8903cb4bf143ef6fe5e3b5ff5285bf381f3a2e65c618ed7c8a',
 steps:{register:{intent:true,inputHash:'a'.repeat(64),result:{accepted:true,task:{id:BRIDGE}}},
 'dispatch-claim':{intent:true,error:'B00106_HTTP_409'},'dispatch-confirm':{intent:true,result:{confirmed:true}},
 'initial-claim':{intent:true,result:{accepted:true,task:{id:BRIDGE,owner:'gpt02-dev',status:'RUNNING',lease_token:oldToken,lease_until:'2026-12-03T11:26:09Z'}}},
 'native-initial':{intent:true,instruction:{phase:'initial'},inputHash:'c'.repeat(64)}}};
 const task={id:BRIDGE,owner:'gpt02-dev',status:'RUNNING',lease_token:newToken,lease_until:'2026-12-03T12:06:00Z'};
 const claim={accepted:true,reclaim:true,scope:'CST-DEV-B00106-NO-EFFECT-RECOVERY',task,originalClaimReceiptId:origReceipt,custodianReceiptId:custReceipt,ownerReceiptId:ownerReceipt};
 const readback={bridgeId:BRIDGE,sourceCommit:SOURCE,leaseFenceSha256:sha(newToken),leaseUntil:task.lease_until,
 claimReceiptId:origReceipt,custodianReceiptId:custReceipt,ownerReceiptId:ownerReceipt,claimEventId:'claimed:'+newToken,
 batchStatus:'PENDING',bridgeStatus:'RUNNING',callbackRecorded:false,resultRecorded:false};
 const rootRelease={kind:'B00106_ROOT_RECLAIM_OVERLAY_RELEASE',bridgeId:BRIDGE,originalClaimReceiptId:origReceipt,
 custodianReceiptId:custReceipt,ownerReceiptId:ownerReceipt,newLeaseFenceSha256:sha(newToken),
 originalJournalSha256:'f'.repeat(64),sourceCommit:SOURCE};
 return {original,claim,readback,rootRelease};
};
test('overlay supports existing coordinator with new lease and preserves old state',()=>{
 const input=fixture(),before=structuredClone(input.original);
 const out=deriveReclaimOverlay(input,now);
 assert.deepEqual(input.original,before);
 assert.equal(out.originalJournalUnchanged,true);
 assert.equal(out.workerInvocations,0);
 assert.equal(out.claimsIssued,0);
 assert.equal(out.dbMutations,0);
 assert.equal(out.overlayState.steps['initial-claim'].inputHash,evidenceHash(scopeFor(BRIDGE)));
 assert.equal(out.overlayState.steps['initial-claim'].result.task.lease_token,newToken);
 assert.equal(out.overlayState.steps['native-initial'],undefined);
 assert.deepEqual(out.overlayState.steps['dispatch-claim'],before.steps['dispatch-claim']);
});
for(const [name,change] of [
['old lease active',x=>x.original.steps['initial-claim'].result.task.lease_until='2026-12-03T12:00:00Z'],
['old native result present',x=>x.original.steps['native-initial'].result={cached:false}],
['source pin changed',x=>x.original.planHash='a'.repeat(64)],
['same fence reused',x=>x.claim.task.lease_token=oldToken],
['insufficient new budget',x=>x.claim.task.lease_until='2026-12-03T11:59:00Z'],
['new callback already present',x=>x.readback.callbackRecorded=true],
['server hash mismatch',x=>x.readback.leaseFenceSha256='a'.repeat(64)],
['server receipt mismatch',x=>x.readback.ownerReceiptId='wrong'],
['root original hash missing',x=>x.rootRelease.originalJournalSha256='bad'],
['wrong claim lineage',x=>x.claim.originalClaimReceiptId='wrong']
])test('fails closed '+name,()=>{const x=fixture();change(x);assert.throws(()=>deriveReclaimOverlay(x,now),/B00106_OVERLAY_/)});
