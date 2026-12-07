import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectHostReadiness} from './b00106-reviewer-host-readiness.mjs';
const fields=['candidateAccountEnabled','nonExportableHardwareKeyProven',
 'actualCustodianOsTokenSignVerified','independentCustodianVerified',
 'ownerIssuerKeyAvailable','ownerConsentAuthenticated','trustRootEnrolled'];
const record=()=>({environment:'CST-DEV',algorithm:'Ed25519',releaseDecision:'NO_GO_CUSTODIAN_OS_AND_OWNER_ISSUER_UNVERIFIED',
 grantsClaim:false,grantsExecution:false,grantsAck:false,...Object.fromEntries(fields.map(k=>[k,false]))});
test('candidate public key does not authorize host release',()=>{
 const out=inspectHostReadiness(record());
 assert.equal(out.missingRequiredEvidence.length,7);
 assert.equal(out.candidateOnly,true);
 assert.equal(out.releaseDecision,'NO_GO');
 for(const k of ['hostTrustAuthorized','ownerConsentGranted','reviewerReadReceiptAuthorized','grantsClaim','grantsLease','grantsWorker','grantsAck'])
 assert.equal(out[k],false);
});
test('unverified or missing evidence denies implicit trust',()=>{
 const r=record();delete r.actualCustodianOsTokenSignVerified;
 assert.throws(()=>inspectHostReadiness(r),/MISSING_TYPED_EVIDENCE/);
 r.actualCustodianOsTokenSignVerified='true';
 assert.throws(()=>inspectHostReadiness(r),/MISSING_TYPED_EVIDENCE/);
});
test('release claim and wrong environment fail closed',()=>{
 for(const updates of [{environment:'PROD'},{grantsClaim:true},{grantsAck:true},
  {releaseDecision:'GO'},{algorithm:'RSA'}]){
  assert.throws(()=>inspectHostReadiness({...record(),...updates}),/WRONG_CONTEXT|UNAUTHORIZED_RELEASE_CLAIM|RELEASE_FENCE_MISSING/);
 }
});
test('self-asserted flags all true cannot bypass NO_GO release',()=>{
 const allTrue={...record(),...Object.fromEntries(fields.map(k=>[k,true]))};
 const out=inspectHostReadiness(allTrue);
 assert.equal(out.candidateOnly,false);
 assert.equal(out.hostTrustAuthorized,false);
 assert.equal(out.releaseDecision,'NO_GO');
});
