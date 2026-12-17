import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash,createHmac} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {verifyB00106OpenClawReviewReceipt as verify} from './b00106-openclaw-review-receipt.mjs';
const now=1800000000000;
const secret=randomBytes(32).toString('base64url');
const review=()=>({reviewer:'cst-engineering-reviewer',
 reviewRunId:'run_1234567890abc',scope:'SOURCE_ONLY',
 sourceCommit:'a'.repeat(64),verdict:'PASS_SCOPED_SOURCE_ONLY'});
const signed=(r=review())=>{
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
  jobId:B006_RECLAIM_BRIDGE,reviewRunId:r.reviewRunId,
  sourceCommit:r.sourceCommit,
  reviewSha256:createHash('sha256').update(JSON.stringify(r)).digest('hex'),
  issuedAtMs:now-3000,expiresAtMs:now+90000};
 const macBase64url=createHmac('sha256',Buffer.from(secret,'base64url'))
  .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
  .digest('base64url');
 return {...claims,macBase64url};
};
const args=()=>({review:review(),nowMs:now,serverReviewSecretBase64url:secret,receipt:signed()});
test('synthetic HMAC receipt matches review only; no authorization',()=>{
 const r=verify(args());
 assert.equal(r.cryptographicReceiptMacMatched,true);
 assert.equal(r.sourceFetchedFromOpenClawByThisModule,false);
 assert.equal(r.macKeyProvenServerOnlyByThisModule,false);
 assert.equal(r.ownerApprovalRecorded,false);
 assert.equal(r.grantsClaim,false);
});
test('missing or wrong server secret fails closed',()=>{
 const a=args();delete a.serverReviewSecretBase64url;
 assert.throws(()=>verify(a),/SERVER_REVIEW_SECRET_REQUIRED/);
 const b=args();b.serverReviewSecretBase64url=randomBytes(32).toString('base64url');
 assert.throws(()=>verify(b),/RECEIPT_MAC_INVALID/);
});
test('review text alone cannot pass without signed receipt',()=>{
 const a=args();delete a.receipt;
 assert.throws(()=>verify(a),/RECEIPT_UNBOUND_OR_EXPIRED/);
});
test('review substitution invalidates digest and provenance',()=>{
 for(const update of [{reviewRunId:'different_run_12345'},{sourceCommit:'b'.repeat(64)},
  {reviewer:'OWNER'},{verdict:'APPROVED'}]){
  const a=args();a.review={...a.review,...update};
  assert.throws(()=>verify(a),/REVIEW_SCOPE_OR_SOURCE_INVALID|RECEIPT_UNBOUND_OR_EXPIRED/);
 }
});
test('forged receipt claims cannot be accepted without new MAC',()=>{
 for(const update of [{jobId:'00000000-0000-4000-8000-000000000000'},
  {sourceCommit:'b'.repeat(64)},{reviewRunId:'run_substituted'}, {expiresAtMs:now+600000}]){
  const a=args();a.receipt={...a.receipt,...update};
  assert.throws(()=>verify(a),/RECEIPT_UNBOUND_OR_EXPIRED|RECEIPT_MAC_INVALID/);
 }
});
test('expired receipt and malformed MAC fail closed',()=>{
 const a=args();a.nowMs=now+90000;
 assert.throws(()=>verify(a),/RECEIPT_UNBOUND_OR_EXPIRED/);
 const b=args();b.receipt.macBase64url='A'.repeat(43);
 assert.throws(()=>verify(b),/RECEIPT_MAC_INVALID/);
 const c=args();c.receipt.macBase64url='Z';
 assert.throws(()=>verify(c),/RECEIPT_MAC_INVALID/);
});
test('source-only MAC receipt is distinct from a release approval',()=>{
 const r=verify(args());
 for(const field of ['grantsClaim','grantsLease','grantsExecution','grantsAck',
  'ownerApprovalRecorded','reviewerIndependentAuthenticationProven'])
  assert.equal(r[field],false);
 assert.match(r.releaseDecision,/^NO_GO_/);
});
