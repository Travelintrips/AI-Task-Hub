// B001-06: persistent, root-host-only SOURCE_ONLY review challenge.
// No DB/event13/OTP writes. Default fixed root directory, no auto-mkdir.
// A test fixture is allowed only in NODE_ENV=test with a nonproduction path.
import {createHash,randomBytes} from 'node:crypto';
import {lstatSync,openSync,readFileSync,writeSync,fsyncSync,closeSync,constants} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
const ROOT='/etc/ai-task/b00106-owner-otp';
const H64=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fail=s=>{throw Error('B00106_ROOT_REVIEW_NONCE_'+s)};
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
 Object.keys(obj).sort().join('|')===keys.slice().sort().join('|');
const oNoFollow=constants.O_NOFOLLOW??0;
const FIELDS=['kind','version','scope','nonceSha256','sourceSha256','reviewRunId',
 'issuedAtMs','expiresAtMs'];
function checkDir(baseDir,fixture){
 if(!fixture&&(baseDir!==ROOT||process.platform!=='linux'||
   typeof process.getuid!=='function'||process.getuid()!==0))
  fail('ROOT_LINUX_ISSUER_REQUIRED');
 if(fixture&&(process.env.NODE_ENV!=='test'||baseDir===ROOT))
  fail('TEST_FIXTURE_NOT_ALLOWED');
 if(!fixture){
  for(const p of ['/etc','/etc/ai-task']){
   const st=lstatSync(p);
   if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==0||
      (st.mode&0o022)!==0)fail('UNTRUSTED_PARENT_CUSTODY');
  }
 }
 const st=lstatSync(baseDir);
 if(!st.isDirectory()||st.isSymbolicLink())fail('UNTRUSTED_DIRECTORY');
 if(!fixture&&(st.uid!==0||!([0o700,0o750].includes(st.mode&0o7777))))
  fail('ROOT_DIRECTORY_MODE_REQUIRED');
}
function validateFacts({nonce,sourceSha256,reviewRunId}={}){
 if(!H64.test(nonce)||!H64.test(sourceSha256)||!UUID.test(reviewRunId))
  fail('EXACT_SCOPED_FACTS_REQUIRED');
 return sha('CST_DEV_B00106_SOURCE_REVIEW_NONCE_V1\n'+nonce);
}
function syncHostDirectory(file,fixture){
 if(fixture)return;
 let fd;
 try{
  fd=openSync(dirname(file),constants.O_RDONLY|(constants.O_DIRECTORY??0)|oNoFollow);
  fsyncSync(fd);
 }finally{if(fd!==undefined)closeSync(fd)}
}
function writeNew(file,bytes,fixture){
 let fd;
 try{
  fd=openSync(file,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|
   oNoFollow,0o600);
  if(writeSync(fd,bytes)!==bytes.length)fail('SHORT_WRITE');
  fsyncSync(fd);
  syncHostDirectory(file,fixture);
 }catch(e){
  if(e?.code==='EEXIST')return false;
  throw e;
 }finally{if(fd!==undefined)closeSync(fd)}
 return true;
}
function readIssued(file,fixture){
 const st=lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size<60||st.size>1000||
    (!fixture&&(st.uid!==0||(st.mode&0o7777)!==0o600)))
  fail('ISSUED_FILE_CUSTODY_INVALID');
 const fd=openSync(file,constants.O_RDONLY|oNoFollow);
 try{
  const stat=lstatSync(file);
  if(stat.ino!==st.ino||stat.dev!==st.dev)fail('ISSUED_FILE_CHANGED');
  return JSON.parse(readFileSync(fd,'utf8'));
 }catch{fail('ISSUED_FILE_UNREADABLE')}
 finally{closeSync(fd)}
}
export function createB00106RootReviewNoncePort({
 baseDir=ROOT,fixture=false,now=()=>Date.now()
}={}){
 if(typeof now!=='function'||typeof baseDir!=='string'||
    !baseDir||resolve(baseDir)!==baseDir)fail('CONFIGURATION_INVALID');
 checkDir(baseDir,fixture);
 const paths=hash=>({
  issued:join(baseDir,'review-challenge-'+hash+'.json'),
  spent:join(baseDir,'review-consumed-'+hash+'.json')
 });
 return Object.freeze({
  issueChallengeOnce({sourceSha256,reviewRunId}={}){
   checkDir(baseDir,fixture);
   const nonce=randomBytes(32).toString('hex');
   const hash=validateFacts({nonce,sourceSha256,reviewRunId});
   const nowMs=now();
   if(!Number.isSafeInteger(nowMs)||nowMs<=0)
    fail('TRUSTED_TIME_REQUIRED');
   const document={kind:'B00106_ROOT_REVIEW_CHALLENGE_V1',version:1,
    scope:'SOURCE_ONLY',nonceSha256:hash,sourceSha256,reviewRunId,
    issuedAtMs:nowMs,expiresAtMs:nowMs+180000};
   if(writeNew(paths(hash).issued,Buffer.from(JSON.stringify(document)+'\n'),fixture)!==true)
    fail('CHALLENGE_ALREADY_ISSUED');
   // Return only public challenge values; never a signing key.
   return Object.freeze({nonce,sourceSha256,reviewRunId,expiresAtMs:document.expiresAtMs});
  },
  async consumeChallengeOnce({nonce,sourceSha256,reviewRunId}={}){
   checkDir(baseDir,fixture);
   const hash=validateFacts({nonce,sourceSha256,reviewRunId});
   const {issued,spent}=paths(hash);
   const document=readIssued(issued,fixture);
   const t=now();
   if(!exact(document,FIELDS)||
      document.kind!=='B00106_ROOT_REVIEW_CHALLENGE_V1'||
      document.version!==1||document.scope!=='SOURCE_ONLY'||
      document.nonceSha256!==hash||document.sourceSha256!==sourceSha256||
      document.reviewRunId!==reviewRunId||
      !Number.isSafeInteger(t)||t<=0||
      !Number.isSafeInteger(document.issuedAtMs)||
      !Number.isSafeInteger(document.expiresAtMs)||
      t<document.issuedAtMs||t>=document.expiresAtMs||
      document.expiresAtMs-document.issuedAtMs!==180000)
    fail('CHALLENGE_MISMATCH_OR_EXPIRED');
   const marker=Buffer.from(JSON.stringify({kind:'B00106_SOURCE_REVIEW_NONCE_USED',
    nonceSha256:hash,sourceSha256,reviewRunId,consumedAtMs:t})+'\n');
   return writeNew(spent,marker,fixture);
  }
 });
}
