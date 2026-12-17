import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectReclaimCandidate} from './b00106-expired-reclaim-contract.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex'),at=Date.parse('2026-12-03T11:36:00Z');
const bridge='978fd789-c82f-487a-8a6c-ba5039f0bf5c',batch='cca69bba-0582-474b-aec8-1c478afbf09e',token='00000000-0000-4000-8000-000000000101',receipt='529acb15-d33b-418f-8606-baee7689504c';
const absent=['initial-native-intent.json','initial-native.stdout.json','initial-native.capture.json','initial-native.receipt.json','attempt1.json','attempt2.json','original.json','solution.json'];
function fixture(){
 const observation={db:{observedAt:'2026-12-03T11:35:50Z',batch:{batchId:batch,jobKey:'B001-06',status:'PENDING',evidenceCount:0,bridgeJobId:bridge},
 bridge:{id:bridge,source:'OPENCLAW',status:'RUNNING',owner:'gpt02-dev',leaseUntil:'2026-12-03T11:26:09Z',callbackId:null,callbackReceivedAt:null,resultVerifiedAt:null},
 outbox:{status:'DELIVERED',triggerJobKey:'B001-05'},
 events:[{kind:'JOB_CREATED',sender:'OPENCLAW'},{kind:'JOB_CLAIMED',sender:'gpt02-dev',id:receipt,eventId:'claimed:'+token}]},
 dell:{observedAt:'2026-12-03T11:35:50Z',bridgeJobId:bridge,nativeProcessCount:0,files:[{name:'initial-instruction.json',sha256:'a'.repeat(64)}],vpsInstructionSha256:'a'.repeat(64),verifiedAbsent:[...absent]},
 journal:{steps:{register:{result:{task:{id:bridge}}},'dispatch-claim':{intent:true},'dispatch-confirm':{result:{confirmed:true}},'initial-claim':{intent:true,result:{accepted:true,task:{id:bridge,owner:'gpt02-dev',status:'RUNNING',lease_until:'2026-12-03T11:26:09Z'}}},'native-initial':{intent:true,handoff:{pending:true,phase:'initial',stage:'DELL_HANDOFF_READY',instructionHash:'a'.repeat(64)}}}}};
 const original={bridgeId:bridge,sourceCommit:'3f4fd7d8bdfd9254e987b462eb93dc56da718299',worker:'gpt02-dev',claimReceiptId:receipt,token,leaseUntil:observation.db.bridge.leaseUntil};
 const root={kind:'B00106_ROOT_NO_EFFECT_REVIEW',originalClaimReceiptId:receipt,fenceHash:sha(token),instructionSha256:'a'.repeat(64),journalSha256:'b'.repeat(64),dbEvidenceSha256:'c'.repeat(64),reviewedAt:'2026-12-03T11:35:53Z'};
 const owner={kind:'B00106_OWNER_NO_EFFECT_APPROVAL',batchId:batch,bridgeId:bridge,claimReceiptId:receipt,rootReviewHash:sha(JSON.stringify(root)),approvedAt:'2026-12-03T11:35:55Z',nonce:'00000000-0000-4000-8000-000000000102'};
 return {observation,original,root,owner};
}
test('microsecond DB readback and millisecond original receipt remain observation-only',()=>{const f=fixture();f.observation.db.bridge.leaseUntil='2026-12-03T11:26:09.000516+00:00';f.observation.journal.steps['initial-claim'].result.task.lease_until='2026-12-03T11:26:09.000Z';f.original.leaseUntil='2026-12-03T11:26:09.000Z';const r=inspectReclaimCandidate(f,at);assert.equal(r.grantsClaim,false);assert.equal(r.grantsExecution,false);assert.equal(r.grantsAck,false)});
test('eligible source evidence NEVER authorizes claim',()=>{const r=inspectReclaimCandidate(fixture(),at);assert.equal(r.grantsClaim,false);assert.equal(r.grantsExecution,false);assert.equal(r.grantsAck,false);assert.equal(r.serverCASRequired,true)});
for(const [name,mutate] of [
['extra claim',f=>f.observation.db.events.push({...f.observation.db.events[1]})],
['original token mismatch',f=>f.original.token='00000000-0000-4000-8000-000000000199'],
['one-millisecond original lease mismatch',f=>f.original.leaseUntil='2026-12-03T11:26:09.001Z'],
['wrong original receipt',f=>f.original.claimReceiptId='00000000-0000-4000-8000-000000000199'],
['root proof stale',f=>f.root.reviewedAt='2026-12-03T11:20:00Z'],
['bad root fence',f=>f.root.fenceHash='f'.repeat(64)],
['missing owner',f=>delete f.owner],
['owner approval stale',f=>f.owner.approvedAt='2026-12-03T11:20:00Z'],
['owner wrong receipt',f=>f.owner.claimReceiptId='00000000-0000-4000-8000-000000000199'],
['owner wrong root hash',f=>f.owner.rootReviewHash='f'.repeat(64)],
['reused lease nonce',f=>f.owner.nonce=token],
['native intent exists',f=>f.observation.dell.files.push({name:'initial-native-intent.json'})],
['active process',f=>f.observation.dell.nativeProcessCount=1],
['batch already pass',f=>f.observation.db.batch.status='PASS'],
['callback present',f=>f.observation.db.bridge.callbackId='unexpected'],
['original journal receipt not accepted',f=>f.observation.journal.steps['initial-claim'].result.accepted=false]
])test('fail closed '+name,()=>{const f=fixture();mutate(f);assert.throws(()=>inspectReclaimCandidate(f,at),/B00106_/)});
