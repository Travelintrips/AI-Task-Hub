import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assertGeneration3LockedCheckpoint} from './b00106-successor-lifecycle.mjs';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {generation3ContinuationNamespace} from './b00106-generation3-forward-source.mjs';
import {inspectContinuationCheckpointBinding,inspectGeneration3ContinuationLease} from './b00106-generation3-continuation-history.mjs';
const expected={reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,noEffectReceiptSha256:'a'.repeat(64)};
function state(terminal=false){
 const continuationContext={...expected,oldClaimReceiptId:randomUUID(),newClaimReceiptId:randomUUID(),oldLeaseFenceHash:'b'.repeat(64),newLeaseFenceHash:'c'.repeat(64)};
 const n=generation3ContinuationNamespace(continuationContext);
 return {reservationSha256:expected.reservationSha256,receiptId:expected.receiptId,continuationContext,continuationBindingSha256:n.bindingSha256,
  eventCount:terminal?8:6,physicalEventCount:terminal?10:8,status:terminal?'COMPLETED':'WAITING_FOR_ACK'};
}
test('continuation checkpoint requires selected receipt and explicit physical count at receiver and final readback',()=>{
 for(const terminal of [false,true]){
  const s=state(terminal),r=inspectContinuationCheckpointBinding(s,expected,{terminal});
  assert.equal(r.physicalEventCount,terminal?10:8);
  assert.throws(()=>inspectContinuationCheckpointBinding(s,undefined,{terminal}),/CHECKPOINT_BINDING/);
  assert.throws(()=>inspectContinuationCheckpointBinding(s,expected,{terminal:!terminal}),/CHECKPOINT_BINDING/);
 }
});
test('continuation checkpoint denies hidden events, altered claim fence or no-effect digest',()=>{
 for(const change of [
  s=>s.physicalEventCount=6,s=>s.eventCount=8,s=>s.continuationBindingSha256='d'.repeat(64),
  s=>s.continuationContext.newLeaseFenceHash='d'.repeat(64),s=>s.continuationContext.noEffectReceiptSha256='d'.repeat(64),
  s=>s.receiptId=randomUUID(),s=>s.status='RUNNING'
 ]){const s=state();change(s);assert.throws(()=>inspectContinuationCheckpointBinding(s,expected),/B00106_/)}
});

test('four-event continuation readback independently binds current DB fence and exact lease',()=>{
 const s=state();s.eventCount=2;s.physicalEventCount=4;s.status='RUNNING';
 const received='2026-12-23T11:00:00.000Z',expiry='2026-12-23T11:10:00.000Z',deadline='2026-12-23T11:20:00.000Z';
 const args={history:s,row:{eventCount:4,status:'RUNNING',hasLease:true,leaseUntil:expiry},
 claim:{id:s.continuationContext.newClaimReceiptId,received_at:received,payload:{leaseFenceHash:s.continuationContext.newLeaseFenceHash}},leaseFenceHash:s.continuationContext.newLeaseFenceHash,deadline};
 assert.equal(inspectGeneration3ContinuationLease(args),expiry);
 // The INSERT uses GREATEST(transaction clock, clock_timestamp()), so the
 // event may be a few milliseconds later than lease creation.
 assert.equal(inspectGeneration3ContinuationLease({...args,claim:{...args.claim,received_at:'2026-12-23T11:00:00.005Z'}}),expiry);
 for(const patch of [{leaseFenceHash:'d'.repeat(64)},{deadline:received},{row:{...args.row,leaseUntil:received}},{row:{...args.row,leaseUntil:'2026-12-23T11:10:00.001Z'}},{claim:{...args.claim,id:randomUUID()}}])
  assert.throws(()=>inspectGeneration3ContinuationLease({...args,...patch}),/CONTINUATION_LEASE_BINDING/);
 assert.throws(()=>inspectContinuationCheckpointBinding(s,expected),/CHECKPOINT_BINDING/);
 s.continuationLeaseExpiresAt=expiry;
 assert.equal(inspectContinuationCheckpointBinding(s,expected).physicalEventCount,4);
});

test('post-lock continuation checkpoint denies a changed DB lease expiry',()=>{
 const s=state();s.eventCount=2;s.physicalEventCount=4;s.status='RUNNING';s.continuationLeaseExpiresAt='2026-12-23T11:10:00.000Z';
 const cp={state:s,reservation:{receiptId:s.receiptId,reservationSha256:s.reservationSha256},custody:{exclusionSha256:'f'.repeat(64)},reviewEvidenceSha256:'e'.repeat(64)};
 const lock={before:cp,after:structuredClone(cp),lockedStatus:'RUNNING',lockedEventCount:2,lockedPhysicalEventCount:4,lockedReceiptId:s.receiptId,lockedReservationHash:s.reservationSha256,lockedLeaseExpiresAt:s.continuationLeaseExpiresAt};
 assert.equal(assertGeneration3LockedCheckpoint(lock),lock.after);
 assert.throws(()=>assertGeneration3LockedCheckpoint({...lock,lockedLeaseExpiresAt:'2026-12-23T11:11:00.000Z'}),/LOCKED_CHECKPOINT_CHANGED/);
 const after=structuredClone(cp);after.state.continuationLeaseExpiresAt='2026-12-23T11:11:00.000Z';
 assert.throws(()=>assertGeneration3LockedCheckpoint({...lock,after}),/LOCKED_CHECKPOINT_CHANGED/);
});
