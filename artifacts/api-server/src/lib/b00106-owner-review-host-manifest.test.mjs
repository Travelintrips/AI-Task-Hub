import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {issueB00106ReviewReceiptFromCliSource as issue}
 from './b00106-openclaw-review-origin.mjs';
import {prepareB00106OwnerReviewManifest as prepare,
 publishB00106OwnerReviewManifest as publish}
 from './b00106-owner-review-host-manifest.mjs';
const SOURCE='a'.repeat(64),NOW=1800000000000;
const ID='12345678-1234-4234-8234-123456789abc';
const secret=randomBytes(32).toString('base64url');
const message=[
 'B00106_REVIEW_SOURCE_SHA256='+SOURCE,
 'B00106_REVIEW_AGENT=cst-engineering-reviewer',
 'B00106_REVIEW_SCOPE=SOURCE_ONLY',
 'OPENCLAW_TECHNICAL_VERDICT=PASS_SCOPED_SOURCE_ONLY',
 'FORMAL_GITHUB_APPROVAL=false',
 'IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=false'
].join('\n');
const cli={runId:ID,status:'ok',summary:'completed',result:{
 payloads:[{text:message}],meta:{aborted:false,agentMeta:{terminalReceipt:{
 runId:ID,terminalDisposition:'visible',successfulToolNames:['read']}}}}};
const signed=issue({cli,expectedSourceCommit:SOURCE,nowMs:NOW,exitCode:0,
 serverReviewSecretBase64url:secret});
const record=()=>({kind:'B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY',
 review:signed.review,reviewReceipt:signed.receipt,reviewRunId:ID,
 nonceSha256:'b'.repeat(64),ownerApprovalRecorded:false,
 grantsClaim:false,grantsWorker:false,grantsAck:false,releaseDecision:'NO_GO'});
const args=()=>({recorded:record(),expectedSourceSha256:SOURCE,
 serverReviewSecretBase64url:secret,nowMs:NOW+1000});
test('signed active manifest is exact non-authorizing review and receipt',()=>{
 const out=prepare(args());
 assert.deepEqual(Object.keys(out).sort(),['review','reviewReceipt']);
 assert.deepEqual(out.review,signed.review);
 assert.deepEqual(out.reviewReceipt,signed.receipt);
 assert.equal(Object.isFrozen(out),true);
});
test('bad review, wrong signer or source cannot prepare manifest',()=>{
 for(const change of [
  {expectedSourceSha256:'c'.repeat(64)},
  {serverReviewSecretBase64url:randomBytes(32).toString('base64url')},
  {recorded:{...record(),grantsWorker:true}},
  {recorded:{...record(),ownerApprovalRecorded:true}},
  {recorded:{...record(),reviewReceipt:{...signed.receipt,macBase64url:'A'.repeat(43)}}},
  {recorded:{...record(),reviewRunId:'12345678-1234-4234-8234-123456789abd'}},
 ])assert.throws(()=>prepare({...args(),...change}));
});
test('expired review and insufficient remaining life fail closed',()=>{
 for(const at of [NOW+61000,NOW+90000,NOW+120000])
  assert.throws(()=>prepare({...args(),nowMs:at}));
});
test('publisher never writes when default OFF',()=>{
 assert.throws(()=>publish({...args(),env:{NODE_ENV:'development',
  APP_ENV:'development',B00106_PUBLISH_OWNER_REVIEW_ENABLED:'false'}}),
  /ROOT_EXPLICIT_DEV_ONLY/);
 assert.throws(()=>publish({...args(),env:{NODE_ENV:'production',
  APP_ENV:'production',B00106_PUBLISH_OWNER_REVIEW_ENABLED:'true'}}),
  /ROOT_EXPLICIT_DEV_ONLY/);
});

test('SSH receiver publishes ONLY after signed nonce admission when explicitly armed',()=>{
 const get=name=>readFileSync(new URL('../../../../scripts/dev/'+name,import.meta.url),'utf8');
 const fs={receiver:get('b00106-ssh-review-receiver.mjs'),
  capture:get('b00106-ssh-review-capture-once.mjs'),
  preflight:get('b00106-ssh-review-host-preflight.mjs')};
 assert.match(fs.receiver,/if\(process\.env\.B00106_PUBLISH_OWNER_REVIEW_ENABLED==='true'\)/);
 assert.ok(fs.receiver.indexOf('admitB00106SignedReviewFromSsh({payload')<
  fs.receiver.indexOf('publishB00106OwnerReviewManifest({recorded'));
 assert.match(fs.capture,/B00106_PUBLISH_OWNER_REVIEW_ENABLED/);
 assert.match(fs.preflight,/preflightB00106OwnerReviewManifestPublication/);
 assert.match(fs.capture,/B00106_DEV_OWNER_REVIEW_FILE=PASS/);
});
