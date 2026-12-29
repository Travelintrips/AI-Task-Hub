import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createB00106SourceOnlyReviewBridge as make} from './b00106-single-review-source-only-bridge.mjs';

process.env.NODE_ENV='test';
const key1=Buffer.alloc(32,3).toString('base64url');
const key2=Buffer.alloc(32,4).toString('base64url');
const caPem=readFileSync(new URL('./b00106-v2-event13-ca.fixture.pem',import.meta.url),'utf8');
const host='db.xssrfshdrtdfupgqwfdw.supabase.co';
const settings={host,port:5432,database:'postgres',
 user:'ai_task_b00106_openclaw_review_login_dev',
 password:'synthetic-not-installed-anywhere-012345678901234',
 caPem,caSha256:createHash('sha256').update(caPem).digest('hex'),
 tlsServerName:host};
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'true',
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false'};
const gateway={sourcePath:'C:\\isolated\\source.json',sourceSha256:'a'.repeat(64)};
const observed={kind:'B00106_ONE_OPENCLAW_GATEWAY_CAPTURED_SOURCE_ONLY',
 ownerApprovalRecorded:false,grantsWorker:false,grantsClaim:false,
 releaseDecision:'NO_GO'};
const admitted={kind:'B00106_ONE_OPENCLAW_REVIEW_HMAC_SOURCE_CANDIDATE',
 atomicSupabaseNonceConsumed:true,ownerApprovalRecorded:false,
 grantsClaim:false,grantsWorker:false,grantsAck:false,
 reviewReceipt:{kind:'TEST_SOURCE_ONLY_RECEIPT'}};
const opt={settings,gateway,gatewayKeyBase64url:key1,
 serverReviewSecretBase64url:key2,env};

test('disabled stage, PROD, or consent cannot create the bridge',()=>{
 for(const e of [{...env,B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'false'},
  {...env,NODE_ENV:'production'}, {...env,APP_ENV:'production'},
  {...env,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'}]){
  assert.throws(()=>make({...opt,env:e}),/INERT_DEFAULT_OFF/);
 }
});
test('two distinct protected secrets required even in source-only mode',()=>{
 for(const change of [{gatewayKeyBase64url:key2},
  {gatewayKeyBase64url:'invalid'}, {serverReviewSecretBase64url:'invalid'}])
  assert.throws(()=>make({...opt,...change}),/DISTINCT_SERVER_HELD_KEYS_REQUIRED/);
});
test('invalid TLS settings fail before the OpenClaw reviewer could run',()=>{
 for(const change of [{host:'other.supabase.co'},{user:'postgres'},
  {caSha256:'b'.repeat(64)},{password:'short'}]){
  let attempts=0;
  assert.throws(()=>make({...opt,settings:{...settings,...change},
   capture:async()=>{attempts++}}),/B00106_SINGLE_REVIEW_TLS_/);
  assert.equal(attempts,0);
 }
});
test('source-only capture precedes exactly one atomic nonce consume',async()=>{
 const events=[];
 const execute=make({...opt,nonceConsumer:async d=>{
  events.push('atomic');assert.equal(d.jobId,'job');return true},
  capture:async args=>{
   events.push('capture');
   assert.equal(args.env,env);
   assert.equal(args.gatewayKeyBase64url,key1);
   return observed;
  },
  admit:async args=>{
   events.push('admit');
   assert.equal(args.gatewayKeyBase64url,key1);
   assert.equal(args.serverReviewSecretBase64url,key2);
   assert.equal(await args.consumeReviewNonceOnce({jobId:'job'}),true);
   return admitted;
  }});
 assert.deepEqual(events,[]);
 const result=await execute();
 assert.deepEqual(events,['capture','admit','atomic']);
 assert.equal(result.kind,'B00106_SOURCE_ONLY_REVIEW_RECORDED');
 assert.equal(result.releaseDecision,'NO_GO');
 assert.equal(result.grantsWorker,false);
 assert.equal(result.grantsClaim,false);
 assert.equal(result.grantsAck,false);
 assert.equal(result.ownerApprovalRecorded,false);
});
test('forged gateway or result claiming worker access is refused',async()=>{
 for(const fake of [{...observed,grantsWorker:true},
  {...observed,ownerApprovalRecorded:true},{...observed,releaseDecision:'GO'}]){
  let admits=0;
  await assert.rejects(make({...opt,nonceConsumer:async()=>true,
   capture:async()=>fake,admit:async()=>{admits++;return admitted}})(),
   /GATEWAY_SOURCE_ONLY_PROOF_REQUIRED/);
  assert.equal(admits,0);
 }
 for(const fake of [{...admitted,atomicSupabaseNonceConsumed:false},
  {...admitted,grantsAck:true},{...admitted,ownerApprovalRecorded:true}]){
  await assert.rejects(make({...opt,nonceConsumer:async()=>true,
   capture:async()=>observed,admit:async()=>fake})(),
   /DURABLE_SOURCE_ONLY_RECEIPT_REQUIRED/);
 }
});
test('review or nonce errors propagate with no authorization',async()=>{
 let count=0;
 await assert.rejects(make({...opt,nonceConsumer:async()=>{count++;throw Error('DB_UNAVAILABLE')},
  capture:async()=>observed,admit:async x=>x.consumeReviewNonceOnce({})})(),
  /DB_UNAVAILABLE/);
 assert.equal(count,1);
 await assert.rejects(make({...opt,nonceConsumer:async()=>true,
  capture:async()=>{throw Error('OPENCLAW_UNAVAILABLE')},
  admit:async()=>admitted})(),/OPENCLAW_UNAVAILABLE/);
});
