import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash,createHmac} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {createB00106OwnerReviewRenewalPort} from './b00106-owner-review-renewal-port.mjs';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
import {verifyB00106HistoricalReviewEvidence} from './b00106-historical-review-evidence.mjs';
process.env.NODE_ENV='test';
const time=1800000000000,source='a'.repeat(64),
 run='12345678-1234-4123-8123-123456789abc';
const secret=randomBytes(32).toString('base64url');
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_REVIEW_RENEWAL_ENABLED:'true',AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false'};
function fixture(){
 const review={reviewer:'cst-engineering-reviewer',reviewRunId:run,scope:'SOURCE_ONLY',
 sourceCommit:source,verdict:'PASS_SCOPED_SOURCE_ONLY'};
 const digest=createHash('sha256').update(JSON.stringify(review)).digest('hex');
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
 jobId:B006_RECLAIM_BRIDGE,reviewRunId:run,sourceCommit:source,reviewSha256:digest,
 issuedAtMs:time-120000,expiresAtMs:time-30000};
 const macBase64url=createHmac('sha256',Buffer.from(secret,'base64url'))
 .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
 .digest('base64url');
 const archive={review,reviewReceipt:{...claims,macBase64url}};
 const records=new Map(),stats={inserts:0,originalReads:0,renewalReads:0,
 writerOpens:0,readerOpens:0};
 const profile=kind=>({
 actor:'ai_task_b00106_owner_approval_'+kind+'_dev',
 login:'ai_task_b00106_owner_approval_'+kind+'_dev',
 can_login:true,superuser:false,bypass_rls:false,rls:true,forced:true,
 can_insert:kind==='writer',can_select:kind==='reader',
 can_update:false,can_delete:false});
 function reader(){
  stats.readerOpens++;
  return {__b00106SyntheticRenewalTls:true,__b00106SyntheticReadonlyClient:true,
   query:async(sql,args)=>{
    if(sql.startsWith('BEGIN')||sql.startsWith('ROLLBACK'))return {};
    if(sql.startsWith('SELECT current_user')){
     if(sql.includes(' AS readonly'))return {rowCount:1,rows:[{
      actor:profile('reader').actor,login:profile('reader').login,readonly:'on',
      job_select:true,source_select:true,run_select:true,any_insert:false,
      any_update:false,can_insert:false,can_update:false,can_delete:false,
      rls:true,force_rls:true}]};
     return {rowCount:1,rows:[profile('reader')]};
    }
    if(sql.startsWith('SELECT job_id::text')){stats.originalReads++;
     return {rowCount:1,rows:[{job_id:B006_RECLAIM_BRIDGE,
      source_sha256:source,review_run_id:run}]};}
    if(sql.startsWith('SELECT nonce_sha256')){stats.renewalReads++;
     const row=records.get(args[0]);
     return {rowCount:row?1:0,rows:row?[row]:[]};}
    throw Error('UNEXPECTED_READER_QUERY');
   },end:async()=>{}};
 }
 function writer(){
  stats.writerOpens++;
  return {__b00106SyntheticRenewalTls:true,query:async(sql,values)=>{
   if(sql.startsWith('BEGIN')||sql.startsWith('ROLLBACK'))return {};
   if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[profile('writer')]};
   if(sql.startsWith('INSERT')){stats.inserts++;
    const [nonce_sha256,job_id,review_run_id,source_sha256,review_sha256]=values;
    if(records.has(nonce_sha256))return {command:'INSERT',rowCount:0};
    records.set(nonce_sha256,{nonce_sha256,job_id,review_run_id,
     source_sha256,review_sha256});
    return {command:'INSERT',rowCount:1};}
   throw Error('UNEXPECTED_WRITER_QUERY');
  },end:async()=>{}};
 }
 const opts={loadHistoricalReview:()=>archive,
 loadCurrentReview:()=>{throw Error('EXPIRED_REVIEW')},withReader:async()=>reader(),
 withWriter:async()=>writer(),serverReviewSecretBase64url:secret,
 expectedSourceSha256:source,env,now:()=>time};
 return {archive,stats,opts};
}
test('status is read only, issue and confirm reuse review but mint independent signed receipts',async()=>{
 const f=fixture(),port=createB00106OwnerReviewRenewalPort(f.opts);
 assert.equal(verifyB00106HistoricalReviewEvidence({review:f.archive.review,
  receipt:f.archive.reviewReceipt,expectedSourceSha256:source,
  serverReviewSecretBase64url:secret,nowMs:time}).cryptographicReceiptMacMatched,true);
 assert.equal((await port.preflightReviewRenewal()).ready,true);
 assert.equal(f.stats.inserts,0);
 const status=await port.loadTrustedReview({phase:'status'});
 assert.deepEqual(status,f.archive);assert.equal(f.stats.inserts,0);
 const issue=await port.loadTrustedReview({phase:'issue'});
 const confirm=await port.loadTrustedReview({phase:'confirm'});
 for(const out of [issue,confirm]){
  assert.equal(verifyB00106OpenClawReviewReceipt({review:out.review,
   receipt:out.reviewReceipt,nowMs:time,serverReviewSecretBase64url:secret})
    .cryptographicReceiptMacMatched,true);
  assert.equal(out.reviewReceipt.issuedAtMs,time);
 }
 assert.equal(f.stats.inserts,2);assert.equal(f.stats.renewalReads,2);
 assert.equal(f.stats.originalReads,3);
});
test('tampered archival HMAC and default-off never access PostgreSQL',async()=>{
 const f=fixture();
 const bad={...f.archive,reviewReceipt:{...f.archive.reviewReceipt,macBase64url:'A'.repeat(43)}};
 const p=createB00106OwnerReviewRenewalPort({...f.opts,loadHistoricalReview:()=>bad});
 await assert.rejects(p.loadTrustedReview({phase:'issue'}));
 await assert.rejects(p.preflightReviewRenewal());
 const off=createB00106OwnerReviewRenewalPort({...f.opts,
  env:{...env,B00106_REVIEW_RENEWAL_ENABLED:'false'}});
 await assert.rejects(off.loadTrustedReview({phase:'issue'}));
 assert.equal(f.stats.inserts,0);assert.equal(f.stats.readerOpens,0);
});

test('active trusted durable V2 receipt is preserved without database or OpenClaw replay',async()=>{
 const f=fixture();
 const live={review:f.archive.review,reviewReceipt:{...f.archive.reviewReceipt,
  kind:'B00106_OWNER_SOURCE_REVIEW_DURABLE_V2'}};
 const p=createB00106OwnerReviewRenewalPort({
  ...f.opts,loadCurrentReview:()=>live,
  loadHistoricalReview:()=>{throw Error('ARCHIVE_SHOULD_NOT_BE_READ')}});
 assert.equal((await p.preflightReviewRenewal()).ready,true);
 assert.equal((await p.loadTrustedReview({phase:'status'})).reviewReceipt.kind,
  'B00106_OWNER_SOURCE_REVIEW_DURABLE_V2');
 assert.equal((await p.loadTrustedReview({phase:'issue'})).reviewReceipt.kind,
  'B00106_OWNER_SOURCE_REVIEW_DURABLE_V2');
 assert.equal((await p.loadTrustedReview({phase:'confirm'})).reviewReceipt.kind,
  'B00106_OWNER_SOURCE_REVIEW_DURABLE_V2');
 assert.equal(f.stats.inserts,0);
 assert.equal(f.stats.readerOpens,0);
});
