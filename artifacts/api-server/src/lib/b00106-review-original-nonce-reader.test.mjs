import test from 'node:test';
import assert from 'node:assert/strict';
import {readB00106OriginalReviewNonce as read} from './b00106-review-original-nonce-reader.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
process.env.NODE_ENV='test';
const run='12345678-1234-4123-8123-123456789abc',source='a'.repeat(64),digest='b'.repeat(64);
const role=()=>({actor:'ai_task_b00106_owner_approval_reader_dev',
 login:'ai_task_b00106_owner_approval_reader_dev',readonly:'on',
 job_select:true,source_select:true,run_select:true,
 any_insert:false,any_update:false,
 can_insert:false,can_update:false,can_delete:false,rls:true,force_rls:true});
const event=()=>({job_id:B006_RECLAIM_BRIDGE,source_sha256:source,
 review_run_id:run,nonce_sha256:'c'.repeat(64)});
const args={reviewRunId:run,sourceSha256:source,reviewDigestSha256:digest};
const client=(r=role(),e=event())=>({__b00106SyntheticReadonlyClient:true,query:async(sql)=>{
 if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[r]};
 if(sql.includes('FROM ai_task_bridge'))return {rowCount:e?1:0,rows:e?[e]:[]};
 throw Error('UNKNOWN_QUERY');}});
test('independent existing reader detects exactly one original nonce',async()=>{
 const x=await read({...args,client:client()});
 assert.equal(x.independentDbAuthenticated,true);
 assert.equal(x.originalNonceConsumedExactlyOnce,true);
 assert.equal(x.reviewDigestSha256,digest);
 assert.equal(x.grantsClaim,false);
});
test('fail closed on missing access, improper role, lack of RLS, or write privilege',async()=>{
 for(const bad of [
 {job_select:false},{run_select:false},{login:'postgres'},
 {actor:'postgres'},{readonly:'off'},{force_rls:false},
 {rls:false},{any_insert:true},{any_update:true},
 {can_insert:true},{can_update:true},{can_delete:true}
 ])await assert.rejects(read({...args,client:client({...role(),...bad})}),
 /EXISTING_READER_PRIVILEGES_NOT_PROVEN/);
});
test('missing or incorrect source and run reject the original nonce',async()=>{
 for(const e of [
 null,{...event(),source_sha256:'f'.repeat(64)},
 {...event(),review_run_id:'87654321-1234-4123-8123-123456789abc'},
 {...event(),job_id:'11111111-1111-4111-8111-111111111111'}
 ])await assert.rejects(read({...args,client:client(role(),e)}));
});
test('untrusted input rejected before SQL',async()=>{
 let calls=0;const c={query:async()=>{calls++}};
 await assert.rejects(read({...args,reviewRunId:'bad',client:c}));
 await assert.rejects(read({...args,sourceSha256:'bad',client:c}));
 assert.equal(calls,0);
});
