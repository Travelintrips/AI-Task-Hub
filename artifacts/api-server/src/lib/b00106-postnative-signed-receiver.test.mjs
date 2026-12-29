import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash,generateKeyPairSync,sign} from 'node:crypto';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {B006_BATCH,B006_JOB} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {reviewB00106PostnativeIndependentReceiver as crossReview}
 from './b00106-postnative-independent-receiver.mjs';
import {makeSyntheticB00106AckFixture as fixture}
 from './b00106-postnative-independent-receiver-fixture.mjs';
import {b00106AckEventsSha256,b00106PostnativeReceiverSigningBytes,
 inspectB00106PostnativeSignedAck as inspect}
 from './b00106-postnative-signed-receiver.mjs';

import {makeSignedAckFixture as make} from './b00106-postnative-signed-ack-fixture.mjs';
const publicArgs=a=>Object.fromEntries([
 'preflight','eventRows','observed','receiver','observerAttestation',
 'receiverAttestation','trustedPins','now'].map(k=>[k,a[k]]));
test('two distinct pinned Ed25519 ACK signers cross-bind independent events and original observations; do not ACK',()=>{
 const a=make(),r=inspect(publicArgs(a));
 assert.equal(r.kind,'B00106_POSTNATIVE_SIGNED_ACK_PRECHECK');
 assert.equal(r.receiverEd25519SignatureVerified,true);
 assert.equal(r.observerEd25519SignatureVerified,true);
 assert.equal(r.distinctServerPinnedKeys,true);
 assert.equal(r.dbHistorySha256,a.common.dbHistorySha256);
 assert.equal(r.observedSha256,a.common.observedSha256);
 for(const k of ['independentDataOriginVerified','dedicatedReceiverDbRoleVerified',
  'nonceAtomicallyConsumed','ackIssued','ownerAccepted',
  'grantsClaim','grantsExecution','grantsResult','grantsAck'])assert.equal(r[k],false);
 assert.equal(r.releaseDecision,'NO_GO');
 assert.equal(r.signature,undefined);
 assert.equal(r.eventId,undefined);
 assert.equal(r.accepted,undefined);
});
test('database Date objects and ISO strings have an identical canonical event hash',()=>{
 const a=make(),fromIso=b00106AckEventsSha256(a.eventRows);
 const fromDate=b00106AckEventsSha256(a.eventRows.map(e=>({
  ...e,received_at:new Date(e.received_at)
 })));
 assert.equal(fromIso,fromDate);
});
test('only distinct domains can sign their exact role; swapping signatures is rejected',()=>{
 const a=make();
 const x=publicArgs(a);
 x.observerAttestation={...x.observerAttestation,
  signature:a.receiverAttestation.signature};
 assert.throws(()=>inspect(x),/SIGNATURE_INVALID/);
});
const cases=[
 ['no pinned trust',a=>delete a.trustedPins],
 ['same observer and receiver SPKI',a=>a.trustedPins.receiver={...a.trustedPins.observer}],
 ['wrong pin fingerprint',a=>a.trustedPins.observer.spkiSha256='f'.repeat(64)],
 ['wrong observer public key',a=>a.trustedPins.observer.publicKeyPem=a.second.publicKeyPem],
 ['self supplied public key in signature',a=>a.observerAttestation.publicKeyPem=a.first.publicKeyPem],
 ['wrong observer signature',a=>a.observerAttestation.signature='A'.repeat(86)],
 ['wrong receiver signature',a=>a.receiverAttestation.signature='A'.repeat(86)],
 ['different nonce pair',a=>a.receiverAttestation.claims.nonce=randomBytes(32).toString('base64url')],
 ['different issuedAt',a=>a.receiverAttestation.claims.issuedAt=new Date(a.now).toISOString()],
 ['expired proof window',a=>a.now+=121000],
 ['future proof window',a=>a.now-=180000],
 ['wrong source commit',a=>a.observerAttestation.claims.sourceCommit='a'.repeat(40)],
 ['wrong receiver claim',a=>a.receiverAttestation.claims.receiver='producer'],
 ['wrong generation',a=>a.observerAttestation.claims.generationId='00000000-0000-4000-8000-000000000999'],
 ['wrong result receipt',a=>a.receiverAttestation.claims.resultReceiptId='00000000-0000-4000-8000-000000000999'],
 ['wrong callback',a=>a.receiverAttestation.claims.callbackId='foreign'],
 ['wrong native observation hash',a=>a.observerAttestation.claims.observedSha256='f'.repeat(64)],
 ['wrong event history hash',a=>a.receiverAttestation.claims.dbHistorySha256='f'.repeat(64)],
 ['forged event in DB readback',a=>a.eventRows[14].event_id='b00106-result:forged'],
 ['nonce replay recorded before ACK',a=>a.eventRows.push({...a.eventRows[14],
  id:'00000000-0000-4000-8000-000000000999',kind:'CALLBACK_ACK'})],
 ['changed observed solver file',a=>a.observed.solve.observation.solutionBytes+=' '],
 ['missing observed execute',a=>delete a.observed.execute],
 ['changed result summary',a=>a.preflight.proofs.execution.summary+=' '],
 ['wrong receiver principal',a=>a.receiver='gpt02-dev'],
 ['missing receiver',a=>delete a.receiver],
 ['untrusted extra signed claim',a=>a.observerAttestation.claims.ownerAccepted=true],
 ['no actual receiver signature',a=>delete a.receiverAttestation]
];
for(const [label,change] of cases)test('reject signed ACK attack: '+label,()=>{
 const a=make();change(a);
 assert.throws(()=>inspect(publicArgs(a)),/B00106_(POSTNATIVE_(SIGNED_RECEIVER|RECEIVER|SOLVER_BRIDGE)_|PROOF_INTEGRITY_MISMATCH|OBSERVED_SOLUTION_MISMATCH)/);
});
test('signing fields are exactly bounded to CST-DEV B001-06, not PROD or other jobs',()=>{
 const a=make();
 assert.throws(()=>b00106PostnativeReceiverSigningBytes('receiver',{
  ...a.receiverAttestation.claims,environment:'PROD'
 }),/SIGNING_CLAIMS_NOT_CANONICAL_OR_SCOPED/);
 assert.throws(()=>b00106PostnativeReceiverSigningBytes('wrong',a.receiverAttestation.claims),
  /SIGNING_CLAIMS_NOT_CANONICAL_OR_SCOPED/);
});
