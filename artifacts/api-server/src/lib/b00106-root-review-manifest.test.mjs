import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,createHmac} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {prepareB00106OwnerReviewManifest as prepare,
 isB00106ActiveReviewReplayCandidate as sameActiveReview,
 withB00106ExclusiveReviewPublicationLock as withLock}
 from './b00106-root-review-manifest.mjs';

const secret=Buffer.alloc(32,11).toString('base64url');
const sourceSha256='a'.repeat(64);
const sourceGitSha='b'.repeat(40);
const nonceSha256='c'.repeat(64);
const nowMs=1796750000000;
const reviewRunId='4b311293-aef8-432e-827a-a74813b2f18b';
function make(){
 const review={reviewer:'cst-engineering-reviewer',reviewRunId,
  scope:'SOURCE_ONLY',sourceCommit:sourceSha256,
  verdict:'PASS_SCOPED_SOURCE_ONLY'};
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',
  version:1,jobId:B006_RECLAIM_BRIDGE,reviewRunId,
  sourceCommit:sourceSha256,
  reviewSha256:createHash('sha256').update(JSON.stringify(review)).digest('hex'),
  issuedAtMs:nowMs,expiresAtMs:nowMs+90000};
 const macBase64url=createHmac('sha256',Buffer.from(secret,'base64url'))
  .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
  .digest('base64url');
 const recorded={kind:'B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY',
  reviewRunId,nonceSha256,reviewReceipt:{...claims,macBase64url},
  releaseDecision:'NO_GO',ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false};
 return recorded;
}
const call=(recorded,more={})=>prepare({
 recorded,sourceSha256,sourceGitSha,serverReviewSecretBase64url:secret,nowMs,...more});
