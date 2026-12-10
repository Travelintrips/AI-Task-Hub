import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,X509Certificate} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {rootCertificates} from 'node:tls';
import {B00106_DEV_SUPABASE_ROOT_CA_DER_SHA256} from './b00106-v2-event13-tls-client.mjs';
import {createB00106SingleReviewTlsNonceConsumer as connector} from './b00106-single-review-tls-connector.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {B00106_SINGLE_REVIEW_NONCE_ROLE_SQL as roleSql,
 B00106_SINGLE_REVIEW_NONCE_INSERT_SQL as insertSql} from './b00106-single-openclaw-review-nonce.mjs';
process.env.NODE_ENV='test';
const host='db.xssrfshdrtdfupgqwfdw.supabase.co';
const user='ai_task_b00106_openclaw_review_login_dev';
const caPem=readFileSync(new URL('./b00106-v2-event13-ca.fixture.pem',import.meta.url),'utf8');
const rogueCa=rootCertificates.find(pem=>{
 try{return new X509Certificate(pem).ca===true&&
  createHash('sha256').update(new X509Certificate(pem).raw).digest('hex')!==
   B00106_DEV_SUPABASE_ROOT_CA_DER_SHA256}
 catch{return false}
});
if(!rogueCa)throw Error('ROGUE_CA_TEST_FIXTURE_MISSING');
const settings={host,port:5432,database:'postgres',user,
 password:'unique-unusable-test-password-1234567890',caPem,
 caSha256:createHash('sha256').update(caPem).digest('hex'),tlsServerName:host};
const enabled={NODE_ENV:'development',APP_ENV:'development',
 B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'true'};
const nonce={jobId:B006_RECLAIM_BRIDGE,nonceSha256:'a'.repeat(64),
 sourceSha256:'b'.repeat(64),reviewRunId:'4b311293-aef8-432e-827a-a74813b2f18b',
 issuedAtMs:1_800_000_000_000,expiresAtMs:1_800_000_090_000};
const role={actor:user,login:user,can_login:true,superuser:false,bypassrls:false,
 tls_active:true,tls_version:'TLSv1.3',rls:true,force_rls:true,
 can_insert:true,broad_insert:false,insert_job_id:true,
 insert_nonce_sha256:true,insert_source_sha256:true,
 insert_review_run_id:true,insert_issued_at:true,insert_expires_at:true,
 insert_consumed_at:false,can_select:false,can_update:false,
 can_delete:false,can_truncate:false,can_create:false,
 insert_policy_count:1,other_policy_count:0};
test('OFF and PROD cannot even construct client or nonce consumer',()=>{
 for(const env of [{...enabled,B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'false'},
  {...enabled,NODE_ENV:'production'},{...enabled,APP_ENV:'production'}]){
  let created=0;
  assert.throws(()=>connector({settings,env,createClient:()=>{created++}}),
   /DEV_ONLY_DISABLED/);
  assert.equal(created,0);
 }
});
test('strict direct DEV TLS/CA settings deny alternative endpoints or secrets',()=>{
 for(const change of [{host:'other.supabase.co'},{port:6543},
  {user:'postgres'},{database:'dev'},{tlsServerName:'invalid'},
  {password:'short'},{caPem:'bogus'},{caSha256:'f'.repeat(64)},
  {caPem:rogueCa,caSha256:createHash('sha256').update(rogueCa).digest('hex')},
  {unexpected:'exposed'}]){
  assert.throws(()=>connector({settings:{...settings,...change},env:enabled,
   createClient:()=>{throw Error('must not run')}}),/PINNED_|EXACT_SETTINGS|INDEPENDENT_SUPABASE_CA_PIN_REQUIRED/);
 }
});
test('source-only injected authenticated client permits one nonce insert and closes',async()=>{
 let connected=0,closed=0,options;
 const createClient=o=>{options=o;return {
  __b00106SingleReviewSyntheticTls:true,
  connectionParameters:{host,port:5432,database:'postgres',user},
  async connect(){connected++},
  async query(sql,values){
   if(sql===roleSql)return {rowCount:1,rows:[role]};
   assert.equal(sql,insertSql);
   assert.deepEqual(values,[nonce.jobId,nonce.nonceSha256,
    nonce.sourceSha256,nonce.reviewRunId,nonce.issuedAtMs,nonce.expiresAtMs]);
   return {command:'INSERT',rowCount:1};
  },
  async end(){closed++}
 }};
 assert.equal(await connector({settings,env:enabled,createClient})(nonce),true);
 assert.equal(connected,1);assert.equal(closed,1);
 assert.equal(options.ssl.rejectUnauthorized,true);
 assert.equal(options.ssl.servername,host);
 assert.equal(options.ssl.ca,caPem);
 assert.equal(options.user,user);
 assert.equal(Object.hasOwn(options,'connectionString'),false);
});
test('connection failures fail closed without leaking password',async()=>{
 let closed=0;
 const createClient=()=>({
  async connect(){throw Error('password is SECRET DO NOT PRINT')},
  async query(){throw Error('unreachable')},
  async end(){closed++}
 });
 await assert.rejects(connector({settings,env:enabled,createClient})(nonce),
  error=>error.message==='B00106_SINGLE_REVIEW_NONCE_ATOMIC_SUPABASE_WRITE_UNAVAILABLE');
 assert.equal(closed,1);
});
