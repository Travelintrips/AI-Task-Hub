import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {iso} from './b00106-postnative-generation-test-fixture.mjs';
import {postnativeStableDbReadbackSha256,
 verifyPostnativeSignedProvenance as verify} from
 './b00106-postnative-signed-provenance.mjs';
import {make} from './b00106-postnative-signed-fixture.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
test('two distinct scoped Ed25519 attestations verify the same generation but NEVER authorize result',async()=>{
 const {args}=await make();
 const r=verify(args);
 assert.equal(r.kind,'B00106_POSTNATIVE_SIGNED_PROVENANCE_REVIEW');
 assert.equal(r.nativeObserverSignatureVerified,true);
 assert.equal(r.independentCustodianSignatureVerified,true);
 assert.equal(r.distinctPinnedSignerKeysVerified,true);
 assert.equal(r.serverDedicatedDbPrincipalVerified,false);
 assert.equal(r.nonceAtomicallyConsumed,false);
 assert.equal(r.workerFailureAccepted,false);
 assert.equal(r.receiverAckVerified,false);
 for(const k of ['grantsClaim','grantsExecution','grantsResult','grantsAck'])
  assert.equal(r[k],false);
 assert.equal(r.releaseDecision,'NO_GO');
 assert.equal(r.leaseToken,undefined);
 assert.equal(r.signedPrivateKey,undefined);
});
test('model outcome BLOCKED is not promoted by correct signatures or numeric tool exit65',async()=>{
 const {args}=await make('BLOCKED');
 assert.throws(()=>verify(args),/B00106_POSTNATIVE_SIGNED_PROVENANCE_NATIVE_FAILURE_NOT_PROVEN/);
});
test('two fresh readbacks of the same claim share signed facts but retain different observation timestamps',async()=>{
 const {args}=await make();
 const original=args.bundle.currentDbReadback;
 const later={...original,observedAt:iso(Date.parse(original.observedAt)+1000)};
 assert.notEqual(sha(canonicalBytes(original)),sha(canonicalBytes(later)));
 assert.equal(postnativeStableDbReadbackSha256(original),postnativeStableDbReadbackSha256(later));
 args.bundle.currentDbReadback=later;
 args.now+=1000;
 assert.equal(verify(args).releaseDecision,'NO_GO');
});
test('same pinned key for native and custodian denies independence',async()=>{
 const {args}=await make();
 args.trustedPins.custodian={...args.trustedPins.native};
 assert.throws(()=>verify(args),/INDEPENDENT_SIGNER_KEYS_REQUIRED/);
});
test('swapping independent signatures fails with domain separation',async()=>{
 const {args}=await make();
 args.nativeAttestation.signature=args.custodianAttestation.signature;
 assert.throws(()=>verify(args),/SIGNATURE_INVALID/);
});
const attacks=[
 ['untrusted public key embedded in receipt',a=>a.nativeAttestation.publicKeyPem=a.trustedPins.native.publicKeyPem],
 ['tampered signature',a=>a.nativeAttestation.signature='A'.repeat(86)],
 ['mismatched expected native run',a=>a.nativeAttestation.claims.newNativeRunId='00000000-0000-4000-8000-000000000988'],
 ['mismatched fourth claim',a=>a.nativeAttestation.claims.claimReceiptId='00000000-0000-4000-8000-000000000987'],
 ['changed original native run',a=>a.nativeAttestation.claims.oldNativeRunId='00000000-0000-4000-8000-000000000986'],
 ['foreign signed bridge',a=>a.nativeAttestation.claims.bridgeJobId='00000000-0000-4000-8000-000000000985'],
 ['wrong source commit',a=>a.nativeAttestation.claims.sourceCommit='f'.repeat(40)],
 ['wrong environment',a=>a.nativeAttestation.claims.environment='PROD'],
 ['wrong observation hash',a=>a.nativeAttestation.claims.observationSha256='f'.repeat(64)],
 ['wrong tool trajectory hash',a=>a.nativeAttestation.claims.trajectorySha256='f'.repeat(64)],
 ['wrong DB readback hash',a=>a.custodianAttestation.claims.currentDbReadbackSha256='f'.repeat(64)],
 ['wrong witness hash',a=>a.nativeAttestation.claims.witnessSha256='f'.repeat(64)],
 ['wrong root release',a=>a.nativeAttestation.claims.rootReleaseSha256='f'.repeat(64)],
 ['wrong claim fence',a=>a.custodianAttestation.claims.leaseFenceSha256='f'.repeat(64)],
 ['reuse native signature for custodian',a=>a.custodianAttestation.signature=a.nativeAttestation.signature],
 ['wrong custodian trust anchor',a=>a.trustedPins.custodian.spkiSha256='f'.repeat(64)],
 ['missing server manifest',a=>delete a.trustedPins],
 ['unexpected signer role field',a=>a.nativeAttestation.claims.ownerApproved=true],
 ['missing nonce',a=>delete a.nativeAttestation.claims.nonce],
 ['different signed nonce',a=>a.custodianAttestation.claims.nonce='nonce_postnative_B00106_altered'],
 ['different receipt timestamp',a=>a.custodianAttestation.claims.issuedAt=iso(a.now+1200)],
 ['future signed receipt',a=>{const t=iso(a.now+10000);a.nativeAttestation.claims.issuedAt=t;a.custodianAttestation.claims.issuedAt=t;}],
 ['expired signed receipt',a=>a.now+=180000],
 ['tampered observed native exit',a=>a.bundle.trajectory.numericToolExitCode=0],
 ['fabricated ACK in DB',a=>a.bundle.currentDbReadback.ackRecorded=true],
 ['cross generation observation',a=>a.bundle.observation={...a.bundle.observation,newNativeRunId:'00000000-0000-4000-8000-000000000999'}]
];
for(const [label,change] of attacks)test('deny signed evidence: '+label,async()=>{
 const {args}=await make();
 change(args);
 assert.throws(()=>verify(args),/B00106_POSTNATIVE_(SIGNED_PROVENANCE|CROSS_BINDING|SERVER_PREFLIGHT|OS_WITNESS)_/);
});
test('a freshly but incorrectly signed claim cannot replace the pinned server-observed bytes',async()=>{
 const {args,first,signed}=await make();
 const claims={...args.nativeAttestation.claims,observationSha256:sha('fake-signed-observation')};
 args.nativeAttestation=signed('native',claims,first);
 assert.throws(()=>verify(args),/SIGNED_EVIDENCE_OR_LEASE_MISMATCH/);
});
test('a newly signed post-lease claim is refused even with both valid independent keys',async()=>{
 const {args,first,second,signed}=await make();
 const lease=Date.parse(args.bundle.currentDbReadback.leaseUntil);
 const stamp=iso(lease+1000),expiry=iso(lease+80000);
 args.nativeAttestation=signed('native',{...args.nativeAttestation.claims,issuedAt:stamp,expiresAt:expiry},first);
 args.custodianAttestation=signed('custodian',{...args.custodianAttestation.claims,issuedAt:stamp,expiresAt:expiry},second);
 assert.throws(()=>verify(args),/SIGNATURE_OR_LEASE_EXPIRED/);
});
