import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {issueB00106ReviewReceiptFromCliSource as issue} from './b00106-openclaw-review-origin.mjs';
import {verifyB00106OpenClawReviewReceipt as verify} from './b00106-openclaw-review-receipt.mjs';
const SHA='a'.repeat(64);
const now=1800000000000;
const serverReviewSecretBase64url=randomBytes(32).toString('base64url');
const ID='12345678-1234-4234-8234-123456789abc';
const message=(sha=SHA)=>[
 'B00106_REVIEW_SOURCE_SHA256='+sha,
 'B00106_REVIEW_AGENT=cst-engineering-reviewer',
 'B00106_REVIEW_SCOPE=SOURCE_ONLY',
 'OPENCLAW_TECHNICAL_VERDICT=PASS_SCOPED_SOURCE_ONLY',
 'FORMAL_GITHUB_APPROVAL=false',
 'IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=false'
].join('\n');
const cli=()=>({runId:ID,status:'ok',summary:'completed',result:{
 payloads:[{text:message()}],meta:{aborted:false,agentMeta:{terminalReceipt:{
  runId:ID,terminalDisposition:'visible',successfulToolNames:['read']}}}
}});
const args=()=>({cli:cli(),expectedSourceCommit:SHA,nowMs:now,exitCode:0,serverReviewSecretBase64url});
test('real receipt format interoperates with existing OTP verifier without release',()=>{
 const result=issue(args());
 const accepted=verify({review:result.review,receipt:result.receipt,
  nowMs:now,serverReviewSecretBase64url});
 assert.equal(accepted.cryptographicReceiptMacMatched,true);
 assert.equal(result.cliProcessAuthenticatedByThisModule,false);
 assert.equal(result.trustedHostCustodyProvenByThisModule,false);
 assert.equal(result.ownerConsentRecorded,false);
 for(const k of ['grantsClaim','grantsLease','grantsExecution','grantsAck'])assert.equal(result[k],false);
});
test('failed CLI exit, fake run IDs or missing read provenance denied',()=>{
 for(const updates of [
  {exitCode:1},
  {cli:{...cli(),status:'error'}},
  {cli:{...cli(),runId:'substituted'}},
  {cli:{...cli(),result:{...cli().result,meta:{
   ...cli().result.meta,agentMeta:{terminalReceipt:{
     ...cli().result.meta.agentMeta.terminalReceipt,successfulToolNames:[]}}}}}},
  {cli:{...cli(),result:{...cli().result,meta:{...cli().result.meta,aborted:true}}}}
 ]){
  assert.throws(()=>issue({...args(),...updates}),/TRUSTED_CLI_RESULT_NOT_PROVEN/);
 }
});
test('review body must pin exact source digest and advisory status',()=>{
 for(const text of [
  message('b'.repeat(64)),
  message().replace('PASS_SCOPED_SOURCE_ONLY','PASS'),
  message().replace('FORMAL_GITHUB_APPROVAL=false','FORMAL_GITHUB_APPROVAL=true'),
  message().replace('IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=false','IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=true'),
  message()+'\nB00106_REVIEW_SOURCE_SHA256='+SHA,
  message()+'\nFORMAL_GITHUB_APPROVAL=true',
 ]){
  const a=args();a.cli.result.payloads[0].text=text;
  assert.throws(()=>issue(a),/EXACT_SOURCE_REVIEW_STATEMENT_REQUIRED|SOURCE_SUBSTITUTION/);
 }
});
test('no signing key or malformed candidate fails closed',()=>{
 const a=args();delete a.serverReviewSecretBase64url;
 assert.throws(()=>issue(a),/SERVER_SECRET_REQUIRED/);
 assert.throws(()=>issue({...args(),serverReviewSecretBase64url:'short'}),/SERVER_SECRET_REQUIRED/);
});
test('signature is bound to run id, commit, expiry, and server secret',()=>{
 const out=issue(args());
 for(const update of [{reviewRunId:'aaaaaaaa-1234-4234-8234-123456789abc'},
  {sourceCommit:'b'.repeat(64)},{expiresAtMs:now+600000}]){
  assert.throws(()=>verify({review:out.review,receipt:{...out.receipt,...update},
   nowMs:now,serverReviewSecretBase64url}),/RECEIPT_UNBOUND_OR_EXPIRED|RECEIPT_MAC_INVALID/);
 }
});
test('model-provided cli JSON is still not authenticated source by itself',()=>{
 const out=issue(args());
 assert.equal(out.cliResultProvenanceInternallyConsistent,true);
 assert.equal(out.cliProcessAuthenticatedByThisModule,false);
 assert.match(out.releaseDecision,/^NO_GO_/);
});
