import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {generation3ContinuationNamespace} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
import {G3_OLD_NATIVE_RUN,G3_OLD_NATIVE_SESSION} from './b00106-generation3-continuation-worker.mjs';
import {inspectGeneration3ContinuationReceiverBinding} from './b00106-generation3-continuation-receiver.mjs';
function fixture(terminal=false){
 const context={reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,oldClaimReceiptId:randomUUID(),newClaimReceiptId:randomUUID(),oldLeaseFenceHash:'a'.repeat(64),newLeaseFenceHash:'b'.repeat(64),noEffectReceiptSha256:'c'.repeat(64)};
 const n=generation3ContinuationNamespace(context),native={runId:randomUUID(),result:{meta:{agentMeta:{terminalReceipt:{sessionId:randomUUID()}}}}};
 const failureProof={normalClaimReceiptId:context.newClaimReceiptId,leaseFenceHash:context.newLeaseFenceHash,native,report:{release:{leaseFenceHash:context.newLeaseFenceHash}},observation:{exitCode:65}};
 const registry={successorId:G3_REPAIR.successorId,reservationSha256:G3_REPAIR.reservationSha256,bridgeStatus:terminal?'COMPLETED':'WAITING_FOR_ACK',eventCount:terminal?8:6,physicalEventCount:terminal?10:8,continuationContext:context,failureProof,resultReceiptId:randomUUID()};
 const receipt={continuationBindingSha256:n.bindingSha256,noEffectReceiptSha256:context.noEffectReceiptSha256,reservationSha256:registry.reservationSha256,resultReceiptId:registry.resultReceiptId};
 return {registry,receipt,context,initialReadback:{continuationBindingSha256:n.bindingSha256,parsed:{native,report:failureProof.report,observation:failureProof.observation}}};
}
test('continuation receiver binds logical and physical count, actual new claim and no-effect receipt without authority',()=>{
 for(const terminal of [false,true]){
  const v=fixture(terminal),out=inspectGeneration3ContinuationReceiverBinding(v);
  assert.equal(out.physicalEventCount,terminal?10:8);
  assert.equal(out.logicalEventCount,terminal?8:6);
  for(const k of ['independentDbAuthenticated','rootCustodyVerified','grantsReservation','grantsClaim','grantsExecution','grantsAck'])assert.equal(out[k],false);
 }
});
test('continuation receiver rejects old claim, stale lease, old run/session, unrelated receipt and hidden physical events',()=>{
 for(const change of [
  v=>v.registry.failureProof.normalClaimReceiptId=v.context.oldClaimReceiptId,
  v=>v.registry.failureProof.leaseFenceHash=v.context.oldLeaseFenceHash,
  v=>v.registry.failureProof.report.release.leaseFenceHash=v.context.oldLeaseFenceHash,
  v=>v.registry.failureProof.native.runId=G3_OLD_NATIVE_RUN,
  v=>v.registry.failureProof.native.result.meta.agentMeta.terminalReceipt.sessionId=G3_OLD_NATIVE_SESSION,
  v=>v.registry.physicalEventCount=6,v=>v.receipt.noEffectReceiptSha256='d'.repeat(64),
  v=>v.receipt.continuationBindingSha256='d'.repeat(64),v=>v.receipt.resultReceiptId=randomUUID(),
  v=>v.initialReadback.continuationBindingSha256='d'.repeat(64),v=>v.initialReadback.parsed={...v.initialReadback.parsed,observation:{exitCode:0}},
  v=>v.registry.continuationContext={...v.context,newClaimReceiptId:randomUUID()}
 ]){const v=fixture();change(v);assert.throws(()=>inspectGeneration3ContinuationReceiverBinding(v),/EXACT_CHAIN/)}
});
