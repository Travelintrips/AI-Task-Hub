// LOCAL QA ONLY. Driver uses real disposable PostgreSQL17 TLS/SCRAM.
// Hostname transport override is test-only; role, RLS, privileges and readback
// are verified against actual PostgreSQL session catalogs.
import assert from 'node:assert/strict';
import pg from '../../artifacts/api-server/node_modules/pg/lib/index.js';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {prepareB00106ConfirmedOwnerConsent,inspectB00106ConfirmedConsentReadback}
 from '../../artifacts/api-server/src/lib/b00106-owner-confirmed-consent.mjs';
import {recordB00106ConfirmedConsentOnce,B00106_CONSENT_READ_SQL,
 B00106_CONSENT_INSERT_SQL,inspectB00106ConsentRole,
 makeB00106ConsentPreflightPort}
 from '../../artifacts/api-server/src/lib/b00106-owner-confirmed-consent-db.mjs';
assert.equal(process.env.NODE_ENV,'test');
const port=Number(process.argv[2]),cert=readFileSync(process.argv[3],'utf8');
assert.ok(Number.isInteger(port)&&port>1024&&port<65536);
const role={writer:'ai_task_b00106_consent_writer_dev',
 reader:'ai_task_b00106_consent_reader_dev'};
const password={writer:'QA_ONLY_B00106_CONFIRMED_WRITER_2026',
 reader:'QA_ONLY_B00106_CONFIRMED_READER_2026'};
const clients=[];
const connect=async kind=>{
 const c=new pg.Client({host:'127.0.0.1',port,database:'postgres',
  user:role[kind],password:password[kind],
  ssl:{ca:cert,rejectUnauthorized:true,servername:'localhost',minVersion:'TLSv1.2'},
  connectionTimeoutMillis:5000,statement_timeout:8000});
 await c.connect();
 const tls=c.connection?.stream;
 assert.equal(tls?.authorized,true);
 assert.equal(tls?.encrypted,true);
 c.__b00106ConsentSyntheticTls=true;
 clients.push(c);
 await inspectB00106ConsentRole({client:c,kind});
 return c;
};
const sha=x=>createHash('sha256').update(x).digest('hex');
try{
 const preflight=await makeB00106ConsentPreflightPort({
  withWriter:()=>connect('writer'),withReader:()=>connect('reader')
 })();
 assert.equal(preflight.kind,'B00106_CONSENT_TWO_ROLES_PREFLIGHT');
 assert.equal(preflight.ready,true);
 assert.equal(preflight.ownerApprovalRecorded,false);
 assert.equal(preflight.grantsClaim,false);
 assert.equal(preflight.grantsAck,false);
 console.log('B00106_CONSENT_PREISSUE_REAL_PG17_TLS_RLS=PASS_NO_DML');
 const writer=await connect('writer');
 const reader=await connect('reader');
 const nowMs=Date.now();
 const appUser={id:'cst-owner',role:'super_admin',
  authSupabaseId:'12345678-1234-4234-8234-123456789abc',
  authVerifiedAt:nowMs-1000};
 const sessionToken='s'.repeat(64);
 const evidence={job_id:B006_RECLAIM_BRIDGE,
  event_id:'11111111-1111-4111-8111-111111111111',
  owner_id_sha256:sha(appUser.id),
  owner_session_sha256:sha(sessionToken),
  review_sha256:'a'.repeat(64),
  source_sha256:'b'.repeat(64),
  command_sha256:'c'.repeat(64),
  otp_attempt_sha256:'d'.repeat(64)};
 const consent=prepareB00106ConfirmedOwnerConsent({
  user:appUser,sessionToken,auditEvidence:evidence,
  googleIdentityProof:{verifiedGoogleOwner:true,
   googleSubjectId:appUser.authSupabaseId,
   googleVerifiedAtMs:nowMs-1000},nowMs,
  env:{NODE_ENV:'development',APP_ENV:'development',
   B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'}
 });
 // SQL proves separate roles, TLS, exact grants, policies, audit foreign key,
 // correct job, unique one-shot and digest readback.
 const receipt=await recordB00106ConfirmedConsentOnce({
  writerClient:writer,readerClient:reader,consent
 });
 const proof=inspectB00106ConfirmedConsentReadback({consent,receipt});
 assert.equal(proof.ownerApprovalRecorded,true);
 assert.equal(proof.grantsClaim,false);
 assert.equal(proof.grantsAck,false);
 await assert.rejects(
  recordB00106ConfirmedConsentOnce({writerClient:writer,readerClient:reader,consent}),
  /DUPLICATE_OR_NONATOMIC_CONSENT/);
 await assert.rejects(
  reader.query(B00106_CONSENT_INSERT_SQL,[
   consent.job_id,consent.consent_event_id,consent.audit_event_id,
   consent.owner_id_sha256,consent.owner_session_sha256,
   consent.google_subject_sha256,consent.review_sha256,
   consent.source_sha256,consent.command_sha256,
   consent.otp_attempt_sha256,consent.google_verified_at,consent.confirmed_at]),
  e=>e?.code==='42501');
 await assert.rejects(writer.query(B00106_CONSENT_READ_SQL,[
  consent.job_id,consent.consent_event_id]),e=>e?.code==='42501');
 console.log('B00106_CONFIRMED_CONSENT_REAL_PG17_TLS_SCRAM_RLS=PASS');
 console.log('ONE_SHOT=PASS; AUDIT_FK=PASS; INDEPENDENT_EXACT_READBACK=PASS');
 console.log('WRITER_READ=DENY; READER_WRITE=DENY; RELEASE=NO_GO');
}catch(e){
 console.log('B00106_CONFIRMED_CONSENT_REAL_PG17=NO_GO_'+
  (e?.message||e?.code||'UNKNOWN').replace(/[^A-Z0-9_]/gi,'_').slice(0,85));
 process.exitCode=2;
}finally{
 for(const client of clients)await client.end().catch(()=>{});
}
