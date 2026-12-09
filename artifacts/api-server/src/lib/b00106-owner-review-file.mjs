// CST-DEV B001-06: read the same server-owned review for issue and confirm.
// The review is advisory only, never Owner consent or execution authority.
// Root-owned fixed manifest must be written by a separate trusted host step.
import {openSync,closeSync,readFileSync,fstatSync,lstatSync,constants} from 'node:fs';
import {dirname} from 'node:path';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
import {verifyB00106HistoricalReviewEvidence} from './b00106-historical-review-evidence.mjs';
const ROOT='/etc/ai-task/b00106-owner-otp/review.json';
const deny=x=>{throw Error('B00106_TRUSTED_REVIEW_FILE_'+x)};
// Testable POSIX custody contract. In the service container, UID=1000 cannot
// traverse root:root 0700 or read 0600. Allow root:service-group 0750/0640
// (no group write, no world access) without weakening ownership to service UID.
// A root-only 0700/0600 contract remains valid when the process runs as root.
// The test-runner-owned exception is allowed ONLY for nonfixed test fixtures.
export function inspectB00106ReviewPosixCustody({
 dirUid,dirGid,dirMode,fileUid,fileGid,fileMode,
 runtimeUid,runtimeGid,fixture=false
}={}){
 const dm=dirMode&0o7777,fm=fileMode&0o7777;
 const exclusiveRoot=runtimeUid===0&&dirUid===0&&fileUid===0&&
  dm===0o700&&fm===0o600;
 const serviceGroup=Number.isInteger(runtimeUid)&&runtimeUid!==0&&
  Number.isInteger(runtimeGid)&&runtimeGid>=0&&
  dirUid===0&&fileUid===0&&dirGid===runtimeGid&&
  fileGid===runtimeGid&&dm===0o750&&fm===0o640;
 const testOwned=fixture===true&&Number.isInteger(runtimeUid)&&
  dirUid===runtimeUid&&fileUid===runtimeUid&&
  dm===0o700&&fm===0o600;
 return exclusiveRoot||serviceGroup||testOwned;
}
function loadB00106ReviewFile({filePath=ROOT,
 expectedSourceSha256,serverReviewSecretBase64url,nowMs=Date.now(),
 historical=false,runtimeGitSha}={}){
 if(filePath!==ROOT&&process.env.NODE_ENV!=='test')deny('FIXED_ROOT_REQUIRED');
 if(typeof expectedSourceSha256!=='string'||
  !/^[a-f0-9]{64}$/.test(expectedSourceSha256)||
  !Number.isSafeInteger(nowMs)||nowMs<=0)deny('PINNED_SOURCE_OR_CLOCK_REQUIRED');
 // Ephemeral test fixtures belong to the test runner, not necessarily root.
 // The fixed runtime path ALWAYS requires root ownership, even in tests.
 const fixture=process.env.NODE_ENV==='test'&&filePath!==ROOT;
 let dir,fd;
 try{
  // A writable or symlinked ancestor would allow replacing the trusted path
  // even if the immediate directory itself is root-owned.
  if(filePath===ROOT&&process.platform!=='win32'){
   for(const parent of [dirname(dirname(filePath)),
                        dirname(dirname(dirname(filePath)))]){
    const ancestor=lstatSync(parent);
    if(!ancestor.isDirectory()||ancestor.isSymbolicLink()||
       ancestor.uid!==0||(ancestor.mode&0o022)!==0)
     deny('ROOT_ANCESTOR_CUSTODY_REQUIRED');
   }
  }
  dir=lstatSync(dirname(filePath));
  if(!dir.isDirectory()||dir.isSymbolicLink())
   deny('ROOT_DIRECTORY_CUSTODY_REQUIRED');
  fd=openSync(filePath,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  const st=fstatSync(fd);
  if(!st.isFile()||st.nlink!==1||st.size<64||st.size>8192)
   deny('ROOT_FILE_CUSTODY_REQUIRED');
  if(process.platform!=='win32'&&!inspectB00106ReviewPosixCustody({
   dirUid:dir.uid,dirGid:dir.gid,dirMode:dir.mode,
   fileUid:st.uid,fileGid:st.gid,fileMode:st.mode,
   runtimeUid:typeof process.getuid==='function'?process.getuid():null,
   runtimeGid:typeof process.getegid==='function'?process.getegid():null,
   fixture
  }))deny('ROOT_FILE_CUSTODY_REQUIRED');
  let document;
  try{document=JSON.parse(readFileSync(fd,{encoding:'utf8'}))}
  catch{deny('EXACT_REVIEW_JSON_REQUIRED')}
  if(!document||typeof document!=='object'||Array.isArray(document)||
    Object.keys(document).sort().join('|')!=='review|reviewReceipt'||
    document.review?.sourceCommit!==expectedSourceSha256)
   deny('SOURCE_PIN_OR_REVIEW_FORMAT_MISMATCH');
  const proven=historical===true
   ?verifyB00106HistoricalReviewEvidence({
    review:document.review,receipt:document.reviewReceipt,
    expectedSourceSha256,nowMs,serverReviewSecretBase64url})
   :verifyB00106OpenClawReviewReceipt({
    review:document.review,receipt:document.reviewReceipt,
    nowMs,serverReviewSecretBase64url,
    runtimeGitSha:process.env.NODE_ENV==='test'?runtimeGitSha:undefined
   });
  if(proven.cryptographicReceiptMacMatched!==true||
    proven.grantsClaim!==false)deny('REVIEW_RECEIPT_NOT_AUTHENTICATED');
  return Object.freeze({
   review:Object.freeze({...document.review}),
   reviewReceipt:Object.freeze({...document.reviewReceipt})
  });
 }catch{deny('CUSTODY_REVIEW_UNAVAILABLE')}
 finally{if(fd!==undefined)closeSync(fd)}
}
// Fresh OTP uses the strict non-expired loader unchanged. Only the server-side
// renewal path may obtain the original, historical HMAC evidence from root.
export function loadB00106TrustedReviewFile(args={}){
 return loadB00106ReviewFile({...args,historical:false});
}
export function loadB00106HistoricalReviewFile(args={}){
 return loadB00106ReviewFile({...args,historical:true});
}
