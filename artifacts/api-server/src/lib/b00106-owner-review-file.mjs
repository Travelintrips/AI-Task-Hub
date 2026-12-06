// CST-DEV B001-06: read the same server-owned review for issue and confirm.
// The review is advisory only, never Owner consent or execution authority.
// Root-owned fixed manifest must be written by a separate trusted host step.
import {openSync,closeSync,readFileSync,fstatSync,lstatSync,constants} from 'node:fs';
import {dirname} from 'node:path';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
const ROOT='/etc/ai-task/b00106-owner-otp/review.json';
const deny=x=>{throw Error('B00106_TRUSTED_REVIEW_FILE_'+x)};
export function loadB00106TrustedReviewFile({filePath=ROOT,
 expectedSourceSha256,serverReviewSecretBase64url,nowMs=Date.now()}={}){
 if(filePath!==ROOT&&process.env.NODE_ENV!=='test')deny('FIXED_ROOT_REQUIRED');
 if(typeof expectedSourceSha256!=='string'||
  !/^[a-f0-9]{64}$/.test(expectedSourceSha256)||
  !Number.isSafeInteger(nowMs)||nowMs<=0)deny('PINNED_SOURCE_OR_CLOCK_REQUIRED');
 // Ephemeral test fixtures belong to the test runner, not necessarily root.
 // The fixed runtime path ALWAYS requires root ownership, even in tests.
 const fixture=process.env.NODE_ENV==='test'&&filePath!==ROOT;
 const requiredUid=fixture&&typeof process.getuid==='function'?process.getuid():0;
 let dir,fd;
 try{
  dir=lstatSync(dirname(filePath));
  if(!dir.isDirectory()||dir.isSymbolicLink()||
    (process.platform!=='win32'&&
      (dir.uid!==requiredUid||((dir.mode&0o777)!==0o700))))
   deny('ROOT_DIRECTORY_CUSTODY_REQUIRED');
  fd=openSync(filePath,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  const st=fstatSync(fd);
  if(!st.isFile()||st.nlink!==1||st.size<64||st.size>8192||
    (process.platform!=='win32'&&
      (st.uid!==requiredUid||((st.mode&0o777)!==0o600))))
   deny('ROOT_FILE_CUSTODY_REQUIRED');
  let document;
  try{document=JSON.parse(readFileSync(fd,{encoding:'utf8'}))}
  catch{deny('EXACT_REVIEW_JSON_REQUIRED')}
  if(!document||typeof document!=='object'||Array.isArray(document)||
    Object.keys(document).sort().join('|')!=='review|reviewReceipt'||
    document.review?.sourceCommit!==expectedSourceSha256)
   deny('SOURCE_PIN_OR_REVIEW_FORMAT_MISMATCH');
  const proven=verifyB00106OpenClawReviewReceipt({
   review:document.review,receipt:document.reviewReceipt,
   nowMs,serverReviewSecretBase64url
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
