import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {prepareB00106ConfirmedOwnerConsent,
 inspectB00106ConfirmedConsentReadback} from './b00106-owner-confirmed-consent.mjs';
import {
 B00106_CONSENT_ROLE_SQL,B00106_CONSENT_INSERT_SQL,B00106_CONSENT_READ_SQL,
 inspectB00106ConsentRole,recordB00106ConfirmedConsentOnce,
 makeB00106ConfirmedConsentPort,makeB00106ConsentPreflightPort,makeB00106ExistingConsentReader,
 connectB00106ConsentClient
} from './b00106-owner-confirmed-consent-db.mjs';
process.env.NODE_ENV='test';
const sha=x=>createHash('sha256').update(x).digest('hex');
const nowMs=1800000000000;
const user={id:'cst-owner',role:'super_admin',
 authSupabaseId:'12345678-1234-4234-8234-123456789abc',
 authVerifiedAt:nowMs-1000};
const sessionToken='s'.repeat(64);
const auditEvidence={
 job_id:B006_RECLAIM_BRIDGE,
 event_id:'11111111-1111-4111-8111-111111111111',
 owner_id_sha256:sha(user.id),owner_session_sha256:sha(sessionToken),
 review_sha256:'a'.repeat(64),source_sha256:'b'.repeat(64),
 command_sha256:'c'.repeat(64),otp_attempt_sha256:'d'.repeat(64)
};
const makeConsent=()=>prepareB00106ConfirmedOwnerConsent({
 user,sessionToken,
 googleIdentityProof:{verifiedGoogleOwner:true,googleSubjectId:user.authSupabaseId,
  googleVerifiedAtMs:nowMs-1000},
 auditEvidence,nowMs,env:{NODE_ENV:'development',APP_ENV:'development',
  B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'}
});
const ROLE={writer:'ai_task_b00106_consent_writer_dev',
 reader:'ai_task_b00106_consent_reader_dev'};
const roleProof=kind=>({
 actor:ROLE[kind],login:ROLE[kind],can_login:true,inherits_roles:false,
 unprivileged:true,tls_active:true,tls_version:'TLSv1.3',
 rls_enabled:true,force_rls:true,can_create:false,
 can_insert:kind==='writer',can_select:kind==='reader',can_update:false,
 can_delete:false,can_truncate:false,can_trigger:false,
 can_references:false,
 writer_policy_count:1,reader_policy_count:1,extra_policy_count:0,
 writer_scoped_count:1,reader_scoped_count:1,audit_fk_count:1
});
function setup({
 proofDrift={},readbackDrift={},writerCount=1,readCount=1,
 writerThrows=false,readerThrows=false,untrustedShape=false
}={}){
 const state={insert:0,read:0,close:0,preflightWriter:0,preflightReader:0,inserted:null};
 const writer={__b00106ConsentSyntheticTls:true,
  query:async(sql,values)=>{
   if(sql===B00106_CONSENT_ROLE_SQL){
    state.preflightWriter++;
    return {rowCount:1,rows:[{...roleProof('writer'),...proofDrift.writer}]};
   }
   if(sql===B00106_CONSENT_INSERT_SQL){
    state.insert++;if(writerThrows)throw Error('db offline');
    state.inserted=values;return {command:'INSERT',rowCount:writerCount};
   }
   throw Error('WRITER_UNEXPECTED_SQL');
  },end:async()=>{state.close++}};
 const reader={__b00106ConsentSyntheticTls:true,
  query:async(sql,values)=>{
   if(sql===B00106_CONSENT_ROLE_SQL){
    state.preflightReader++;
    return {rowCount:1,rows:[{...roleProof('reader'),...proofDrift.reader}]};
   }
   if(sql===B00106_CONSENT_READ_SQL){
    state.read++;
    if(readerThrows)throw Error('db offline');
    assert.deepEqual(values,[state.consent.job_id,state.consent.consent_event_id]);
    const x={...state.consent,...readbackDrift};
    if(untrustedShape)x.untrustedExtra=true;
    // Actual pg returns Date objects for timestamptz.
    x.google_verified_at=new Date(x.google_verified_at);
    x.confirmed_at=new Date(x.confirmed_at);
    return {command:'SELECT',rowCount:readCount,rows:readCount===1?[x]:[]};
   }
   throw Error('READER_UNEXPECTED_SQL');
  },end:async()=>{state.close++}};
 return {writer,reader,state};
}
test('separate authenticated writer and reader permit exactly one insert and readback',async()=>{
 const d=setup();const consent=makeConsent();d.state.consent=consent;
 const port=makeB00106ConfirmedConsentPort({
  withWriter:async()=>d.writer,withReader:async()=>d.reader});
 const receipt=await port(consent);
 assert.equal(d.state.preflightWriter,1);assert.equal(d.state.preflightReader,1);
 assert.equal(d.state.insert,1);assert.equal(d.state.read,1);assert.equal(d.state.close,2);
 assert.equal(receipt.writerAuthenticated,true);assert.equal(receipt.readerAuthenticated,true);
 const proven=inspectB00106ConfirmedConsentReadback({consent,receipt});
 assert.equal(proven.ownerApprovalRecorded,true);
 assert.equal(proven.grantsClaim,false);assert.equal(proven.grantsAck,false);
 assert.match(B00106_CONSENT_INSERT_SQL,/ON CONFLICT DO NOTHING/);
 assert.match(B00106_CONSENT_READ_SQL,/consent_event_id=\$2::uuid/);
});
test('role or RLS drift rejects BEFORE any write',async()=>{
 for(const drift of [
  {writer:{actor:'postgres'}},{writer:{login:'postgres'}},
  {writer:{can_login:false}},{writer:{inherits_roles:true}},
  {writer:{can_update:true}},{writer:{can_select:true}},
  {writer:{rls_enabled:false}},{writer:{force_rls:false}},
  {writer:{extra_policy_count:1}},{writer:{writer_scoped_count:0}},
  {writer:{audit_fk_count:0}},{writer:{tls_active:false}},
  {reader:{can_insert:true}},{reader:{reader_scoped_count:0}},
  {reader:{login:'ai_task_b00106_consent_writer_dev'}}
 ]){
  const d=setup({proofDrift:drift});d.state.consent=makeConsent();
  await assert.rejects(recordB00106ConfirmedConsentOnce({
   writerClient:d.writer,readerClient:d.reader,consent:d.state.consent
  }),/B00106_CONSENT_DB_/);
  assert.equal(d.state.insert,0,JSON.stringify(drift));
 }
});
test('duplicate, missing row, changed digest and extra database fields fail closed',async()=>{
 for(const config of [
  {writerCount:0},{writerCount:2},{readCount:0},
  {readbackDrift:{command_sha256:'e'.repeat(64)}},
  {readbackDrift:{google_subject_sha256:'f'.repeat(64)}},
  {untrustedShape:true},{writerThrows:true},{readerThrows:true}
 ]){
  const d=setup(config);d.state.consent=makeConsent();
  await assert.rejects(recordB00106ConfirmedConsentOnce({
   writerClient:d.writer,readerClient:d.reader,consent:d.state.consent
  }),/B00106_CONSENT_DB_/);
 }
});
test('same writer/reader client and malformed consent cannot authenticate',async()=>{
 const d=setup();d.state.consent=makeConsent();
 await assert.rejects(recordB00106ConfirmedConsentOnce({
  writerClient:d.writer,readerClient:d.writer,consent:d.state.consent
 }),/DISTINCT_CLIENT_SESSIONS_REQUIRED/);
 await assert.rejects(recordB00106ConfirmedConsentOnce({
  writerClient:d.writer,readerClient:d.reader,
  consent:{...d.state.consent,extra:true}
 }),/EXACT_JOB_AND_DIGEST_FIELDS_REQUIRED/);
 await assert.rejects(recordB00106ConfirmedConsentOnce({
  writerClient:d.writer,readerClient:d.reader,
  consent:{...d.state.consent,confirmed_at:'2040-01-01T00:00:00.000Z'}
 }),/GOOGLE_TIME_OR_CONSENT_TIME_INVALID/);
 assert.equal(d.state.insert,0);
});
test('cleanup closes writer and reader on independent DB failure',async()=>{
 for(const bad of [{writerThrows:true},{readerThrows:true}]){
  const d=setup(bad);d.state.consent=makeConsent();
  const port=makeB00106ConfirmedConsentPort({
   withWriter:async()=>d.writer,withReader:async()=>d.reader});
  await assert.rejects(port(d.state.consent),/B00106_CONSENT_DB_/);
  assert.equal(d.state.close,2);
 }
});
test('config is pinned to direct DEV TLS, exact role, CA digest and no admin fallback',async()=>{
 const ca='-----BEGIN CERTIFICATE-----\nSYNTHETIC\n-----END CERTIFICATE-----\n';
 const settings={host:'db.xssrfshdrtdfupgqwfdw.supabase.co',port:5432,
  database:'postgres',user:ROLE.reader,password:'s'.repeat(48),
  caPem:ca,tlsServerName:'db.xssrfshdrtdfupgqwfdw.supabase.co',
  caSha256:sha(ca)};
 const d=setup();
 let options;
 const fake={...d.reader,connect:async()=>{},connectionParameters:settings,
  connection:{stream:{}}};
 const client=await connectB00106ConsentClient({
  kind:'reader',settings,createClient:opts=>{options=opts;return fake}});
 assert.equal(client,fake);assert.equal(options.ssl.rejectUnauthorized,true);
 assert.equal(options.ssl.servername,settings.host);assert.equal(options.ssl.minVersion,'TLSv1.2');
 for(const drift of [
  {user:'postgres'}, {host:'db.other-project.supabase.co'},
  {port:6543},{caSha256:'0'.repeat(64)},
  {tlsServerName:'elsewhere.invalid'},
  {password:'short'}
 ])await assert.rejects(connectB00106ConsentClient({
  kind:'reader',settings:{...settings,...drift},createClient:()=>fake}),/B00106_CONSENT_DB_/);
});

test('pre-issue consent role readiness uses real role SQL but never INSERTs or SELECTs consent',async()=>{
 const d=setup();
 const port=makeB00106ConsentPreflightPort({
  withWriter:async()=>d.writer,withReader:async()=>d.reader
 });
 const result=await port();
 assert.deepEqual(result,{
  kind:'B00106_CONSENT_TWO_ROLES_PREFLIGHT',ready:true,
  writerAuthenticated:true,readerAuthenticated:true,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
 assert.equal(d.state.preflightWriter,1);
 assert.equal(d.state.preflightReader,1);
 assert.equal(d.state.insert,0);
 assert.equal(d.state.read,0);
 assert.equal(d.state.close,2);
});
test('preflight refuses NOLOGIN, wrong role or policy drift before any consent write',async()=>{
 for(const drift of [
  {writer:{can_login:false}},
  {reader:{can_login:false}},
  {writer:{login:'postgres'}},
  {reader:{actor:'postgres'}},
  {writer:{rls_enabled:false}},
  {reader:{extra_policy_count:1}},
  {reader:{reader_scoped_count:0}},
  {writer:{audit_fk_count:0}},
  {reader:{tls_active:false}}
 ]){
  const d=setup({proofDrift:drift});
  const port=makeB00106ConsentPreflightPort({
   withWriter:async()=>d.writer,withReader:async()=>d.reader
  });
  await assert.rejects(port(),/B00106_CONSENT_DB_/);
  assert.equal(d.state.insert,0);
  assert.equal(d.state.read,0);
  assert.equal(d.state.close,2);
 }
});
test('preflight refuses unavailable or same writer/reader session and always closes opened clients',async()=>{
 const d=setup();
 await assert.rejects(makeB00106ConsentPreflightPort({
  withWriter:async()=>d.writer,
  withReader:async()=>{throw Error('NOLOGIN_CONNECT_REJECTED')}
 })(),/NOLOGIN_CONNECT_REJECTED/);
 assert.equal(d.state.close,1);
 const s=setup();
 await assert.rejects(makeB00106ConsentPreflightPort({
  withWriter:async()=>s.writer,
  withReader:async()=>s.writer
 })(),/PREFLIGHT_DISTINCT_SESSIONS_REQUIRED/);
 assert.equal(s.state.insert,0);
});

test('historical read uses exact owner and independent role, never writes',async()=>{
 const row=makeConsent();let closed=0;
 const reader={__b00106ConsentSyntheticTls:true,query:async(sql,values)=>{
  if(sql===B00106_CONSENT_ROLE_SQL)return {rowCount:1,rows:[roleProof('reader')]};
  assert.match(sql,/^SELECT .* WHERE job_id=\$1::uuid$/);assert.deepEqual(values,[B006_RECLAIM_BRIDGE]);
  return {command:'SELECT',rowCount:1,rows:[row]};
 },end:async()=>{closed++}};
 const read=makeB00106ExistingConsentReader({withReader:async()=>reader});
 const result=await read({ownerId:user.id,googleSubjectId:user.authSupabaseId});
 assert.deepEqual(result,{sourceSha256:row.source_sha256,reviewSha256:row.review_sha256,confirmedAt:row.confirmed_at});
 await assert.rejects(read({ownerId:'other-owner',googleSubjectId:user.authSupabaseId}),/OWNER_MISMATCH/);
 assert.equal(closed,2);
});
