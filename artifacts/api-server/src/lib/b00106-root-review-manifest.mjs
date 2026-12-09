// Publish a real, nonce-consumed SSH OpenClaw review for the EXISTING
// B001-06 Owner OTP loader. No Owner consent, worker or release authorization.
import fs from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
import {issueB00106DurableOwnerReviewReceipt,B00106_DURABLE_REVIEW_KIND}
 from './b00106-durable-review-receipt.mjs';

const DIR='/etc/ai-task/b00106-owner-otp';
const FILE=join(DIR,'review.json');
const LOCK=join(DIR,'.review-publication.lock');
const deny=x=>{throw Error('B00106_OWNER_REVIEW_MANIFEST_'+x)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fixedScope='B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY';
export function prepareB00106OwnerReviewManifest({
 recorded,sourceSha256,sourceGitSha,serverReviewSecretBase64url,
 nowMs=Date.now()
}={}){
 if(typeof sourceGitSha!=='string'||!/^[a-f0-9]{40}$/.test(sourceGitSha)||
   typeof recorded?.nonceSha256!=='string'||
   !sha(recorded.nonceSha256)||
   recorded?.kind!==fixedScope||recorded.releaseDecision!=='NO_GO'||
   recorded.ownerApprovalRecorded!==false||
   recorded.grantsClaim!==false||recorded.grantsWorker!==false||
   recorded.grantsAck!==false||!sha(sourceSha256)||
   typeof recorded.reviewRunId!=='string')
  deny('ATOMIC_SSH_REVIEW_REQUIRED');
 const review={reviewer:'cst-engineering-reviewer',
  reviewRunId:recorded.reviewRunId,scope:'SOURCE_ONLY',
  sourceCommit:sourceSha256,verdict:'PASS_SCOPED_SOURCE_ONLY'};
 const receipt=recorded.reviewReceipt;
 if(receipt?.sourceCommit!==sourceSha256||
   receipt?.reviewRunId!==recorded.reviewRunId||
   !Number.isSafeInteger(receipt?.issuedAtMs)||
   !Number.isSafeInteger(receipt?.expiresAtMs)||
   receipt.expiresAtMs-receipt.issuedAtMs!==90000||
   receipt.expiresAtMs-nowMs<30000)
  deny('SOURCE_PIN_OR_FRESHNESS_REQUIRED');
 const proof=verifyB00106OpenClawReviewReceipt({
  review,receipt,nowMs,serverReviewSecretBase64url});
 if(proof.cryptographicReceiptMacMatched!==true||
   proof.ownerApprovalRecorded!==false||proof.grantsClaim!==false||
   proof.grantsAck!==false)deny('SERVER_HMAC_VERIFICATION_REQUIRED');
 // Short-lived receipt is still verified at transfer time. Only after
 // the root SSH receiver consumed its atomic DB nonce do we issue a
 // separate, bounded, commit-pinned Owner review evidence receipt.
 const durable=issueB00106DurableOwnerReviewReceipt({
  review,originReceipt:receipt,nonceSha256:recorded.nonceSha256,
  sourceGitSha,nowMs,serverReviewSecretBase64url
 });
 return Object.freeze({review:Object.freeze(review),reviewReceipt:durable});
}
function rootDirReady(){
 if(process.platform!=='linux'||process.getuid?.()!==0)
  deny('ROOT_LINUX_REQUIRED');
 for(const [path,uid,gid,mode] of [
  ['/etc',0,0,0o755],['/etc/ai-task',0,0,0o750],
  [DIR,0,1000,0o750]]){
  const s=fs.lstatSync(path);
  if(!s.isDirectory()||s.isSymbolicLink()||
    s.uid!==uid||s.gid!==gid||(s.mode&0o7777)!==mode)
   deny('ROOT_DIRECTORY_CUSTODY_REQUIRED');
 }
 const current=fs.existsSync(FILE)?fs.lstatSync(FILE):null;
 if(current&&(current.isSymbolicLink()||!current.isFile()||
    current.uid!==0||current.gid!==1000||
    (current.mode&0o7777)!==0o640||current.nlink!==1))
  deny('PREEXISTING_REVIEW_FILE_CUSTODY_DRIFT');
 return current;
}
// This is only a preflight exception for an EXACT replay of the review
// currently on disk. The subsequent SSH HMAC and atomic PostgreSQL nonce
// check MUST still reject the duplicate; it never grants publication.
export function isB00106ActiveReviewReplayCandidate({
 current,reviewRunId,sourceSha256,nowMs=Date.now()
}={}){
 return Number.isSafeInteger(nowMs)&&nowMs>0&&
  typeof reviewRunId==='string'&&/^[a-f0-9-]{36}$/.test(reviewRunId)&&
  sha(sourceSha256)&&current?.review?.reviewRunId===reviewRunId&&
  current?.review?.sourceCommit===sourceSha256&&
  current?.review?.scope==='SOURCE_ONLY'&&
  current?.review?.verdict==='PASS_SCOPED_SOURCE_ONLY'&&
  current?.reviewReceipt?.reviewRunId===reviewRunId&&
  current?.reviewReceipt?.sourceCommit===sourceSha256&&
  Number.isSafeInteger(current?.reviewReceipt?.expiresAtMs)&&
  current.reviewReceipt.expiresAtMs>nowMs;
}
export function preflightB00106OwnerReviewRoot({
 nowMs=Date.now(),reviewRunId,sourceSha256,sourceGitSha
}={}){
 const existing=rootDirReady();
 if(existing){
  let prior;
  try{prior=JSON.parse(fs.readFileSync(FILE,'utf8'))}
  catch{deny('PREEXISTING_REVIEW_UNREADABLE')}
  // Do not consume a different nonce while the Owner is confirming OTP.
  // Permit only the matching active review to reach the independent
  // PostgreSQL replay rejection (never permission to publish a new file).
  if(Number(prior?.reviewReceipt?.expiresAtMs)>nowMs&&
    (prior.reviewReceipt.kind!==B00106_DURABLE_REVIEW_KIND||
     prior.reviewReceipt.sourceGitSha===sourceGitSha)&&
    !isB00106ActiveReviewReplayCandidate({
     current:prior,reviewRunId,sourceSha256,nowMs}))
   deny('EXISTING_REVIEW_STILL_ACTIVE');
 }
 return Object.freeze({ready:true,releaseDecision:'NO_GO'});
}
// Atomic directory creation serializes multiple independently authenticated
// root SSH receivers. An abandoned lock intentionally fails closed; a trusted
// root custodian must inspect it rather than allowing automatic lock stealing.
export function withB00106ExclusiveReviewPublicationLock({
 operation,lockPath=LOCK
}={}){
 if(typeof operation!=='function'||
    (lockPath!==LOCK&&process.env.NODE_ENV!=='test'))
  deny('FIXED_ROOT_LOCK_REQUIRED');
 try{fs.mkdirSync(lockPath,{mode:0o700})}
 catch{deny('REVIEW_PUBLICATION_LOCK_BUSY')}
 try{return operation()}
 finally{fs.rmdirSync(lockPath)}
}
export function publishB00106OwnerReviewManifest({
 recorded,sourceSha256,sourceGitSha,serverReviewSecretBase64url,
 nowMs=Date.now()
}={}){
 const document=prepareB00106OwnerReviewManifest({
  recorded,sourceSha256,sourceGitSha,serverReviewSecretBase64url,nowMs});
 return withB00106ExclusiveReviewPublicationLock({operation:()=>{
 // Recheck the active manifest AFTER obtaining the cross-process lock.
 const old=rootDirReady();
 if(old){
  let prior;
  try{prior=JSON.parse(fs.readFileSync(FILE,'utf8'))}
  catch{deny('PREEXISTING_REVIEW_UNREADABLE')}
  if(Number(prior?.reviewReceipt?.expiresAtMs)>nowMs&&
     (prior.reviewReceipt.kind!==B00106_DURABLE_REVIEW_KIND||
      prior.reviewReceipt.sourceGitSha===sourceGitSha))
   deny('EXISTING_REVIEW_STILL_ACTIVE');
 }
 const content=JSON.stringify(document)+'\n';
 if(Buffer.byteLength(content)>8192)deny('MANIFEST_TOO_LARGE');
 const tmp=join(DIR,'.review-'+randomUUID()+'.tmp');
 let fd;
 try{
  fd=fs.openSync(tmp,fs.constants.O_CREAT|fs.constants.O_EXCL|
   (fs.constants.O_NOFOLLOW??0)|fs.constants.O_WRONLY,0o600);
  fs.writeFileSync(fd,content,'utf8');
  fs.fchownSync(fd,0,1000);
  fs.fchmodSync(fd,0o640);
  fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
  // Atomic replacement in the already-mounted, root-owned directory.
  // Recheck custody before rename to fail closed on unexpected changes.
  rootDirReady();
  fs.renameSync(tmp,FILE);
  const dirFd=fs.openSync(DIR,fs.constants.O_RDONLY);
  try{fs.fsyncSync(dirFd)}finally{fs.closeSync(dirFd)}
 }finally{
  if(fd!==undefined)fs.closeSync(fd);
  if(fs.existsSync(tmp))fs.unlinkSync(tmp);
 }
 return Object.freeze({published:true,ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO'});
 }});
}
