import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectRetry1CustodyBytes} from './b00106-retry1-root-custody.mjs';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {sourceManifest,B006_SOURCE_FILES} from './b00106-openai-solution-orchestration.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const json=x=>canonicalJson(x)+'\n';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c',SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const NOW=Date.parse('2026-12-03T15:00:00Z');
const oldToken='00000000-0000-4000-8000-000000000102',newToken='00000000-0000-4000-8000-000000000103';
function fixture(){
 const sourceManifestFiles=Object.fromEntries(B006_SOURCE_FILES.map(p=>[p,Buffer.from('synthetic source '+p)]));
 const plan={config:{sourceCommit:SOURCE,releaseId:'b00106-dev-20261203-pr286',
  provider:'openai',model:'gpt-6-astra',node:'C:\\Node\\node.exe'},manifest:sourceManifest(SOURCE,sourceManifestFiles)};
 const prior={version:1,planHash:'bda2e03ba35aee8903cb4bf143ef6fe5e3b5ff5285bf381f3a2e65c618ed7c8a',steps:{
  register:{intent:true,result:{accepted:true,task:{id:BRIDGE}}},
  'dispatch-claim':{intent:true,error:'B00106_HTTP_409'},
  'dispatch-confirm':{intent:true,result:{confirmed:true}},
  'initial-claim':{intent:true,result:{accepted:true,reclaim:true,task:{id:BRIDGE,status:'RUNNING',owner:'gpt02-dev',
   lease_token:oldToken,lease_until:'2026-12-03T14:55:04Z'}}},
  'native-initial':{intent:true,handoff:{pending:true,phase:'initial'}}
 }};
 const originalClaim='00000000-0000-4000-8000-000000000201';
 const currentClaim='00000000-0000-4000-8000-000000000202';
 const custodian='00000000-0000-4000-8000-000000000203';
 const owner='00000000-0000-4000-8000-000000000204';
 const claim={accepted:true,reclaim:true,scope:'CST-DEV-B00106-RETRY1-NO-EFFECT',
  task:{id:BRIDGE,status:'RUNNING',owner:'gpt02-dev',lease_token:newToken,
    lease_until:'2026-12-03T15:10:00Z'},
  originalClaimReceiptId:originalClaim,currentClaimReceiptId:currentClaim,
  custodianReceiptId:custodian,ownerReceiptId:owner};
 const readback={bridgeId:BRIDGE,sourceCommit:SOURCE,leaseFenceSha256:sha(newToken),
  leaseUntil:claim.task.lease_until,claimReceiptId:originalClaim,
  custodianReceiptId:custodian,ownerReceiptId:owner,
  claimEventId:'claimed:'+newToken,batchStatus:'PENDING',bridgeStatus:'RUNNING',callbackRecorded:false,resultRecorded:false};
 const previous={'state.json':json(prior),'plan.json':json(plan),
  'owner-link-readback.json':json({batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-06',
    status:'PENDING',bridgeJobId:BRIDGE,callbackId:'b00106-owner-'+BRIDGE})};
 claim.evidenceSha256='b'.repeat(64);
 claim.attestedSuccessorJournalSha256=sha(previous['state.json']);
 readback.currentClaimReceiptId=currentClaim;
 readback.custodianEvidenceSha256=claim.evidenceSha256;
 readback.attestedSuccessorJournalSha256=claim.attestedSuccessorJournalSha256;
 const inputs={...previous,'reclaim-claim-receipt.json':json(claim),
  'reclaim-server-readback.json':json(readback)};
 const release={kind:'B00106_ROOT_RECLAIM_OVERLAY_RELEASE',bridgeId:BRIDGE,
  sourceCommit:SOURCE,originalClaimReceiptId:originalClaim,custodianReceiptId:custodian,
  ownerReceiptId:owner,newLeaseFenceSha256:sha(newToken),
  originalJournalSha256:sha(previous['state.json']),
  claimSha256:sha(inputs['reclaim-claim-receipt.json']),
  readbackSha256:sha(inputs['reclaim-server-readback.json']),
  planSha256:sha(previous['plan.json']),
  ownerLinkSha256:sha(previous['owner-link-readback.json']),
  issuedAt:'2026-12-03T14:59:30Z',expiresAt:'2026-12-03T15:01:30Z'};
 inputs['reclaim-root-release.json']=json(release);
 return {inputs,previous};
}
test('retry1 custody inherits the genuine first successor state without overwriting it',()=>{
 const f=fixture(),prev=structuredClone(f.previous),raw=structuredClone(f.inputs);
 const result=inspectRetry1CustodyBytes(f.inputs,f.previous,{now:NOW});
 assert.deepEqual(f.inputs,raw);assert.deepEqual(f.previous,prev);
 assert.equal(result.overlay.steps['initial-claim'].result.task.lease_token,newToken);
 assert.equal(result.overlay.steps['native-initial'],undefined);
 assert.equal(result.lineage.originalJournalSha256,sha(prev['state.json']));
 assert.equal(result.workerInvocations,undefined);
});
for(const [n,m] of [
 ['modified previous journal',f=>f.inputs['state.json']+=' '],
 ['modified previous plan',f=>f.inputs['plan.json']+=' '],
 ['modified previous owner link',f=>f.inputs['owner-link-readback.json']+=' '],
 ['missing previous native intent',f=>{const j=JSON.parse(f.previous['state.json']);delete j.steps['native-initial'];f.previous['state.json']=json(j);f.inputs['state.json']=json(j)}],
 ['already executed native',f=>{const j=JSON.parse(f.previous['state.json']);j.steps['native-initial'].result={done:true};f.previous['state.json']=json(j);f.inputs['state.json']=json(j)}],
 ['wrong new claim scope',f=>{const j=JSON.parse(f.inputs['reclaim-claim-receipt.json']);j.scope='PROD';f.inputs['reclaim-claim-receipt.json']=json(j)}],
 ['same old and new token',f=>{const j=JSON.parse(f.inputs['reclaim-claim-receipt.json']);j.task.lease_token=oldToken;f.inputs['reclaim-claim-receipt.json']=json(j)}],
 ['new lease too short',f=>{const j=JSON.parse(f.inputs['reclaim-claim-receipt.json']);j.task.lease_until='2026-12-03T15:05:00Z';f.inputs['reclaim-claim-receipt.json']=json(j)}],
 ['missing current claim receipt',f=>{const j=JSON.parse(f.inputs['reclaim-claim-receipt.json']);delete j.currentClaimReceiptId;f.inputs['reclaim-claim-receipt.json']=json(j)}],
 ['changed verified server fence',f=>{const j=JSON.parse(f.inputs['reclaim-server-readback.json']);j.leaseFenceSha256='e'.repeat(64);f.inputs['reclaim-server-readback.json']=json(j)}],
 ['wrong lineage hash',f=>{const j=JSON.parse(f.inputs['reclaim-root-release.json']);j.originalJournalSha256='e'.repeat(64);f.inputs['reclaim-root-release.json']=json(j)}],
 ['custodian attested wrong successor',f=>{const j=JSON.parse(f.inputs['reclaim-claim-receipt.json']);j.attestedSuccessorJournalSha256='e'.repeat(64);f.inputs['reclaim-claim-receipt.json']=json(j)}],
 ['readback changed current claim',f=>{const j=JSON.parse(f.inputs['reclaim-server-readback.json']);j.currentClaimReceiptId='changed';f.inputs['reclaim-server-readback.json']=json(j)}],
 ['readback changed evidence hash',f=>{const j=JSON.parse(f.inputs['reclaim-server-readback.json']);j.custodianEvidenceSha256='e'.repeat(64);f.inputs['reclaim-server-readback.json']=json(j)}]
])test('retry1 custody fails closed: '+n,()=>{
 const f=fixture();m(f);
 assert.throws(()=>inspectRetry1CustodyBytes(f.inputs,f.previous,{now:NOW}),/B00106_(RETRY1_CUSTODY|ROOT_CUSTODY|OVERLAY)_/);
});