test('real server review MAC and nonce-consumed lineage produce only exact loader JSON',()=>{
 const x=call(make());
 assert.deepEqual(Object.keys(x).sort(),['review','reviewReceipt']);
 assert.equal(x.review.sourceCommit,sourceSha256);
 assert.equal(x.review.scope,'SOURCE_ONLY');
 assert.equal(x.reviewReceipt.expiresAtMs-x.reviewReceipt.issuedAtMs,7*24*60*60*1000);
 assert.equal(x.reviewReceipt.kind,'B00106_OWNER_SOURCE_REVIEW_DURABLE_V2');
 assert.equal(x.reviewReceipt.sourceGitSha,sourceGitSha);
 assert.equal(x.reviewReceipt.nonceSha256,nonceSha256);
 assert.equal(x.ownerApprovalRecorded,undefined);
 assert.equal(x.grantsClaim,undefined);
});
test('fake recorded approval or missing atomic SSH review never produces a manifest',()=>{
 for(const extra of [{kind:'FAKE'},{grantsWorker:true},
  {grantsClaim:true},{ownerApprovalRecorded:true},{grantsAck:true},
  {releaseDecision:'GO'},{reviewRunId:'different-review-run'}]){
  assert.throws(()=>call({...make(),...extra}),/B00106_/);
 }
});
test('wrong server secret, wrong source and altered MAC all reject',()=>{
 assert.throws(()=>call(make(),{serverReviewSecretBase64url:Buffer.alloc(32,7).toString('base64url')}),/B00106_/);
 assert.throws(()=>call(make(),{sourceSha256:'b'.repeat(64)}),/B00106_/);
 const x=make();x.reviewReceipt.macBase64url=Buffer.alloc(32,2).toString('base64url');
 assert.throws(()=>call(x),/B00106_/);
});
test('expired, stale and nearly-expired reviews reject without duration extension',()=>{
 assert.throws(()=>call(make(),{nowMs:nowMs+61000}),/B00106_/);
 assert.throws(()=>call(make(),{nowMs:nowMs+90001}),/B00106_/);
 const x=make();x.reviewReceipt.expiresAtMs+=60000;
 assert.throws(()=>call(x),/B00106_/);
});
test('SSH receiver gates root custody BEFORE atomic nonce and publishes only AFTER admission',()=>{
 const source=readFileSync(new URL('../../../../scripts/dev/b00106-ssh-review-receiver.mjs',
  import.meta.url),'utf8');
 const pre=source.indexOf('preflightB00106OwnerReviewRoot({');
 const nonce=source.indexOf('await admitB00106SignedReviewFromSsh(');
 const publish=source.indexOf('publishB00106OwnerReviewManifest({recorded,');
 assert.ok(pre>0&&nonce>pre&&publish>nonce);
 assert.match(source,/fs\.writeFileSync\(receiptPath/);
 assert.match(source,/console\.log\('B00106_RELEASE_DECISION=NO_GO'\)/);
});
test('filesystem publishing is fixed-path root-only, atomic and cannot expand privileges',()=>{
 const source=readFileSync(new URL('./b00106-root-review-manifest.mjs',import.meta.url),'utf8');
 assert.match(source,/const DIR='\/etc\/ai-task\/b00106-owner-otp'/);
 assert.match(source,/process\.getuid\?\.\(\)!==0/);
 assert.match(source,/fs\.constants\.O_EXCL/);
 assert.match(source,/fs\.fchownSync\(fd,0,1000\)/);
 assert.match(source,/fs\.fchmodSync\(fd,0o640\)/);
 assert.match(source,/fs\.renameSync\(tmp,FILE\)/);
 assert.doesNotMatch(source,/chmodSync\([^\n]*0o777/);
});

test('matching active review can reach PostgreSQL replay check, never republish',()=>{
 const current=call(make());
 assert.equal(sameActiveReview({
  current,reviewRunId,sourceSha256,nowMs:nowMs+1000}),true);
 for(const invalid of [
  {reviewRunId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},
  {sourceSha256:'b'.repeat(64)},
  {nowMs:nowMs+7*24*60*60*1000+1},
  {current:{...current,review:{...current.review,scope:'EXECUTION'}}},
  {current:{...current,reviewReceipt:{...current.reviewReceipt,reviewRunId:'mismatched'}}}
 ]){
  assert.equal(sameActiveReview({
   current,reviewRunId,sourceSha256,nowMs:nowMs+1000,...invalid}),false);
 }
 const src=readFileSync(new URL('./b00106-root-review-manifest.mjs',import.meta.url),'utf8');
 assert.match(src,/!isB00106ActiveReviewReplayCandidate\(\{/);
 // This exception is ONLY in preflight. The publication check still blocks
 // any unexpired review, including the exact same one.
 const after=src.slice(src.indexOf('export function publishB00106OwnerReviewManifest'));
 assert.match(after,/prior.reviewReceipt.sourceGitSha===sourceGitSha/);
 assert.match(after,/deny\('EXISTING_REVIEW_STILL_ACTIVE'\)/);
});
test('receiver sends server-side run and source pin to preflight, then nonce guard',()=>{
 const source=readFileSync(new URL('../../../../scripts/dev/b00106-ssh-review-receiver.mjs',import.meta.url),'utf8');
 assert.match(source,/sourceSha256:payload\?\.sourceSha256,sourceGitSha:sha/);
 assert.match(source,/admitB00106SignedReviewFromSsh/);
});

test('two simultaneous publishers cannot both hold the fixed exclusive lock',()=>{
 const dir=mkdtempSync(join(tmpdir(),'b00106-lock-'));
 const lockPath=join(dir,'manifest.lock');
 const prev=process.env.NODE_ENV;
 try{
  process.env.NODE_ENV='test';
  const first=withLock({lockPath,operation:()=>{
   assert.throws(()=>withLock({lockPath,operation:()=> 'OVERWRITE'}),
    /REVIEW_PUBLICATION_LOCK_BUSY/);
   return 'FIRST';
  }});
  assert.equal(first,'FIRST');
  assert.equal(withLock({lockPath,operation:()=> 'AFTER_RELEASE'}),'AFTER_RELEASE');
  mkdirSync(lockPath);
  assert.throws(()=>withLock({lockPath,operation:()=> 'STEAL'}),
   /REVIEW_PUBLICATION_LOCK_BUSY/);
 }finally{
  if(prev===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=prev;
  rmSync(dir,{force:true,recursive:true});
 }
});
test('lock is released even when publication fails and rejects untrusted paths',()=>{
 const dir=mkdtempSync(join(tmpdir(),'b00106-lock-failure-'));
 const lockPath=join(dir,'manifest.lock');
 const prev=process.env.NODE_ENV;
 try{
  process.env.NODE_ENV='test';
  assert.throws(()=>withLock({lockPath,operation:()=>{throw Error('FAIL_CLOSED')}}),/FAIL_CLOSED/);
  assert.equal(withLock({lockPath,operation:()=> 'RETRIED_AFTER_ERROR'}),'RETRIED_AFTER_ERROR');
  process.env.NODE_ENV='development';
  assert.throws(()=>withLock({lockPath,operation:()=> 'FORGED'}),/FIXED_ROOT_LOCK_REQUIRED/);
 }finally{
  if(prev===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=prev;
  rmSync(dir,{force:true,recursive:true});
 }
});
test('active review is rechecked under cross-process lock before replacement',()=>{
 const src=readFileSync(new URL('./b00106-root-review-manifest.mjs',import.meta.url),'utf8');
 const publish=src.slice(src.indexOf('export function publishB00106OwnerReviewManifest'));
 assert.ok(publish.indexOf('withB00106ExclusiveReviewPublicationLock(')>=0);
 assert.ok(publish.indexOf('const old=rootDirReady()')>publish.indexOf('withB00106ExclusiveReviewPublicationLock('));
 assert.ok(publish.indexOf("deny('EXISTING_REVIEW_STILL_ACTIVE')")<publish.indexOf('fs.renameSync(tmp,FILE)'));
});
