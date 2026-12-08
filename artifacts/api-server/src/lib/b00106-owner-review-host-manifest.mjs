// CST-DEV: root-only publication of an authenticated, short-lived advisory
// review. This never enables OTP, grants Owner consent, claim, worker or ACK.
// Only an explicitly armed SSH receiver may publish this host-owned file.
import fs from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
const DIR='/etc/ai-task/b00106-owner-otp';
const FILE=DIR+'/review.json';
const KEYFILE='/etc/ai-task/b00106-owner-otp-server-secrets/runtime-credentials.raw.env';
const deny=x=>{throw Error('B00106_OWNER_REVIEW_PUBLISH_'+x)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const rootFile=p=>{
 const s=fs.lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.uid!==0||s.gid!==0||
    (s.mode&0o7777)!==0o600||s.nlink!==1)deny('ROOT_SECRET_CUSTODY');
 return fs.readFileSync(p,'utf8');
};
export function prepareB00106OwnerReviewManifest({
 recorded,expectedSourceSha256,serverReviewSecretBase64url,
 nowMs=Date.now()
}={}){
 if(!recorded||recorded.kind!=='B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY'||
   recorded.releaseDecision!=='NO_GO'||recorded.ownerApprovalRecorded!==false||
   recorded.grantsClaim!==false||recorded.grantsWorker!==false||
   recorded.grantsAck!==false||!hex(expectedSourceSha256)||
   !Number.isSafeInteger(nowMs)||nowMs<=0)
  deny('AUTHENTICATED_SOURCE_ONLY_ADMISSION_REQUIRED');
 const {review,reviewReceipt}=recorded;
 if(!review||!reviewReceipt||review.sourceCommit!==expectedSourceSha256||
    reviewReceipt.sourceCommit!==expectedSourceSha256||
    review.reviewRunId!==recorded.reviewRunId||
    reviewReceipt.reviewRunId!==recorded.reviewRunId||
    reviewReceipt.expiresAtMs-nowMs<30_000)
  deny('SOURCE_SHA_AND_FRESHNESS_REQUIRED');
 const verified=verifyB00106OpenClawReviewReceipt({
  review,receipt:reviewReceipt,nowMs,serverReviewSecretBase64url
 });
 if(verified.cryptographicReceiptMacMatched!==true||
    verified.ownerApprovalRecorded!==false||verified.grantsClaim!==false||
    verified.grantsAck!==false)
  deny('SIGNED_SOURCE_ONLY_HMAC_REQUIRED');
 return Object.freeze({review:Object.freeze({...review}),
  reviewReceipt:Object.freeze({...reviewReceipt})});
}
function custody(){
 const parent=fs.lstatSync('/etc/ai-task'),dir=fs.lstatSync(DIR);
 if(!parent.isDirectory()||parent.isSymbolicLink()||parent.uid!==0||
    (parent.mode&0o022)!==0||!dir.isDirectory()||dir.isSymbolicLink()||
    dir.uid!==0||dir.gid!==1000||(dir.mode&0o7777)!==0o750)
  deny('ROOT_SERVICE_GROUP_DIRECTORY_REQUIRED');
}
function existingAllowed(nowMs){
 try{
  const s=fs.lstatSync(FILE);
  if(!s.isFile()||s.isSymbolicLink()||s.uid!==0||s.gid!==1000||
    (s.mode&0o7777)!==0o640||s.nlink!==1||s.size<64||s.size>8192)
   deny('EXISTING_MANIFEST_CUSTODY_UNSAFE');
  const old=JSON.parse(fs.readFileSync(FILE,'utf8'));
  if(Object.keys(old).sort().join('|')!=='review|reviewReceipt'||
    !Number.isSafeInteger(old.reviewReceipt?.expiresAtMs)||
    old.reviewReceipt.expiresAtMs>nowMs)
   deny('EXISTING_MANIFEST_ACTIVE_OR_INVALID');
 }catch(e){
  if(e?.code==='ENOENT')return;
  throw e;
 }
}
export function preflightB00106OwnerReviewManifestPublication({
 serverReviewSecretBase64url,env=process.env,nowMs=Date.now()
}={}){
 if(process.getuid?.()!==0||env.NODE_ENV!=='development'||
   env.APP_ENV!=='development'||
   env.B00106_PUBLISH_OWNER_REVIEW_ENABLED!=='true'||
   env.B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true'||
   env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='false'||
   !Number.isSafeInteger(nowMs)||nowMs<=0)
  deny('ROOT_EXPLICIT_DEV_ONLY');
 // The root SSH signer and the existing protected OTP verifier MUST agree.
 // Never print, return, log, or duplicate either HMAC key.
 const secrets=rootFile(KEYFILE).split(/\r?\n/).filter(x=>
  x.startsWith('B00106_REVIEW_SECRET_BASE64URL='));
 if(secrets.length!==1||secrets[0].slice(secrets[0].indexOf('=')+1)!==serverReviewSecretBase64url)
  deny('ROOT_REVIEW_SIGNER_VERIFIER_MISMATCH');
 custody();
 existingAllowed(nowMs);
 return Object.freeze({kind:'B00106_DEV_REVIEW_HOST_CUSTODY_READY',
  releaseDecision:'NO_GO',ownerApprovalRecorded:false,grantsWorker:false});
}
const LOCK=DIR+'/.review-publish.lock';
// Atomic mkdir serializes separate root receiver processes. A crashed/stale
// lock fails closed and must be cleared only by a trusted root operator.
export function withExclusiveB00106ReviewPublicationLock({
 operation,lockPath=LOCK
}={}){
 if(typeof operation!=='function'||
   (lockPath!==LOCK&&process.env.NODE_ENV!=='test'))
  deny('FIXED_ROOT_LOCK_REQUIRED');
 let acquired=false;
 try{
  fs.mkdirSync(lockPath,{mode:0o700});
  acquired=true;
 }catch{deny('CONCURRENT_OR_STALE_LOCK_DENIED')}
 try{return operation()}
 finally{if(acquired)fs.rmdirSync(lockPath)}
}
export function publishB00106OwnerReviewManifest({
 recorded,expectedSourceSha256,serverReviewSecretBase64url,
 env=process.env,nowMs=Date.now()
}={}){
 preflightB00106OwnerReviewManifestPublication({
  serverReviewSecretBase64url,env,nowMs});
 const body=prepareB00106OwnerReviewManifest({recorded,expectedSourceSha256,
  serverReviewSecretBase64url,nowMs});
 const bytes=JSON.stringify(body)+'\n';
 if(Buffer.byteLength(bytes)>8192)deny('MANIFEST_TOO_LARGE');
 return withExclusiveB00106ReviewPublicationLock({operation:()=>{
  // Recheck AFTER acquiring the exclusive lock, not just in preflight.
  existingAllowed(nowMs);
 const temp=DIR+'/.review-'+randomUUID()+'.tmp';
 const flags=fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|
  (fs.constants.O_NOFOLLOW??0);
 let fd;
 try{
  fd=fs.openSync(temp,flags,0o600);
  fs.fchownSync(fd,0,1000);
  fs.fchmodSync(fd,0o640);
  fs.writeFileSync(fd,bytes);
  fs.fsyncSync(fd);
  fs.closeSync(fd);fd=undefined;
  fs.renameSync(temp,FILE);
  const dirFd=fs.openSync(DIR,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY);
  try{fs.fsyncSync(dirFd)}finally{fs.closeSync(dirFd)}
 }finally{
  if(fd!==undefined)fs.closeSync(fd);
  try{fs.unlinkSync(temp)}catch(e){if(e?.code!=='ENOENT')throw e}
 }
 return Object.freeze({kind:'B00106_DEV_ACTIVE_SIGNED_REVIEW_MANIFEST_PUBLISHED',
  reviewRunId:recorded.reviewRunId,ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO'});
 }});
}
