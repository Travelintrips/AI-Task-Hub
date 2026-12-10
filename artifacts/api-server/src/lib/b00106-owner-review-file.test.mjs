import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,chmodSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {randomBytes,createHash,createHmac} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {loadB00106TrustedReviewFile as load,
 loadB00106HistoricalReviewFile as loadHistorical,
 inspectB00106ReviewPosixCustody as inspectCustody} from './b00106-owner-review-file.mjs';
process.env.NODE_ENV='test';
const nowMs=1800000000000;
const secret=randomBytes(32).toString('base64url');
const sourceCommit='a'.repeat(64);
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'b00106-review-'));chmodSync(root,0o700);
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const filePath=join(root,'review.json');
 const review={reviewer:'cst-engineering-reviewer',reviewRunId:'reviewRun_12345678',
  scope:'SOURCE_ONLY',sourceCommit,verdict:'PASS_SCOPED_SOURCE_ONLY'};
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
  jobId:B006_RECLAIM_BRIDGE,reviewRunId:review.reviewRunId,
  sourceCommit,reviewSha256:createHash('sha256').update(JSON.stringify(review)).digest('hex'),
  issuedAtMs:nowMs-1000,expiresAtMs:nowMs+60000};
 const macBase64url=createHmac('sha256',Buffer.from(secret,'base64url'))
  .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
  .digest('base64url');
 const body={review,reviewReceipt:{...claims,macBase64url}};
 const save=x=>{writeFileSync(filePath,JSON.stringify(x)+'\n',{mode:0o600});chmodSync(filePath,0o600)};
 save(body);return {body,save,filePath};
}
test('server-persisted advisory HMAC review stays identical across issue and confirm',t=>{
 const x=fixture(t);
 const args={filePath:x.filePath,expectedSourceSha256:sourceCommit,
  serverReviewSecretBase64url:secret,nowMs};
 const a=load(args),b=load(args);
 assert.deepEqual(a,b);assert.equal(a.review.sourceCommit,sourceCommit);
 assert.equal(a.reviewReceipt.macBase64url,x.body.reviewReceipt.macBase64url);
 assert.equal(a.ownerApprovalRecorded,undefined);
});
test('mutated review, changed source, expiry and forged HMAC fail closed',t=>{
 const x=fixture(t);
 const args={filePath:x.filePath,expectedSourceSha256:sourceCommit,
  serverReviewSecretBase64url:secret,nowMs};
 assert.throws(()=>load({...args,expectedSourceSha256:'f'.repeat(64)}));
 assert.throws(()=>load({...args,nowMs:nowMs+90001}));
 x.save({...x.body,review:{...x.body.review,verdict:'PASS'}});
 assert.throws(()=>load(args));
 x.save({...x.body,reviewReceipt:{...x.body.reviewReceipt,macBase64url:'A'.repeat(43)}});
 assert.throws(()=>load(args));
});
test('missing file, relaxed or injected environment and extra claims never grant authority',t=>{
 const x=fixture(t);
 const args={filePath:x.filePath,expectedSourceSha256:sourceCommit,
  serverReviewSecretBase64url:secret,nowMs};
 x.save({...x.body,ownerApproved:true});
 assert.throws(()=>load(args));
 assert.throws(()=>load({...args,filePath:join(tmpdir(),'missing-review.json')}));
});

test('non-test runtime cannot supply a user-owned alternate review path',t=>{
 const x=fixture(t);const original=process.env.NODE_ENV;
 try{
  process.env.NODE_ENV='development';
  assert.throws(()=>load({filePath:x.filePath,
   expectedSourceSha256:sourceCommit,serverReviewSecretBase64url:secret,nowMs}),
   /B00106_TRUSTED_REVIEW_FILE_FIXED_ROOT_REQUIRED/);
 }finally{process.env.NODE_ENV=original}
});
test('POSIX review custody rejects relaxed file and directory permissions',t=>{
 if(process.platform==='win32')return;
 const x=fixture(t);
 const args={filePath:x.filePath,expectedSourceSha256:sourceCommit,
  serverReviewSecretBase64url:secret,nowMs};
 chmodSync(x.filePath,0o644);assert.throws(()=>load(args));
 chmodSync(x.filePath,0o600);
 chmodSync(dirname(x.filePath),0o755);assert.throws(()=>load(args));
});

test('Linux root-only custody and root:service-group read-only custody are separately pinned',()=>{
 const root={dirUid:0,dirGid:0,dirMode:0o40700,
  fileUid:0,fileGid:0,fileMode:0o100600,
  runtimeUid:0,runtimeGid:0};
 assert.equal(inspectCustody(root),true);
 assert.equal(inspectCustody({...root,runtimeUid:1000,runtimeGid:1000}),false);
 const group={dirUid:0,dirGid:1000,dirMode:0o40750,
  fileUid:0,fileGid:1000,fileMode:0o100640,
  runtimeUid:1000,runtimeGid:1000};
 assert.equal(inspectCustody(group),true);
 assert.equal(inspectCustody({...group,runtimeGid:2000}),false);
 assert.equal(inspectCustody({...group,runtimeUid:0}),false);
});
test('root:service-group cannot write, change owners, broaden world permissions or set special bits',()=>{
 const valid={dirUid:0,dirGid:1000,dirMode:0o40750,
  fileUid:0,fileGid:1000,fileMode:0o100640,
  runtimeUid:1000,runtimeGid:1000};
 for(const drift of [
  {dirUid:1000},{fileUid:1000},{dirGid:2000},{fileGid:2000},
  {dirMode:0o40770},{dirMode:0o40755},{dirMode:0o41750},
  {fileMode:0o100660},{fileMode:0o100644},{fileMode:0o102640}
 ])assert.equal(inspectCustody({...valid,...drift}),false,JSON.stringify(drift));
});
test('runner-owned 0700/0600 fixture is accepted ONLY when marked test fixture',()=>{
 const runner={dirUid:1000,dirGid:1000,dirMode:0o40700,
  fileUid:1000,fileGid:1000,fileMode:0o100600,
  runtimeUid:1000,runtimeGid:1000};
 assert.equal(inspectCustody({...runner,fixture:true}),true);
 assert.equal(inspectCustody(runner),false);
 assert.equal(inspectCustody({...runner,fixture:true,fileMode:0o100640}),false);
});


test('root-custodied historical review remains authentic but cannot pass the active loader',t=>{
 const f=fixture(t);
 const {macBase64url,...original}=f.body.reviewReceipt;
 const claims={...original,issuedAtMs:nowMs-120000,expiresAtMs:nowMs-30000};
 const mac=createHmac('sha256',Buffer.from(secret,'base64url'))
  .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
  .digest('base64url');
 f.save({...f.body,reviewReceipt:{...claims,macBase64url:mac}});
 const args={filePath:f.filePath,expectedSourceSha256:sourceCommit,
  serverReviewSecretBase64url:secret,nowMs};
 assert.throws(()=>load(args),/CUSTODY_REVIEW_UNAVAILABLE/);
 const proven=loadHistorical(args);
 assert.equal(proven.review.sourceCommit,sourceCommit);
 assert.equal(proven.reviewReceipt.expiresAtMs<nowMs,true);
 assert.throws(()=>loadHistorical({...args,expectedSourceSha256:'f'.repeat(64)}));
 f.save({...f.body,reviewReceipt:{...claims,macBase64url:'A'.repeat(43)}});
 assert.throws(()=>loadHistorical(args));
});
