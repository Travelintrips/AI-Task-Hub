import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {generation3ContinuationNamespace} from './b00106-generation3-forward-source.mjs';
import {inspectContinuationCheckpointBinding} from './b00106-generation3-continuation-history.mjs';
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
