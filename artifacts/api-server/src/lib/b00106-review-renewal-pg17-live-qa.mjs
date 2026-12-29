// LOCAL FIRST: PostgreSQL 17.12 isolated Windows instance ONLY.
// Not an app runtime endpoint. Never targets Supabase DEV/PROD.
// Run only against a server whose data_directory is the fixed QA scratch path.
import pg from 'pg';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {randomBytes} from 'node:crypto';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {readB00106OriginalReviewNonce} from './b00106-review-original-nonce-reader.mjs';
import {createB00106RenewalNoncePort,
 preflightB00106RenewalNonceRoles} from './b00106-review-renewal-db.mjs';
process.env.NODE_ENV='test';
const fail=x=>{throw Error('B00106_LOCAL_PG17_QA_'+x)};
if(process.argv[2]!=='--isolated-qa-only')fail('EXPLICIT_QA_FLAG_REQUIRED');
const PORT=59439,HOST='127.0.0.1';
const DIR=resolve(dirname(fileURLToPath(import.meta.url)),'../../../../');
const file=name=>readFileSync(resolve(DIR,'scripts/dev',name),'utf8')
 .split('\n').filter(line=>!line.startsWith('\\')).join('\n');
const creds={host:HOST,port:PORT,database:'postgres',connectionTimeoutMillis:4000};
const make=async role=>{
 const client=new pg.Client({...creds,user:role});
 await client.connect();
 client.__b00106SyntheticRenewalTls=true;
 client.__b00106SyntheticReadonlyClient=true;
 return client;
};
const job=B006_RECLAIM_BRIDGE;
const run='4b311293-aef8-432e-827a-a74813b2f18b';
const source='a'.repeat(64),digest='b'.repeat(64);
const READER='ai_task_b00106_owner_approval_reader_dev',
 WRITER='ai_task_b00106_owner_approval_writer_dev';
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_REVIEW_RENEWAL_ENABLED:'true',
 AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false'};
let admin;
try{
 admin=await make('qa_admin');
 const info=await admin.query("SELECT current_setting('server_version_num')::int AS version,current_setting('data_directory') AS directory");
 const v=info.rows[0];
 if(v.version<170000||v.version>=180000||
   !v.directory.replaceAll('\\','/').includes('/b00106-review-renewal-pg17-local-qa/data'))
  fail('UNEXPECTED_SERVER_OR_DATABASE');
 console.log('ISOLATED_LOCAL_POSTGRES_VERSION='+v.version);
 // Repeatable reset is allowed ONLY after the scratch data_directory pin.
 await admin.query(`DROP SCHEMA IF EXISTS ai_task_bridge CASCADE;
  DROP ROLE IF EXISTS ai_task_b00106_openclaw_review_writer_dev;
  DROP ROLE IF EXISTS ai_task_b00106_owner_approval_reader_dev;
  DROP ROLE IF EXISTS ai_task_b00106_owner_approval_writer_dev;
  DROP ROLE IF EXISTS anon; DROP ROLE IF EXISTS authenticated;
  DROP ROLE IF EXISTS service_role; DROP ROLE IF EXISTS aicore_dev_runtime;`);
 await admin.query(`CREATE SCHEMA ai_task_bridge;
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN;
  CREATE ROLE aicore_dev_runtime NOLOGIN;
  CREATE ROLE ${READER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
  CREATE ROLE ${WRITER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;`);
 await admin.query(file('b00106-single-openclaw-review-nonce-proposal.sql'));
 await admin.query(file('b00106-review-original-nonce-reader-grant-dev.sql'));
 await admin.query(file('b00106-review-renewal-ledger-dev.sql'));
 // Real original nonce from one historical review, inserted ONLY on scratch DB.
 await admin.query(`INSERT INTO ai_task_bridge.b00106_openclaw_review_consumptions
  (nonce_sha256,job_id,source_sha256,review_run_id,issued_at,expires_at)
  VALUES($1,$2::uuid,$3,$4::uuid,
    transaction_timestamp()-interval '1 second',
    transaction_timestamp()+interval '89 seconds')`,
  ['c'.repeat(64),job,source,run]);
 const withReader=()=>make(READER),withWriter=()=>make(WRITER);
 let reader=await withReader();
 try {
  await reader.query('BEGIN READ ONLY');
  const original=await readB00106OriginalReviewNonce({
   client:reader,reviewRunId:run,sourceSha256:source,reviewDigestSha256:digest});
  if(original.independentDbAuthenticated!==true||
    original.originalNonceConsumedExactlyOnce!==true)fail('ORIGINAL_READBACK_FAILED');
  await reader.query('ROLLBACK');
 }finally{await reader.end().catch(()=>{})}
 console.log('PG17_ORIGINAL_NONCE_READER=PASS');
 const preflight=await preflightB00106RenewalNonceRoles({
  withWriter,withReader,env});
 if(preflight.ready!==true||preflight.grantsClaim!==false)
  fail('SCOPED_ROLE_PREFLIGHT_FAILED');
 console.log('PG17_SCOPED_ROLE_PREFLIGHT=PASS');
 const consume=createB00106RenewalNoncePort({withWriter,withReader,env});
 const input={kind:'B00106_REVIEW_RENEWAL_NONCE_V1',
  nonce:randomBytes(32).toString('base64url'),reviewRunId:run,
  sourceSha256:source,reviewDigestSha256:digest,nowMs:Date.now()};
 const one=await consume(input);
 if(one.insertedExactlyOnce!==true||
  one.independentDbAuthenticated!==true||one.grantsClaim!==false)
  fail('FIRST_NONCE_NOT_AUTHENTICATED');
 let replayDenied=false;
 try { await consume(input); }catch{replayDenied=true}
 if(!replayDenied)fail('NONCE_REPLAY_ALLOWED');
 console.log('PG17_RENEWAL_INSERT_READBACK_REPLAY=PASS');
 const counts=await admin.query('SELECT count(*)::int AS n FROM ai_task_bridge.b00106_review_renewal_nonces');
 if(counts.rows[0].n!==1)fail('UNEXPECTED_LEDGER_ROW_COUNT');
 console.log('PG17_ISOLATED_RENEWAL_E2E=PASS');
 console.log('DEV_MUTATION=FALSE;PROD_MUTATION=FALSE;WORKER=OFF');
}catch(error){
 console.log('PG17_ISOLATED_RENEWAL_E2E=BLOCKED');
 console.log('ERROR_CODE='+String(error.code??error.message).slice(0,140));
 process.exitCode=2;
}finally{if(admin)await admin.end().catch(()=>{})}
