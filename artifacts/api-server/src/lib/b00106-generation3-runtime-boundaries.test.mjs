import test from 'node:test';
import assert from 'node:assert/strict';
import {assertGeneration3LockedCheckpoint,createGeneration3LifecycleRuntime,readSuccessorResultRegistry} from './b00106-successor-lifecycle.mjs';
import {inspectGeneration3ReceiverCheckpoint,assertGeneration3ReceiverBindsCurrentState} from './b00106-generation3-receiver-checkpoint.mjs';
import {readB00106Generation3ReceiverProof,requireB00106Generation3ReceiverProof} from './b00106-successor-checkpoint-client.mjs';
import {readAuthenticatedGeneration3Receiver} from '../../../../scripts/dev/b00106-generation3-root-receiver.mjs';
import {generation3Identity} from './b00106-generation3-atomic-reservation.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
const i=generation3Identity(),h='a'.repeat(64),now=Date.parse('2026-12-22T15:00:00.000Z'),iso=t=>new Date(t).toISOString();
const receipt='ec7dd1f7-556d-4acb-abba-6f5dce6255d9',disposition='ec7dd1f7-556d-4acb-abba-6f5dce6255da',result='ec7dd1f7-556d-4acb-abba-6f5dce6255db';
const settings={review:{prNumber:560,candidateSha:'1'.repeat(40),expectedMergeSha:'2'.repeat(40)},consent:{deadline:iso(now+3600000)}};
const config={releaseId:'g3-test',provider:'openai',model:'qa-model',node:'C:\\qa\\node.exe',sourceCommit:settings.review.candidateSha};
const ng={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const phaseBundleSha256={initial:h,solve:'b'.repeat(64),execute:'c'.repeat(64)};
function cp(){return {reservation:{receiptId:receipt,reservationSha256:h,payload:{candidateSha:settings.review.candidateSha,mergeSha:settings.review.expectedMergeSha,
 priorDispositionEventId:disposition,priorDispositionSha256:h,exclusionSha256:h}},state:{status:'WAITING_FOR_ACK',eventCount:6},custody:{exclusionSha256:h},reviewEvidenceSha256:h}}
function receiver(){return {kind:'B00106_GENERATION3_RECEIVER_READBACK_V3',generation:3,environment:'CST-DEV',successorId:i.bridgeJobId,parentBridgeId:i.parentBridgeId,
 candidateSha:settings.review.candidateSha,mergeSha:settings.review.expectedMergeSha,configSha256:evidenceHash(config),exclusionSha256:h,reservationSha256:h,
 priorDispositionEventId:disposition,priorDispositionSha256:h,phaseBundleSha256,archiveManifestSha256:evidenceHash(phaseBundleSha256),adminReceiptSha256:h,
 failureProofHash:h,solutionProofHash:h,executionProofHash:h,resultReceiptId:result,callbackId:i.callbackId,summaryHash:h,observedAt:iso(now-100),
 independentDbAuthenticated:true,rootCustodyVerified:true,nativeAndQaCrossMatched:true,syntheticNativeAllowed:false,...ng}}
test('G3 post-lock observer snapshot must retain phase receipt review and stable custody',()=>{
 const before=cp(),after=cp(),o={before,after,lockedStatus:'WAITING_FOR_ACK',lockedEventCount:6,lockedReceiptId:receipt,lockedReservationHash:h};
 assert.equal(assertGeneration3LockedCheckpoint(o),after);
 for(const change of [x=>x.after.state.eventCount=5,x=>x.after.state.status='RUNNING',x=>x.after.reservation.receiptId=result,
 x=>x.after.custody.exclusionSha256='b'.repeat(64),x=>x.after.reviewEvidenceSha256='b'.repeat(64),x=>x.lockedEventCount=5]){
  const x=structuredClone(o);change(x);assert.throws(()=>assertGeneration3LockedCheckpoint(x),/LOCKED_CHECKPOINT_CHANGED/);
 }
});
test('G3 receiver requires exact native archive result and independent custody; terminal is distinct',()=>{
 const p=inspectGeneration3ReceiverCheckpoint(receiver(),settings,config,false,now);
 assert.equal(assertGeneration3ReceiverBindsCurrentState(p,cp(),now),p);
 assert.equal(p.grantsAck,false);
 for(const change of [x=>x.syntheticNativeAllowed=true,x=>x.rootCustodyVerified=false,x=>x.independentDbAuthenticated=false,x=>x.grantsAck=true,
 x=>x.callbackId='other',x=>x.archiveManifestSha256='b'.repeat(64),x=>x.observedAt=iso(now-120001),x=>x.configSha256=h,x=>x.priorDispositionEventId='wrong']){
  const x=structuredClone(receiver());change(x);assert.throws(()=>inspectGeneration3ReceiverCheckpoint(x,settings,config,false,now));
 }
 const c=cp();c.state.eventCount=5;assert.throws(()=>assertGeneration3ReceiverBindsCurrentState(p,c,now));
 const terminal={...receiver(),kind:'B00106_GENERATION3_FINAL_READBACK_V3',ackReceiptId:'ec7dd1f7-556d-4acb-abba-6f5dce6255dc',
 acceptanceReceiptId:'ec7dd1f7-556d-4acb-abba-6f5dce6255dd',acceptanceProofHash:h,bridgeStatus:'COMPLETED',logicalStatus:'PASS',eventCount:8};
 assert.equal(inspectGeneration3ReceiverCheckpoint(terminal,settings,config,true,now).eventCount,8);
 assert.throws(()=>inspectGeneration3ReceiverCheckpoint(terminal,settings,config,false,now));
 assert.throws(()=>assertGeneration3ReceiverBindsCurrentState(terminal,cp(),now));
 assert.throws(()=>inspectGeneration3ReceiverCheckpoint({...terminal,ackReceiptId:result},settings,config,true,now));
});
test('all actual entrypoints deny fixture calls and forged root receiver proofs',async()=>{
 let queries=0;const client={query(){queries++;throw Error('unexpected query')}};
 assert.throws(()=>createGeneration3LifecycleRuntime({client,authority:cp()}),/RUNTIME_DEFAULT_OFF/);
 await assert.rejects(readSuccessorResultRegistry({client,config,rootGeneration3Plan:cp().reservation}),/ROOT_READ_DEFAULT_OFF/);
 await assert.rejects(readB00106Generation3ReceiverProof(),/RECEIVER_DEFAULT_OFF/);
 await assert.rejects(readAuthenticatedGeneration3Receiver(),/ROOT_DEFAULT_OFF/);
 await assert.rejects(readAuthenticatedGeneration3Receiver({client}),/ROOT_DEFAULT_OFF/);
 assert.throws(()=>requireB00106Generation3ReceiverProof(receiver(),cp()),/AUTHENTICATED_RECEIVER_REQUIRED/);
 assert.equal(queries,0);
});
