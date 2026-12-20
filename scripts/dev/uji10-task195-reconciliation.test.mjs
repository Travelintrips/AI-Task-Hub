import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { SCOPE, sourceSigningBytes, receiverSigningBytes, verifyRecoveredSource, verifyRecoveredReceiver } from './uji10-task195-reconciliation.mjs';

// All private keys are ephemeral fixtures. None is a real trust enrollment.
const now = Date.parse('2026-12-20T08:38:00.000Z');
const at = delta => new Date(now+delta).toISOString();
const source = generateKeyPairSync('ed25519'), receiver = generateKeyPairSync('ed25519');
const fp = key => createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
const scope = {...SCOPE,sessionId:'25cf327b-208e-4a0a-8f62-6d56897c749c',runId:'uji10-195-fixture-run',
  resultSha256:'b'.repeat(64),sourceLogSha256:'c'.repeat(64)};
const trust = { ...scope, environment:'CST-DEV', enabled:true, companyId:'default',taskId:195,
  sourcePublicKey:source.publicKey.export({type:'spki',format:'pem'}),
  receiverPublicKey:receiver.publicKey.export({type:'spki',format:'pem'}),
  sourceFingerprint:fp(source.publicKey), receiverFingerprint:fp(receiver.publicKey) };
const ledger = { runId:scope.runId,sessionId:scope.sessionId,environment:'CST-DEV', companyId:'default', taskId:195, taskNumber:SCOPE.taskNumber,
  bindingId:'1290d9ee-d572-46eb-872a-05ae7dc9948b',nonce:'e'.repeat(64),
  dispatched:false, originalExecutionId:null, challengeIssuedAt:at(-60000), challengeExpiresAt:at(60000),
  status:'RECONCILIATION_PENDING',sourceProofSha256:null,resultReceiptId:null,ackReceiptId:null };
const sourcePayload = {kind:'UJI10_OPENCLAW_AUTHENTICATED_HISTORY_V1',...scope,
 bindingId:ledger.bindingId,nonce:ledger.nonce,observedAt:at(-40000),signedAt:at(-39000),
 requestCount:1,assistantResultCount:1,hasActiveRun:false,provenance:'AUTHENTICATED_GATEWAY_READBACK'};
const signed = (payload,bytes,key) => ({payload,signature:sign(null,bytes(payload),key).toString('base64url')});
const src = p => signed(p,sourceSigningBytes,source.privateKey);
const rec = p => signed(p,receiverSigningBytes,receiver.privateKey);
const sourceProof=src(sourcePayload);
const sourceArgs={trust,ledger,sourceProof,now};
const approved=verifyRecoveredSource(sourceArgs);
const pending={...ledger,status:'WAITING_FOR_ACK',sourceProofSha256:approved.sourceProofSha256,
 resultReceiptId:'446eea9e-9835-4ccd-a533-1de055ed6ffe',resultPersistedAt:at(-30000)};
const receiverPayload={ kind:'UJI10_INDEPENDENT_RECEIVER_READBACK_V1',...scope,
 bindingId:pending.bindingId,nonce:pending.nonce,sourceProofSha256:pending.sourceProofSha256,
 resultReceiptId:pending.resultReceiptId,verifiedAt:at(-20000),dispatched:false,
 verification:'PERSISTED_RESULT_AND_SOURCE_MATCH' };
const receiverProof=rec(receiverPayload);
const ackArgs={trust,ledger:pending,sourceProof,receiverProof,now};

