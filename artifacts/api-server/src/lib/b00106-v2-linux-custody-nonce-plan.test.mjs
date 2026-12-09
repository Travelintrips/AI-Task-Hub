import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {TLSSocket} from 'node:tls';
import {EventEmitter} from 'node:events';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE as JOB} from './b00106-noeffect-reclaim.mjs';
import {V2_CUSTODIAN_EVENT_ID as EVENT,V2_CUSTODIAN_KIND as KIND} from './b00106-postnative-v2-contract.mjs';
import {b00106V2ConsentSigningBytes} from './b00106-postnative-v2-signed-consent.mjs';
import {B00106_V2_EVENT13_ONESHOT_INSERT_SQL as EVENT_SQL} from './b00106-v2-event13-insert-plan.mjs';
import {B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE as PURPOSE,
 B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN as DOMAIN} from './b00106-v2-linux-custody-attestation.mjs';
import {b00106V2LinuxEnrollmentSha256} from './b00106-v2-linux-enrollment.mjs';
import {
 prepareB00106V2LinuxCustodyNonceRecord as prepare,
 requireB00106V2LinuxCustodyNonceCandidate as requireCandidate,
 inspectB00106V2LinuxCustodyNoncePostCommit as readback,
 B00106_LINUX_CUSTODY_NONCE_COLUMNS as COLUMNS,
 B00106_LINUX_CUSTODY_NONCE_FIELDS as FIELDS,
 B00106_LINUX_CUSTODY_NONCE_INSERT_SQL as NONCE_SQL
} from './b00106-v2-linux-custody-nonce-plan.mjs';
import {
 B00106_EVENT13_WRITER_ROLE as ROLE,
 B00106_EVENT13_WRITER_PRINCIPAL_SQL as WRITER_SQL
} from './b00106-v2-event13-writer-principal.mjs';
import {
 executeB00106V2LinuxCustodyNonceIsolated as execute,
 B00106_LINUX_MIGRATION_FIXTURE_DATABASE as DB,
 B00106_LINUX_MIGRATION_FIXTURE_OPTIN as OPTIN,
 B00106_LINUX_NONCE_FIXTURE_IDLE_SQL as IDLE_SQL,
 B00106_LINUX_NONCE_FIXTURE_IDENTITY_SQL as IDENTITY_SQL,
 B00106_LINUX_NONCE_FIXTURE_CLOCK_SQL as CLOCK_SQL,
 B00106_LINUX_NONCE_FIXTURE_CATALOG_SQL as CATALOG_SQL
} from '../../../../scripts/dev/b00106-v2-linux-custody-nonce-isolated.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const iso=x=>new Date(x).toISOString();
const NOW=Date.now(),PORT=56329;
const previous=Object.fromEntries(['NODE_ENV','APP_ENV','B00106_LINUX_MIGRATION_FIXTURE_ENABLED'].map(k=>[k,process.env[k]]));
Object.assign(process.env,{NODE_ENV:'test',APP_ENV:'development',B00106_LINUX_MIGRATION_FIXTURE_ENABLED:OPTIN});
const sockets=[];
after(()=>{
 for(const s of sockets)s.destroy();
 for(const [k,v] of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v;
});
function fixture(){
 const custodian=generateKeyPairSync('ed25519'),verifier=generateKeyPairSync('ed25519');
 const pin=k=>sha(k.export({format:'der',type:'spki'}));
 const enrollment={kind:'B00106_V2_LINUX_CUSTODY_ENROLLMENT',version:1,
  environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',platform:'linux',
  bridgeJobId:JOB,eventId:EVENT,sourceCommit:POSTNATIVE_SOURCE,
  hostIdentitySha256:sha('SYNTHETIC_DISPOSABLE_HOST'),principal:'cstfixturecustodian',uid:24001,
  verifierPrincipal:'cstfixtureverifier',verifierUid:24002,
  custodianKeySha256:pin(custodian.publicKey),verifierKeySha256:pin(verifier.publicKey),
  ownerIssuerKeySha256:'26a3890cca73280882486eb8ec59cbc86acb338de465235ecc70a1b2df4046b3'};
 const enrollmentSha256=b00106V2LinuxEnrollmentSha256(enrollment);
 // Only synthetic signing-byte evidence. No 12-event lineage or OS custody is claimed here.
 const event={event_id:EVENT,kind:KIND,sender:'cst-dev-independent-source-verifier',
  payload:{scope:'CST-DEV-B00106-POSTNATIVE-V2',fixtureOnly:true,
   authProof:{version:1,nonce:Buffer.alloc(32,17).toString('base64url'),
    issuedAt:iso(NOW),expiresAt:iso(NOW+90000),signature:Buffer.alloc(64).toString('base64url')}}};
 event.payload.authProof.signature=sign(null,b00106V2ConsentSigningBytes('custodian',event),
  custodian.privateKey).toString('base64url');
 const payload=canonicalJson(event.payload);
 const plan={sql:EVENT_SQL,values:[JOB,EVENT,KIND,event.sender,payload],
  signedPayloadSha256:sha(b00106V2ConsentSigningBytes('custodian',event)),
  canonicalPayloadSha256:sha(payload)};
 const attestation={version:2,environment:'CST-DEV',platform:'linux',
  principal:enrollment.principal,uid:enrollment.uid,jobId:JOB,
  eventId:'B00106_V2_CUSTODIAN_EVENT13',purpose:PURPOSE,
  sourceSha256:sha(POSTNATIVE_SOURCE),payloadSha256:plan.signedPayloadSha256,
  custodianKeySha256:enrollment.custodianKeySha256,
  nonce:Buffer.alloc(32,19).toString('base64url'),observedAt:iso(NOW),expiresAt:iso(NOW+70000),
  hostIdentitySha256:enrollment.hostIdentitySha256,enrollmentSha256};
 const signature=sign(null,Buffer.from(DOMAIN+canonicalJson(attestation)+'\n'),verifier.privateKey).toString('base64url');
 return {plan,attestation,signature,enrollment,enrollmentSha256};
}
const POLICY="((job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (event_id = 'b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (kind = 'B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED'::text) AND (sender = 'cst-dev-independent-source-verifier'::text) AND (jsonb_typeof(payload) = 'object'::text) AND ((payload ->> 'scope'::text) = 'CST-DEV-B00106-POSTNATIVE-V2'::text) AND (jsonb_typeof((payload -> 'authProof'::text)) = 'object'::text) AND ((payload #>> '{authProof,version}'::text[]) = '1'::text) AND (COALESCE((payload #>> '{authProof,signature}'::text[]), ''::text) ~ '^[A-Za-z0-9_-]{86}$'::text))";
function writer(){
 return {current_role:ROLE,login_role:ROLE,transaction_read_only:'off',
  ssl_active:true,rolcanlogin:true,events_rls_enabled:true,events_force_rls:true,
  schema_bridge_usage:true,event13_actual_with_check:POLICY,applicable_insert_policy_count:1,
  password_not_expired:true,rolconnlimit:1,rolsuper:false,rolbypassrls:false,
  rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolinherit:false,
  role_owns_event_table:false,has_role_membership:false,schema_bridge_create:false,
  schema_public_create:false,events_table_select:false,events_table_insert:false,
  events_table_update:false,events_table_delete:false,events_table_truncate:false,
  events_table_references:false,events_table_trigger:false,events_any_column_select:false,
  events_any_column_update:false,events_any_column_references:false,
  actual_insert_columns:['event_id','job_id','kind','payload','sender']};
}
function fake(options={}){
 // Mock protocol/socket only for deterministic orchestration failure tests.
 // The separate psql PG17 fixture proves actual SCRAM/TLS/SQL behavior.
 const stream=new TLSSocket();sockets.push(stream);
 Object.defineProperties(stream,{remoteAddress:{value:'127.0.0.1'},remotePort:{value:PORT}});
 stream.authorized=true;
 stream.getProtocol=()=> 'TLSv1.3';
 stream.getPeerCertificate=()=>({raw:Buffer.from('SYNTHETIC_UNIT_PEER')});
 const connection=new EventEmitter();connection.stream=stream;
 const calls=[];let clockCalls=0;
 const row=x=>({rowCount:1,rows:[x]});
 const c={connectionParameters:{host:'127.0.0.1',port:PORT,database:DB,user:ROLE,
  ssl:{rejectUnauthorized:true,servername:'localhost',ca:'SYNTHETIC_UNIT_CA'}},
  connection,calls,query:async(sql,values)=>{
   calls.push({sql,values});
   if(sql===IDLE_SQL){connection.emit('readyForQuery',{status:options.idleStatus??'I'});
    return row({database_name:options.preDatabase??DB})}
   if(sql===IDENTITY_SQL)return row({database_name:DB,actor:ROLE,login:ROLE,
    server_address:'127.0.0.1',server_port:PORT,version:170012,isolation:'serializable',
    readonly:'off',tls:true,...options.identity});
   if(sql===WRITER_SQL)return row({...writer(),...options.writer});
   if(sql===CATALOG_SQL)return row({rls:true,force_rls:true,owned_by_writer:false,
    broad_insert:false,can_select:false,can_update:false,can_references:false,
    can_delete:false,can_truncate:false,can_trigger:false,insert_columns:COLUMNS.slice().sort(),
    exact_policy:"((job_id = '"+JOB+"'::uuid) AND (event_id = '"+EVENT+"'::text) AND (purpose = '"+PURPOSE+"'::text))",
    policy_count:1,deferred_event_fk_count:1,invoker_commit_guard_count:1,...options.catalog});
   if(sql===CLOCK_SQL){clockCalls++;return row({now_ms:String(
    options.lateClock&&clockCalls>1?NOW+100000:options.clock??NOW)})}
   if(sql===NONCE_SQL&&options.failNonce)throw Error('23505_SYNTHETIC_NONCE_DUPLICATE');
   if(sql===EVENT_SQL&&options.failEvent)throw Error('23505_SYNTHETIC_EVENT_DUPLICATE');
   if(sql===NONCE_SQL||sql===EVENT_SQL)return {command:'INSERT',rowCount:1,rows:[]};
   if(sql==='COMMIT'){
    if(options.failCommit)throw Error('SYNTHETIC_COMMIT_ACK_LOST');
    return {command:options.malformedCommit?'ROLLBACK':'COMMIT'};
   }
   if(sql==='ROLLBACK'&&options.failRollback)throw Error('SYNTHETIC_CONNECTION_LOST');
   return {command:sql.startsWith('BEGIN')?'BEGIN':sql.startsWith('SET')?'SET':sql};
  }};
 return c;
}
function observed(candidate){
 const r=candidate.record;
 return {candidate,nowMs:NOW+50,
  observedNonceRow:{...Object.fromEntries(COLUMNS.map((k,i)=>[k,r[FIELDS[i]]])),
   consumed_at:iso(NOW+10)},
  observedEventRow:{id:'11111111-1111-4111-8111-111111111113',job_id:JOB,event_id:EVENT,
   kind:KIND,sender:'cst-dev-independent-source-verifier',
   payload:JSON.parse(candidate.eventValues[4]),received_at:iso(NOW+5)}};
}

test('nonce proposal binds exact bytes, v2 host/enrollment and separate decoded nonce without authority',()=>{
 const input=fixture(),r=prepare(input);
 assert.equal(r.record.nonceSha256,sha(Buffer.from(input.attestation.nonce,'base64url')));
 assert.notEqual(r.record.nonceSha256,sha(input.attestation.nonce));
 assert.equal(r.record.payloadSha256,input.plan.signedPayloadSha256);
 assert.equal(r.record.enrollmentSha256,input.enrollmentSha256);
 assert.equal(r.record.hostIdentitySha256,input.enrollment.hostIdentitySha256);
 assert.equal(r.record.verifierKeySha256,input.enrollment.verifierKeySha256);
 assert.equal(r.record.attestationJson,canonicalJson(input.attestation));
 assert.equal(r.record.attestationSignature,input.signature);
 assert.equal(r.record.enrollmentJson,canonicalJson(input.enrollment));
 assert.equal(r.eventSql,EVENT_SQL);assert.equal(r.eventValues.length,5);
 for(const key of ['signaturesAuthenticatedHere','hostIdentityAuthenticated','privateKeyCustodyAuthenticated',
  'databaseAuthenticated','noncePersisted','event13Written','liveLedgerScopeApproved','ownerApprovalRecorded',
  'grantsClaim','grantsWorker','grantsAck'])assert.equal(r[key],false);
 assert.throws(()=>requireCandidate(JSON.parse(JSON.stringify(r))),/LOCAL_SOURCE_CANDIDATE_REQUIRED/);
 assert.throws(()=>{r.eventValues[4]='{}'},TypeError);
});
test('altered SQL, columns, payload bytes or declared hashes cannot produce a nonce candidate',()=>{
 for(const mutate of [
  x=>x.plan.sql='DELETE FROM ai_task_bridge.job_events',
  x=>x.plan.values.push('unapproved-column'),
  x=>x.plan.values[0]='11111111-1111-4111-8111-111111111111',
  x=>x.plan.values[2]='JOB_CLAIMED',
  x=>x.plan.values[4]=' '+x.plan.values[4],
  x=>x.plan.values[4]=canonicalJson({...JSON.parse(x.plan.values[4]),injected:true}),
  x=>x.plan.signedPayloadSha256='a'.repeat(64),
  x=>x.plan.canonicalPayloadSha256='b'.repeat(64)
 ]){const f=fixture();mutate(f);assert.throws(()=>prepare(f),/B00106_/)}
});
test('missing or noncanonical independent signature cannot discard durable proof',()=>{
 for(const signature of [undefined,'bad',Buffer.alloc(64).toString('base64')]){
  assert.throws(()=>prepare({...fixture(),signature}),/CANONICAL_ATTESTATION_SIGNATURE_REQUIRED/);
 }
});
test('v1, wrong host/enrollment/source/UID and consent-domain nonce are rejected',()=>{
 for(const change of [
  {version:1},{hostIdentitySha256:'1'.repeat(64)},{enrollmentSha256:'2'.repeat(64)},
  {sourceSha256:sha('3fe0c17450f90c5304150950131ef486636e0843')},{uid:24003},
  {principal:'cstother'},{nonce:Buffer.alloc(32,17).toString('base64url')}
 ]){const f=fixture();Object.assign(f.attestation,change);assert.throws(()=>prepare(f),/B00106_/)}
});
test('positive bounded window and full uint32 Linux UID range are consistent with proposed bigint',()=>{
 for(const expiry of [NOW,NOW-1,NOW+90001]){
  const f=fixture();f.attestation.expiresAt=iso(expiry);
  assert.throws(()=>prepare(f),/BOUNDED_POSITIVE_ATTESTATION_WINDOW_REQUIRED/);
 }
 const f=fixture();f.enrollment.uid=4294967294;f.attestation.uid=4294967294;
 f.enrollmentSha256=b00106V2LinuxEnrollmentSha256(f.enrollment);
 f.attestation.enrollmentSha256=f.enrollmentSha256;
 const r=prepare(f);assert.equal(r.record.uid,4294967294);assert.match(NONCE_SQL,/\$14::bigint/);
 f.enrollment.uid=4294967295;
 assert.throws(()=>b00106V2LinuxEnrollmentSha256(f.enrollment),/B00106_/);
});
test('dual readback detects actual payload mismatch and expired receipts never become admission',()=>{
 const r=prepare(fixture()),v=observed(r);
 assert.equal(readback(v).freshAtReadback,true);
 assert.equal(readback({...v,nowMs:NOW+70001}).freshAtReadback,false);
 assert.equal(readback({...v,nowMs:NOW+70001}).status,'EXPIRED_POSTCOMMIT_NO_GO');
 assert.throws(()=>readback({...v,observedNonceRow:{...v.observedNonceRow,payload_sha256:'f'.repeat(64)}}),/NONCE_ROW_BINDING_MISMATCH/);
 assert.throws(()=>readback({...v,observedNonceRow:{...v.observedNonceRow,attestation_json:'{}'}}),/NONCE_ROW_BINDING_MISMATCH/);
 assert.throws(()=>readback({...v,observedEventRow:{...v.observedEventRow,payload:{forged:true}}}),/EVENT_ROW_BINDING_MISMATCH/);
 const bigintUid={...v,observedNonceRow:{...v.observedNonceRow,uid:String(v.observedNonceRow.uid)}};
 assert.equal(readback(bigintUid).rowContentsMatch,true);
 assert.equal(readback(v).databaseReaderAuthenticated,false);
});
test('isolated executor is default disabled and cannot point at hosted CST-DEV or postgres database',async()=>{
 const candidate=prepare(fixture()),c=fake();
 delete process.env.B00106_LINUX_MIGRATION_FIXTURE_ENABLED;
 await assert.rejects(execute({client:c,candidate}),/NO_GO_LIVE_NONCE_SCOPE_NOT_APPROVED/);
 assert.equal(c.calls.length,0);
 process.env.B00106_LINUX_MIGRATION_FIXTURE_ENABLED=OPTIN;
 for(const patch of [{host:'db.xssrfshdrtdfupgqwfdw.supabase.co'},{database:'postgres'}]){
  const x=fake();Object.assign(x.connectionParameters,patch);
  await assert.rejects(execute({client:x,candidate}),/EXACT_LOOPBACK_TLS_FIXTURE_CLIENT_REQUIRED/);
  assert.equal(x.calls.length,0);
 }
});
test('pre-existing or aborted transactions are rejected without rolling back caller work',async()=>{
 for(const idleStatus of ['T','E',undefined]){
  const c=fake({idleStatus:idleStatus??'?'});
  await assert.rejects(execute({client:c,candidate:prepare(fixture())}),/FRESH_UNSHARED_IDLE_CONNECTION_REQUIRED/);
  assert.deepEqual(c.calls.map(x=>x.sql),[IDLE_SQL]);
  assert.equal(c.connection.listenerCount('readyForQuery'),0);
 }
});
test('real-session identity, FORCE RLS, scoped nonce policy and grant drift fail before either insert',async()=>{
 for(const options of [
  {identity:{login:'qa_admin'}},{identity:{database_name:'postgres'}},{identity:{tls:false}},
  {writer:{events_force_rls:false}},{catalog:{force_rls:false}},
  {catalog:{insert_columns:[...COLUMNS,'consumed_at'].sort()}},
  {catalog:{policy_count:2}},{catalog:{deferred_event_fk_count:0}}
 ]){
  const c=fake(options);
  await assert.rejects(execute({client:c,candidate:prepare(fixture())}),/B00106_/);
  assert.equal(c.calls.some(x=>x.sql===NONCE_SQL||x.sql===EVENT_SQL),false);
  assert.equal(c.calls.at(-1).sql,'ROLLBACK');
 }
});
test('freshness uses database time before inserts and again before commit',async()=>{
 for(const options of [{clock:NOW-6000},{clock:NOW+70001},{lateClock:true}]){
  const c=fake(options);
  await assert.rejects(execute({client:c,candidate:prepare(fixture())}),/DATABASE_FRESHNESS_REJECTED/);
  assert.equal(c.calls.some(x=>x.sql==='COMMIT'),false);
  assert.equal(c.calls.at(-1).sql,'ROLLBACK');
 }
});
test('nonce or event failure rolls back whole fixed transaction without retry',async()=>{
 for(const options of [{failNonce:true},{failEvent:true}]){
  const c=fake(options);
  await assert.rejects(execute({client:c,candidate:prepare(fixture())}),/SYNTHETIC_.*DUPLICATE/);
  assert.equal(c.calls.filter(x=>x.sql===NONCE_SQL).length,1);
  assert.equal(c.calls.filter(x=>x.sql===EVENT_SQL).length,options.failNonce?0:1);
  assert.equal(c.calls.some(x=>x.sql==='COMMIT'),false);
  assert.equal(c.calls.at(-1).sql,'ROLLBACK');
 }
});
test('commit errors or malformed replies remain UNKNOWN even when rollback replies successfully',async()=>{
 for(const options of [{failCommit:true},{malformedCommit:true},{failCommit:true,failRollback:true}]){
  const c=fake(options);
  await assert.rejects(execute({client:c,candidate:prepare(fixture())}),e=>{
   assert.equal(e.commitOutcomeUnknown,true);assert.equal(e.retryAllowed,false);
   assert.equal(e.independentReconciliationRequired,true);
   assert.equal(Object.hasOwn(e,'writesPerformed'),false);return /COMMIT_OUTCOME_UNKNOWN/.test(e.message);
  });
  assert.equal(c.calls.filter(x=>x.sql==='COMMIT').length,1);
 }
});
test('rollback loss is not mislabeled as zero persisted writes',async()=>{
 const c=fake({failEvent:true,failRollback:true});
 await assert.rejects(execute({client:c,candidate:prepare(fixture())}),e=>
  e.rollbackOutcomeUnknown===true&&e.retryAllowed===false&&/ROLLBACK_UNCONFIRMED/.test(e.message));
});
test('successful unit transaction is fixture-only and leaves independent readback and live authority false',async()=>{
 const candidate=prepare(fixture()),c=fake(),r=await execute({client:c,candidate});
 const writes=c.calls.filter(x=>x.sql===NONCE_SQL||x.sql===EVENT_SQL||x.sql==='COMMIT');
 assert.deepEqual(writes.map(x=>x.sql),[NONCE_SQL,EVENT_SQL,'COMMIT']);
 assert.deepEqual(writes[1].values,candidate.eventValues);
 assert.equal(r.fixtureOnly,true);assert.equal(r.syntheticNonceRowsInserted,1);
 assert.equal(r.independentPostCommitReadbackVerified,false);
 assert.equal(r.liveEvent13Authorized,false);assert.equal(r.liveLedgerScopeApproved,false);
 assert.equal(c.calls.some(x=>/SET CONSTRAINTS/.test(x.sql)),false);
});
