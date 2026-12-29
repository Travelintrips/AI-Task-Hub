// Pure, source-only overlay for B001-06's *separately authorized* reclaim.
// Never writes original journal, claims work, or invokes a worker.
import {createHash} from 'node:crypto';
import {scopeFor,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const fail=c=>{throw Error('B00106_OVERLAY_'+c)};
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const PLAN='bda2e03ba35aee8903cb4bf143ef6fe5e3b5ff5285bf381f3a2e65c618ed7c8a';
const sha=x=>createHash('sha256').update(x).digest('hex');
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
export function deriveReclaimOverlay({original,claim,readback,rootRelease},now=Date.now(),
 {expectedClaimScope='CST-DEV-B00106-NO-EFFECT-RECOVERY'}={}) {
 if(!['CST-DEV-B00106-NO-EFFECT-RECOVERY','CST-DEV-B00106-RETRY1-NO-EFFECT'].includes(expectedClaimScope))
   fail('UNSUPPORTED_CLAIM_SCOPE');
 const steps=original?.steps,scope=scopeFor(BRIDGE);
 if(original?.planHash!==PLAN||original.version!==1||!object(steps)||
  Object.keys(steps).sort().join('|')!=='dispatch-claim|dispatch-confirm|initial-claim|native-initial|register'||
  steps.register?.result?.task?.id!==BRIDGE||steps['dispatch-confirm']?.result?.confirmed!==true||
  steps['initial-claim']?.result?.accepted!==true||steps['initial-claim']?.result?.task?.id!==BRIDGE||
  steps['initial-claim']?.result?.task?.owner!=='gpt02-dev'||steps['native-initial']?.intent!==true||
  Object.hasOwn(steps['native-initial'],'result')||steps.failure||steps.result)fail('ORIGINAL_JOURNAL_CHANGED');
 const old=steps['initial-claim'].result.task;
 if(expectedClaimScope==='CST-DEV-B00106-RETRY1-NO-EFFECT'&&
    steps['initial-claim']?.result?.reclaim!==true)fail('PRIOR_RECLAIM_LINEAGE_REQUIRED');
 if(typeof old.lease_token!=='string'||typeof old.lease_until!=='string'||Date.parse(old.lease_until)>=now)fail('OLD_LEASE_NOT_EXPIRED');
 const task=claim?.task;
 if(claim?.accepted!==true||claim.reclaim!==true||claim.scope!==expectedClaimScope||
  task?.id!==BRIDGE||task.owner!=='gpt02-dev'||task.status!=='RUNNING'||
  typeof task.lease_token!=='string'||task.lease_token===old.lease_token||
  typeof task.lease_until!=='string'||Date.parse(task.lease_until)-now<360000||
  typeof claim.originalClaimReceiptId!=='string'||typeof claim.custodianReceiptId!=='string'||typeof claim.ownerReceiptId!=='string')fail('RECLAIM_RECEIPT_INVALID');
 if(readback?.bridgeId!==BRIDGE||readback?.sourceCommit!==SOURCE||
  readback.leaseFenceSha256!==sha(task.lease_token)||readback.leaseUntil!==task.lease_until||
  readback.claimReceiptId!==claim.originalClaimReceiptId||
  readback.custodianReceiptId!==claim.custodianReceiptId||readback.ownerReceiptId!==claim.ownerReceiptId||
  readback.claimEventId!=='claimed:'+task.lease_token||readback.batchStatus!=='PENDING'||
  readback.bridgeStatus!=='RUNNING'||readback.callbackRecorded!==false||readback.resultRecorded!==false)fail('SERVER_READBACK_MISMATCH');
 if(rootRelease?.kind!=='B00106_ROOT_RECLAIM_OVERLAY_RELEASE'||rootRelease.bridgeId!==BRIDGE||
  rootRelease.originalClaimReceiptId!==claim.originalClaimReceiptId||
  rootRelease.custodianReceiptId!==claim.custodianReceiptId||
  rootRelease.ownerReceiptId!==claim.ownerReceiptId||
  rootRelease.newLeaseFenceSha256!==sha(task.lease_token)||
  !/^[a-f0-9]{64}$/.test(rootRelease.originalJournalSha256??'')||
  rootRelease.sourceCommit!==SOURCE)fail('ROOT_RELEASE_MISMATCH');
 const next=structuredClone(original);
 next.steps['initial-claim']={intent:true,inputHash:evidenceHash(scope),requestedAt:new Date(now).toISOString(),
  result:{accepted:true,task:structuredClone(task),reclaim:true}};
 delete next.steps['native-initial'];
 const lineage={kind:'B00106_RECLAIM_OVERLAY_LINEAGE',bridgeId:BRIDGE,sourceCommit:SOURCE,
  originalJournalSha256:rootRelease.originalJournalSha256,oldFenceSha256:sha(old.lease_token),
  newFenceSha256:sha(task.lease_token),originalClaimReceiptId:claim.originalClaimReceiptId,
  custodianReceiptId:claim.custodianReceiptId,ownerReceiptId:claim.ownerReceiptId};
 return {kind:'B00106_RECOVERY_OVERLAY_CANDIDATE_ONLY',overlayState:next,lineage,
  lineageSha256:sha(JSON.stringify(lineage)),originalJournalUnchanged:true,
  claimsIssued:0,workerInvocations:0,dbMutations:0};
}
