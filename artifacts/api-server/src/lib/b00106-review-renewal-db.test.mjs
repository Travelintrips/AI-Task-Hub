import test from 'node:test';
import assert from 'node:assert/strict';
import {createB00106RenewalNoncePort} from './b00106-review-renewal-db.mjs';
process.env.NODE_ENV='test';
const uuid='12345678-1234-4123-8123-123456789abc',source='a'.repeat(64),digest='b'.repeat(64);
const nonce=Buffer.alloc(32,1).toString('base64url');
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_REVIEW_RENEWAL_ENABLED:'true',
 AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false'};
const input={kind:'B00106_REVIEW_RENEWAL_NONCE_V1',nonce,reviewRunId:uuid,
 sourceSha256:source,reviewDigestSha256:digest,nowMs:1800000000000};
const profile=kind=>({actor:'ai_task_b00106_owner_approval_'+kind+'_dev',
 login:'ai_task_b00106_owner_approval_'+kind+'_dev',can_login:true,
 superuser:false,bypass_rls:false,rls:true,forced:true,can_insert:kind==='writer',
 can_select:kind==='reader',can_update:false,can_delete:false});
function factory({duplicate=false,readerValid=true,badProfile=null}={}){
 const state={writes:0,reads:0};
 const writer={__b00106SyntheticRenewalTls:true,
 query:async(sql)=>{
  if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[{...profile('writer'),...badProfile}]};
  if(sql.startsWith('INSERT')){state.writes++;return {command:'INSERT',rowCount:duplicate?0:1};}
  throw Error('UNEXPECTED_WRITER_SQL');
 },end:async()=>{}};
 const reader={__b00106SyntheticRenewalTls:true,
 query:async(sql,args)=>{
  if(sql.startsWith('BEGIN')||sql.startsWith('ROLLBACK'))return {};
  if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[profile('reader')]};
  if(sql.startsWith('SELECT nonce_sha256')){state.reads++;
   return readerValid?{rowCount:1,rows:[{nonce_sha256:args[0],job_id:args[1],
    review_run_id:uuid,source_sha256:source,review_sha256:digest}]}:
    {rowCount:0,rows:[]};}
  throw Error('UNEXPECTED_READER_SQL');
 },end:async()=>{}};
 return {state,withWriter:async()=>writer,withReader:async()=>reader};
}
test('only independent append and readback produce source-only nonce evidence',async()=>{
 const f=factory();const port=createB00106RenewalNoncePort({...f,env});
 const r=await port(input);assert.equal(f.state.writes,1);assert.equal(f.state.reads,1);
 assert.equal(r.replayRejected,true);assert.equal(r.grantsClaim,false);
});
test('duplicate nonce and forged reader or writer fail closed',async()=>{
 for(const opts of [{duplicate:true},{readerValid:false},{badProfile:{can_update:true}}]){
  const f=factory(opts);await assert.rejects(
   createB00106RenewalNoncePort({...f,env})(input));
 }
});
test('production, feature-off, worker-on and bad nonce prevent any SQL',async()=>{
 const f=factory();
 for(const props of [{NODE_ENV:'production'},
  {B00106_REVIEW_RENEWAL_ENABLED:'false'},
  {AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'true'}]){
  await assert.rejects(createB00106RenewalNoncePort({...f,env:{...env,...props}})(input));
 }
 await assert.rejects(createB00106RenewalNoncePort({...f,env})({...input,nonce:'bad'}));
 assert.equal(f.state.writes,0);
});