test('valid signed fixture can only propose WAITING_FOR_ACK',()=> {
 assert.equal(approved.nextStatus,'WAITING_FOR_ACK'); assert.equal(approved.finalAckVerified,false);
 assert.equal(approved.dispatched,false);
});
test('valid separately signed receiver fixture is eligible, never durable ACK',()=> {
 const r=verifyRecoveredReceiver(ackArgs); assert.equal(r.eligibleForAtomicAck,true);
 assert.equal(r.finalAckVerified,false); assert.equal(r.dispatched,false);
});
for (const [name,p,pattern] of [
 ['wrong task',{taskId:194},/SCOPE/], ['wrong tenant',{companyId:'other'},/SCOPE/],
 ['wrong environment',{environment:'PROD'},/SCOPE/], ['wrong run',{runId:'alternate'},/SCOPE/],
 ['wrong checkpoint',{checkpoint:'alternate'},/SCOPE/], ['changed result',{result:'other'},/SCOPE/],
 ['changed result digest',{resultSha256:'a'.repeat(64)},/SCOPE/],
 ['changed source log digest',{sourceLogSha256:'a'.repeat(64)},/SCOPE/],
 ['wrong nonce',{nonce:'0'.repeat(64)},/BINDING/], ['wrong binding',{bindingId:pending.resultReceiptId},/BINDING/],
 ['active run',{hasActiveRun:true},/EVIDENCE/], ['duplicate requests',{requestCount:2},/EVIDENCE/],
 ['duplicate result',{assistantResultCount:2},/EVIDENCE/],
 ['untrusted local report',{provenance:'LOCAL_GATEWAY_READBACK_ONLY'},/EVIDENCE/],
 ['old source observation',{observedAt:at(-61000)},/STALE/],
 ['future signed time',{signedAt:at(1000)},/STALE/],
]) test('source rejects '+name,()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,sourceProof:src({...sourcePayload,...p})}),pattern));
test('actual unsigned readback shape cannot be a signed source receipt',()=> assert.throws(()=>verifyRecoveredSource({...sourceArgs,sourceProof:{payload:sourcePayload,signature:''}}),/SIGNATURE_REQUIRED/));
test('changed post-signing payload',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,sourceProof:{...sourceProof,payload:{...sourcePayload,requestCount:2}}}),/SIGNATURE_INVALID/));
test('wrong signer',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,sourceProof:signed(sourcePayload,sourceSigningBytes,receiver.privateKey)}),/SIGNATURE_INVALID/));
test('unconfigured trust',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,trust:{...trust,enabled:false}}),/DEV_SCOPE/));
test('PROD trust',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,trust:{...trust,environment:'production'}}),/DEV_SCOPE/));
test('same signer and receiver key forbidden',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,trust:{...trust,receiverPublicKey:trust.sourcePublicKey,receiverFingerprint:trust.sourceFingerprint}}),/CUSTODY/));
test('unpinned receiver key forbidden',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,trust:{...trust,receiverFingerprint:'1'.repeat(64)}}),/CUSTODY/));
test('expired ledger challenge',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,now:now+61000}),/EXPIRED/));
test('existing original execution not represented as a recovered run',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,ledger:{...ledger,originalExecutionId:ledger.bindingId}}),/BINDING/));
test('source replay cannot enter pending receipt',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,ledger:pending}),/ALREADY/));
for (const [name,p,pattern] of [
 ['wrong task',{taskId:196},/SCOPE/], ['wrong receipt',{resultReceiptId:ledger.bindingId},/EVIDENCE/],
 ['wrong digest',{sourceProofSha256:'a'.repeat(64)},/EVIDENCE/],
 ['wrong verification',{verification:'SELF_ASSERTED'},/EVIDENCE/],
 ['false dispatch claim',{dispatched:true},/EVIDENCE/],
 ['verification before persistence',{verifiedAt:at(-35000)},/STALE/],
 ['future receiver time',{verifiedAt:at(1000)},/STALE/],
]) test('receiver rejects '+name,()=>assert.throws(()=>verifyRecoveredReceiver({...ackArgs,receiverProof:rec({...receiverPayload,...p})}),pattern));
test('source cannot sign receiver receipt',()=>assert.throws(()=>verifyRecoveredReceiver({...ackArgs,receiverProof:signed(receiverPayload,receiverSigningBytes,source.privateKey)}),/SIGNATURE_INVALID/));
test('source receipt is read from ledger, not claimed by caller',()=>assert.throws(()=>verifyRecoveredReceiver({...ackArgs,ledger:{...pending,sourceProofSha256:'0'.repeat(64)}}),/SOURCE_RECEIPT_MISMATCH/));
test('ACK replay refused after persisted ACK',()=>assert.throws(()=>verifyRecoveredReceiver({...ackArgs,ledger:{...pending,ackReceiptId:ledger.bindingId}}),/RECEIVER_STATE/));
test('ACK refused before persisted result',()=>assert.throws(()=>verifyRecoveredReceiver({...ackArgs,ledger}),/RECEIVER_STATE/));
test('unknown fields denied',()=>assert.throws(()=>verifyRecoveredSource({...sourceArgs,sourceProof:{...sourceProof,payload:{...sourcePayload,finalAckVerified:true}}}),/SHAPE/));
