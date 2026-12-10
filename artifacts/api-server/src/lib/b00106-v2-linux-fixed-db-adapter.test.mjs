import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {TLSSocket} from 'node:tls';
import {EventEmitter} from 'node:events';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {B006_RECLAIM_BATCH as BATCH,B006_RECLAIM_BRIDGE as JOB,
 B006_RECLAIM_CALLBACK as CALLBACK,B006_RECLAIM_INSTRUCTION_SHA as INSTRUCTION}
 from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_REFRESH_CUSTODIAN,
 POSTNATIVE_REFRESH_OWNER,POSTNATIVE_RUN,POSTNATIVE_SOURCE,POSTNATIVE_IMMUTABLE}
 from './b00106-postnative-recovery.mjs';
import {V2_CUSTODIAN_EVENT_ID as EVENT,V2_CUSTODIAN_KIND as KIND,V2_SCOPE}
 from './b00106-postnative-v2-contract.mjs';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {b00106V2ConsentSigningBytes} from './b00106-postnative-v2-signed-consent.mjs';
import {prepareB00106V2PublicTrustCandidate} from './b00106-v2-public-trust-candidate.mjs';
import {b00106V2LinuxEnrollmentSha256} from './b00106-v2-linux-enrollment.mjs';
import {B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN as DOMAIN,
 B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE as PURPOSE}
 from './b00106-v2-linux-custody-attestation.mjs';
import {B00106_EVENT13_WRITER_ROLE as WRITER,B00106_EVENT13_WRITER_PRINCIPAL_SQL as WRITER_SQL}
 from './b00106-v2-event13-writer-principal.mjs';
import {B00106_POSTNATIVE_READER_ROLE as READER,B00106_POSTNATIVE_READER_PRINCIPAL_SQL as READER_SQL}
 from './b00106-postnative-reader-principal.mjs';
import {B00106_LINUX_CUSTODY_NONCE_COLUMNS as COLUMNS,
 B00106_LINUX_CUSTODY_NONCE_INSERT_SQL as NONCE_SQL,
 B00106_LINUX_CUSTODY_NONCE_PROPOSED_TABLE as NONCE_TABLE}
 from './b00106-v2-linux-custody-nonce-plan.mjs';
import {B00106_V2_EVENT13_ONESHOT_INSERT_SQL as EVENT_SQL}
 from './b00106-v2-event13-insert-plan.mjs';
import {readB00106V2LinuxFixedPreflight as preflight,
 runB00106V2LinuxFixedOsAdmission as osAdmission,
 discardB00106V2LinuxFixedOsAdmission as discardAdmission,
 executeB00106V2LinuxFixedTransaction as execute,readB00106V2LinuxFixedPostCommit as readback,
 B00106_FIXED_DB_FIXTURE_DATABASE as DB,B00106_FIXED_DB_FIXTURE_OPTIN as OPTIN,
 B00106_FIXED_DB_IDLE_SQL as IDLE_SQL,B00106_FIXED_DB_IDENTITY_SQL as IDENTITY_SQL,
 B00106_FIXED_DB_READER_CATALOG_SQL as READER_CATALOG_SQL,
 B00106_FIXED_DB_NONCE_CATALOG_SQL as NONCE_CATALOG_SQL,
 B00106_FIXED_DB_JOB_SQL as JOB_SQL,B00106_FIXED_DB_EVENTS_SQL as EVENTS_SQL,
 B00106_FIXED_DB_NONCE_READBACK_SQL as NONCE_READ_SQL,
 B00106_FIXED_DB_EVENT_READBACK_SQL as EVENT_READ_SQL}
 from './b00106-v2-linux-fixed-db-adapter.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex'),stamp=x=>new Date(x).toISOString();
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const NOW=Date.now(),AT=NOW-620000,PORT=56329,OP=id(900);
const third=id(103),sender='cst-dev-independent-source-verifier';
const context=(now=NOW,deadline=NOW+600000)=>({operationId:OP,notBefore:stamp(now-1000),
 expiresAt:stamp(now+119000),credentialDeadline:stamp(deadline)});
const clone=x=>JSON.parse(JSON.stringify(x));
function legacy(){
 const orig='abcdefab-1234-4000-8000-abcdefabcdef',second=id(102);
 const row={batch_id:BATCH,job_key:'B001-06',id:JOB,source:'OPENCLAW',external_id:'batch:'+BATCH+':job:B001-06',
  expected_callback_id:CALLBACK,batch_status:'PENDING',bridge_status:'RUNNING',owner:'gpt02-dev',
  callback_id:null,callback_received_at:null,result_verified_at:null,evidence:[],
  lease_token:third,lease_until:stamp(AT-1800000)};
 const events=[
  {id:id(1),kind:'JOB_CREATED',sender:'OPENCLAW',event_id:'created:'+JOB,payload:{}},
  {id:id(2),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+orig,payload:{}},
  {id:id(3),kind:'B00106_NO_EFFECT_VERIFIED',sender,event_id:'verify-original',payload:{originalClaimReceiptId:id(2),originalFenceSha256:sha(orig),instructionSha256:INSTRUCTION,evidenceSha256:'a'.repeat(64)}},
  {id:id(4),kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',event_id:'owner-original',payload:{originalClaimReceiptId:id(2),custodianReceiptId:id(3),evidenceSha256:'a'.repeat(64)}},
  {id:id(5),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+second,payload:{b006NoEffectReclaim:true,originalClaimReceiptId:id(2),custodianReceiptId:id(3),ownerReceiptId:id(4),evidenceSha256:'a'.repeat(64)}},
  {id:id(6),kind:'B00106_NO_EFFECT_RETRY1_VERIFIED',sender,event_id:'verify-retry1',payload:{originalClaimReceiptId:id(2),currentClaimReceiptId:id(5),currentFenceSha256:sha(second),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256,evidenceSha256:'b'.repeat(64)}},
  {id:id(7),kind:'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED',sender:'OWNER',event_id:'owner-retry1',payload:{currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:'b'.repeat(64)}},
  {id:id(8),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+third,payload:{b006NoEffectRetry1:true,currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7),evidenceSha256:'b'.repeat(64),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256}}
 ];
 events.forEach((e,i)=>{e.received_at=stamp(AT-90000+i*5000)});
 const body={thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,
  ...POSTNATIVE_IMMUTABLE,evidenceSha256:'c'.repeat(64),deviceObservedAt:stamp(AT-30000)};
 events.push({id:id(9),kind:POSTNATIVE_CUSTODIAN,sender,event_id:'b00106-postnative-verified:'+JOB,received_at:stamp(AT-25000),payload:body});
 events.push({id:id(10),kind:POSTNATIVE_OWNER,sender:'OWNER',event_id:'b00106-postnative-owner-approved:'+JOB,received_at:stamp(AT-10000),payload:{thirdClaimReceiptId:id(8),custodianReceiptId:id(9),evidenceSha256:body.evidenceSha256,ownerId:'synthetic-old-owner'}});
 events.push({id:id(11),kind:POSTNATIVE_REFRESH_CUSTODIAN,sender,event_id:'refreshed-custodian-once',received_at:stamp(AT+285000),payload:{...POSTNATIVE_IMMUTABLE,previousCustodianReceiptId:id(9),previousOwnerReceiptId:id(10),thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,evidenceSha256:body.evidenceSha256,deviceObservedAt:stamp(AT+280000)}});
 events.push({id:id(12),kind:POSTNATIVE_REFRESH_OWNER,sender:'OWNER',event_id:'refreshed-owner-once',received_at:stamp(AT+300000),payload:{thirdClaimReceiptId:id(8),previousOwnerReceiptId:id(10),custodianReceiptId:id(11),evidenceSha256:body.evidenceSha256,ownerId:'synthetic-renewed-owner'}});
 return {row,events};
}
const OWNER_PUBLIC='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAYoRVy3d/34yNz/ms88XrlFwbKE3fC1lDrOBxzgn7dG4=\n-----END PUBLIC KEY-----\n';
function fixtureProof(snapshot,now=NOW){
 const dir=mkdtempSync(join(tmpdir(),'b00106-fixed-db-proof-')),trust=join(dir,'trust'),enroll=join(dir,'enroll');
 mkdirSync(trust,{mode:0o700});mkdirSync(enroll,{mode:0o700});
 const custodian=generateKeyPairSync('ed25519'),verifier=generateKeyPairSync('ed25519');
 const cp=custodian.publicKey.export({format:'pem',type:'spki'}),vp=verifier.publicKey.export({format:'pem',type:'spki'});
 const target=prepareB00106V2PublicTrustCandidate({custodianPublicPem:cp,ownerIssuerPublicPem:OWNER_PUBLIC});
 for(const [file,data] of [['manifest.json',target.manifestJson],['custodian-public.pem',cp],['owner-issuer-public.pem',OWNER_PUBLIC]])
  writeFileSync(join(trust,file),data,{mode:0o600});
 const enrollment={kind:'B00106_V2_LINUX_CUSTODY_ENROLLMENT',version:1,environment:'CST-DEV',
  projectRef:'xssrfshdrtdfupgqwfdw',platform:'linux',bridgeJobId:JOB,eventId:EVENT,sourceCommit:POSTNATIVE_SOURCE,
  hostIdentitySha256:sha('DISPOSABLE_FIXED_DB_HOST'),principal:'cstfixturecustodian',uid:24001,
  verifierPrincipal:'cstfixtureverifier',verifierUid:24002,custodianKeySha256:target.manifest.spkiSha256.custodian,
  verifierKeySha256:sha(verifier.publicKey.export({format:'der',type:'spki'})),
  ownerIssuerKeySha256:target.manifest.spkiSha256.ownerIssuer};
 writeFileSync(join(enroll,'enrollment.json'),canonicalJson(enrollment)+'\n',{mode:0o600});
 writeFileSync(join(enroll,'verifier-public.pem'),vp,{mode:0o600});
 const ev=snapshot.previousEvents;
 const signedEvent={event_id:EVENT,kind:KIND,sender,payload:{...POSTNATIVE_IMMUTABLE,scope:V2_SCOPE,
  previousCustodianReceiptId:ev[10].id,previousOwnerReceiptId:ev[11].id,thirdClaimReceiptId:ev[7].id,
  thirdFenceSha256:sha(ev[7].event_id.slice('claimed:'.length)),nativeRunId:POSTNATIVE_RUN,
  evidenceSha256:ev[10].payload.evidenceSha256,deviceObservedAt:stamp(now-1000),
  authProof:{version:1,nonce:randomBytes(32).toString('base64url'),issuedAt:stamp(now),
   expiresAt:stamp(now+90000),signature:''}}};
 signedEvent.payload.authProof.signature=sign(null,b00106V2ConsentSigningBytes('custodian',signedEvent),custodian.privateKey).toString('base64url');
 const attestation={version:2,environment:'CST-DEV',platform:'linux',principal:enrollment.principal,uid:enrollment.uid,
  jobId:JOB,eventId:'B00106_V2_CUSTODIAN_EVENT13',purpose:PURPOSE,sourceSha256:sha(POSTNATIVE_SOURCE),
  payloadSha256:sha(b00106V2ConsentSigningBytes('custodian',signedEvent)),custodianKeySha256:enrollment.custodianKeySha256,
  nonce:randomBytes(32).toString('base64url'),observedAt:stamp(now),expiresAt:stamp(now+70000),
  hostIdentitySha256:enrollment.hostIdentitySha256,enrollmentSha256:b00106V2LinuxEnrollmentSha256(enrollment)};
 const signature=sign(null,Buffer.from(DOMAIN+canonicalJson(attestation)+'\n'),verifier.privateKey).toString('base64url');
 return {proof:{signedEvent,attestation,signature,trustRoot:trust,trustOwnerUid:process.getuid?.()??0,
  enrollmentRoot:enroll,enrollmentOwnerUid:process.getuid?.()??0},cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
const EVENT_POLICY="((job_id = '"+JOB+"'::uuid) AND (event_id = '"+EVENT+"'::text) AND (kind = '"+KIND+"'::text) AND (sender = '"+sender+"'::text) AND (jsonb_typeof(payload) = 'object'::text) AND ((payload ->> 'scope'::text) = 'CST-DEV-B00106-POSTNATIVE-V2'::text) AND (jsonb_typeof((payload -> 'authProof'::text)) = 'object'::text) AND ((payload #>> '{authProof,version}'::text[]) = '1'::text) AND (COALESCE((payload #>> '{authProof,signature}'::text[]), ''::text) ~ '^[A-Za-z0-9_-]{86}$'::text))";
function writerPrincipal(){
 return {current_role:WRITER,login_role:WRITER,transaction_read_only:'off',ssl_active:true,rolcanlogin:true,
  events_rls_enabled:true,events_force_rls:true,schema_bridge_usage:true,event13_actual_with_check:EVENT_POLICY,
  applicable_insert_policy_count:1,password_not_expired:true,rolconnlimit:1,rolsuper:false,rolbypassrls:false,
  rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolinherit:false,role_owns_event_table:false,
  has_role_membership:false,schema_bridge_create:false,schema_public_create:false,events_table_select:false,
  events_table_insert:false,events_table_update:false,events_table_delete:false,events_table_truncate:false,
  events_table_references:false,events_table_trigger:false,events_any_column_select:false,
  events_any_column_update:false,events_any_column_references:false,
  actual_insert_columns:['event_id','job_id','kind','payload','sender']};
}
function readerPrincipal(){
 const r={current_role:READER,login_role:READER,transaction_read_only:'on',rolcanlogin:true,tls_active:true,
  public_usage:true,bridge_usage:true,rolsuper:false,rolbypassrls:false,rolcreaterole:false,
  rolcreatedb:false,rolreplication:false,public_create:false,bridge_create:false,has_role_membership:false};
 for(const t of ['batches','batch_jobs','bridge_jobs','events']){
  for(const p of ['select','rls','scoped_policy'])r[t+'_'+p]=true;
  for(const p of ['insert','update','delete','truncate','references','trigger','maintain','column_insert','column_update','column_references'])r[t+'_'+p]=false;
 }
 return r;
}
function readerCatalog(){
 const policies=[
  ['public.autonomous_batches','b00106_observer_batch',"((id = '"+BATCH+"'::uuid) AND (company_id = 'default'::text))"],
  ['public.autonomous_batch_jobs','b00106_observer_batch_job',"((batch_id = '"+BATCH+"'::uuid) AND (job_key = 'B001-06'::text))"],
  ['ai_task_bridge.jobs','b00106_observer_bridge',"((id = '"+JOB+"'::uuid) AND (source = 'OPENCLAW'::text) AND (external_id = 'batch:"+BATCH+":job:B001-06'::text))"],
  ['ai_task_bridge.job_events','b00106_observer_events',"(job_id = '"+JOB+"'::uuid)"],
  [NONCE_TABLE,'b00106_linux_custody_nonce_read_dev',"((job_id = '"+JOB+"'::uuid) AND (event_id = '"+EVENT+"'::text) AND (purpose = '"+PURPOSE+"'::text))"]
 ];
 return policies.map(([table_name,name,using])=>({table_name,relation_kind:'r',rls:true,
  force_rls:[NONCE_TABLE,'ai_task_bridge.job_events'].includes(table_name),owned_by_reader:false,
  can_select:true,can_mutate:false,policies:[{name,using,command:'r',permissive:true,exact_role:true,check:null}]}));
}
function nonceCatalog(){return {rls:true,force_rls:true,owned_by_writer:false,broad_insert:false,excess_privilege:false,
 insert_columns:COLUMNS.slice().sort(),exact_policy:"((job_id = '"+JOB+"'::uuid) AND (event_id = '"+EVENT+"'::text) AND (purpose = '"+PURPOSE+"'::text))",
 policy_count:1,key_constraints:['FOREIGN KEY (event_id) REFERENCES ai_task_bridge.job_events(event_id) DEFERRABLE INITIALLY DEFERRED',
  'PRIMARY KEY (nonce_sha256)','UNIQUE (job_id, event_id)'],invoker_commit_guard_count:1};}
const sockets=[];let backend=5100;
function fake(role,state,change={}){
 // Protocol mocks are used only for deterministic failure paths; actual pg/TLS
 // integration is a separately named opt-in test below, never inferred here.
 const stream=new TLSSocket();sockets.push(stream);
 Object.defineProperties(stream,{remoteAddress:{value:'127.0.0.1'},remotePort:{value:PORT}});
 stream.authorized=true;stream.getProtocol=()=> 'TLSv1.3';stream.getPeerCertificate=()=>({raw:Buffer.from('UNIT_ONLY')});
 const connection=new EventEmitter();connection.stream=stream;
 const calls=[];let identityCalls=0,pendingNonce,pendingEvent,readonly=false;
 const row=x=>({rowCount:1,rows:[x]});const pid=++backend;
 return {connectionParameters:{host:'127.0.0.1',port:PORT,database:DB,user:role,
  ssl:{rejectUnauthorized:true,servername:'localhost',ca:'UNIT_ONLY'}},connection,calls,
  end:async()=>{},query:async(sql,values)=>{
   calls.push({sql,values});
   if(sql===IDLE_SQL){connection.emit('readyForQuery',{status:change.idle??'I'});return row({database_name:DB})}
   if(sql.startsWith('BEGIN')){if(change.failBegin)throw Error('SYNTHETIC_BEGIN_ACK_LOST');readonly=sql.includes('READ ONLY');return {command:'BEGIN'}}
   if(sql.startsWith('SET LOCAL'))return {command:'SET'};
   if(sql===IDENTITY_SQL){identityCalls++;return row({database_name:DB,actor:role,login:role,backend_pid:pid,
    server_address:'127.0.0.1',server_port:PORT,version:170012,isolation:readonly?'repeatable read':'serializable',
    readonly:readonly?'on':'off',tls:true,rolcanlogin:true,rolconnlimit:1,rolsuper:false,rolbypassrls:false,
    rolinherit:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,has_membership:false,
    finite_credential_deadline:true,credential_deadline_ms:String(NOW+600000),
    now_ms:String(change.lateClock&&identityCalls>1?NOW+120000:change.dynamicClock?Date.now():change.now??NOW),...change.identity})}
   if(sql===READER_SQL)return row({...readerPrincipal(),...change.principal});
   if(sql===WRITER_SQL)return row({...writerPrincipal(),...change.principal});
   if(sql===READER_CATALOG_SQL){const rows=readerCatalog();change.catalog?.(rows);return {rows,rowCount:rows.length}}
   if(sql===NONCE_CATALOG_SQL)return row({...nonceCatalog(),...change.nonceCatalog});
   if(sql===JOB_SQL)return row(clone(state.row));
   if(sql===EVENTS_SQL)return {rows:clone(state.events),rowCount:state.events.length};
   if(sql===NONCE_SQL){
    if(change.failNonce||state.nonce)throw Error('23505_SYNTHETIC_DUPLICATE_NONCE');
    pendingNonce={...Object.fromEntries(COLUMNS.map((k,i)=>[k,values[i]])),
     consumed_at:stamp(change.dynamicClock?Date.now():NOW)};
    return {command:'INSERT',rowCount:1};
   }
   if(sql===EVENT_SQL){
    if(change.failEvent)throw Error('23505_SYNTHETIC_DUPLICATE_EVENT');
    pendingEvent={id:id(13),job_id:values[0],event_id:values[1],kind:values[2],sender:values[3],
     payload:JSON.parse(values[4]),received_at:stamp(change.dynamicClock?Date.now():NOW)};
    return {command:'INSERT',rowCount:change.zeroEvent?0:1};
   }
   if(sql===NONCE_READ_SQL)return state.nonce?row({...clone(state.nonce),...change.nonceRow}):{rows:[],rowCount:0};
   if(sql===EVENT_READ_SQL)return state.event?row({...clone(state.event),...change.eventRow}):{rows:[],rowCount:0};
   if(sql==='COMMIT'){
    if(pendingNonce&&pendingEvent){state.nonce=pendingNonce;state.event=pendingEvent;state.events.push(pendingEvent)}
    if(change.failCommit)throw Error('SYNTHETIC_COMMIT_ACK_LOST');
    return {command:change.malformedCommit?'ROLLBACK':'COMMIT'};
   }
   if(sql==='ROLLBACK'){if(change.failRollback)throw Error('SYNTHETIC_ROLLBACK_FAILED');pendingNonce=null;pendingEvent=null;return {command:'ROLLBACK'}}
   throw Error('UNEXPECTED_SQL');
  }};
}

// The harness may request only public synthetic rows for its disposable seed.
// This mode neither imports pg nor connects/signs/provisions any live resource.
if(process.env.B00106_FIXED_DB_EXPORT_FIXTURE==='PUBLIC_DISPOSABLE_ROWS_ONLY'){
 if(process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development')throw Error('DISPOSABLE_EXPORT_CONTEXT_REQUIRED');
 process.stdout.write(JSON.stringify(legacy())+'\n');
}else{
 const composedOptin=process.env.B00106_FIXED_DB_OS_COMPOSED_FIXTURE;
 const composed=composedOptin!==undefined;
 if(composed){
  assert.equal(composedOptin,'ACTUAL_LINUX_OS_AND_PG17_ONLY');
  assert.equal(process.platform,'linux');assert.equal(process.getuid(),0);
  assert.ok(process.env.B00106_FIXED_DB_INTEGRATION_JSON,'composed proof requires the actual PG17 fixture');
 }
 const keys=['NODE_ENV','APP_ENV','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED','B00106_LINUX_FIXED_DB_ADAPTER_ENABLED'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{NODE_ENV:'test',APP_ENV:'development',B00106_LINUX_FIXED_DB_FIXTURE_ENABLED:OPTIN});
 after(()=>{for(const s of sockets)s.destroy();for(const [k,v] of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v});
 async function setup(change={}){
  const state=legacy(),reader=fake(READER,state,change);
  const snapshot=await preflight({client:reader,context:context()});
  const f=fixtureProof(snapshot);return {state,snapshot,reader,...f};
 }
 async function withLiveMode(fn){
  const names=['NODE_ENV','NODE_TEST_CONTEXT','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED',
   'B00106_LINUX_FIXED_DB_ADAPTER_ENABLED','B00106_LINUX_OS_FIXTURE_ENABLED'];
  const saved=Object.fromEntries(names.map(k=>[k,process.env[k]]));
  delete process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED;
  delete process.env.B00106_LINUX_OS_FIXTURE_ENABLED;delete process.env.NODE_TEST_CONTEXT;
  process.env.NODE_ENV='development';process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED='true';
  try{return await fn()}finally{
   for(const [k,v]of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v;
  }
 }
 test('default off, host admission booleans and fabricated live clients cannot authorize writes',async()=>{
  delete process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED;
  const c=fake(WRITER,legacy());
  await assert.rejects(execute({client:c,context:context(),hostAdmission:{authenticated:true}}),/INERT_DEFAULT_OFF/);
  process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED='true';
  await assert.rejects(execute({client:c,context:context(),hostAdmission:{authenticated:true}}),/LIVE_FIXTURE_CONTEXT_FORBIDDEN/);
  await withLiveMode(async()=>{
   await assert.rejects(execute({client:c,context:context(),hostAdmission:{authenticated:true}}),/TRUSTED_UNUSED_OS_PROCESS_ADMISSION/);
   await assert.rejects(osAdmission({snapshot:{databaseSnapshotAuthenticated:true},context:context()}),/INDEPENDENT_SOURCE_SNAPSHOT/);
  });
  assert.equal(c.calls.length,0);
  delete process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED;
  process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED=OPTIN;
 });
 test('OS admission rejects copied snapshots, caller process hooks and changed context before spawning',async()=>{
  const f=await setup();try{
   for(const snapshot of [clone(f.snapshot),{...f.snapshot},Object.freeze({databaseSnapshotAuthenticated:true})])
    await assert.rejects(osAdmission({snapshot,context:context()}),/INDEPENDENT_SOURCE_SNAPSHOT/);
   for(const extra of [{runProcess:()=>{throw Error('CALLER_PROCESS_MUST_NOT_RUN')}},
    {osEvidence:{authenticated:true}},{proof:f.proof}])
    await assert.rejects(osAdmission({snapshot:f.snapshot,context:context(),...extra}),/EXACT_OPTIONS_REQUIRED/);
   for(const delta of [{expiresAt:stamp(NOW+118000)},{notBefore:stamp(NOW)},
    {credentialDeadline:stamp(NOW+700000)},{operationId:id(901)}])
    await assert.rejects(osAdmission({snapshot:f.snapshot,context:{...context(),...delta}}),/BOUND_OPERATION_CONTEXT_CHANGED/);
   const shortContext={...context(),expiresAt:stamp(NOW+50000)};
   const shortSnapshot=await preflight({client:fake(READER,f.state),context:shortContext});
   await assert.rejects(osAdmission({snapshot:shortSnapshot,context:shortContext}),/FULL_OS_PROOF_WINDOW_REQUIRED/);
   for(const hostAdmission of [{authenticated:true},Object.freeze({kind:'B00106_FIXED_DB_OS_ADMISSION_HANDLE'}),null]){
    const writer=fake(WRITER,f.state);
    await assert.rejects(execute({client:writer,snapshot:f.snapshot,context:context(),proof:f.proof,hostAdmission}),
     /TRUSTED_UNUSED_OS_PROCESS_ADMISSION/);
    assert.equal(writer.calls.length,0);
    await assert.rejects(discardAdmission({hostAdmission}),/UNUSED_OS_ADMISSION_REQUIRED/);
   }
  }finally{f.cleanup()}
 });
 test('fixture target, real TLS object, bounded context and exact finite credential deadline fail closed',async()=>{
  for(const patch of [{host:'db.xssrfshdrtdfupgqwfdw.supabase.co'},{database:'postgres'},{user:WRITER}]){
   const c=fake(READER,legacy());Object.assign(c.connectionParameters,patch);
   await assert.rejects(preflight({client:c,context:context()}),/TLS_CLIENT|DISPOSABLE_TARGET/);
   assert.equal(c.calls.length,0);
  }
  const c=fake(READER,legacy());c.connection.stream={encrypted:true,authorized:true};
  await assert.rejects(preflight({client:c,context:context()}),/REAL_VERIFIED_TLS_CLIENT_REQUIRED/);
  const bypass=fake(READER,legacy());bypass.connectionParameters.ssl.checkServerIdentity=()=>undefined;
  await assert.rejects(preflight({client:bypass,context:context()}),/REAL_VERIFIED_TLS_CLIENT_REQUIRED/);
  assert.equal(bypass.calls.length,0);
  for(const delta of [{credentialDeadline:'infinity'},{expiresAt:stamp(NOW+200000)},{notBefore:stamp(NOW+1)}])
   await assert.rejects(preflight({client:fake(READER,legacy()),context:{...context(),...delta}}),/CONTEXT|DEADLINE/);
  for(const identity of [{finite_credential_deadline:false},{credential_deadline_ms:String(NOW+700000)},
   {login:'postgres'},{rolinherit:true},{rolconnlimit:2},{has_membership:true}])
   await assert.rejects(preflight({client:fake(READER,legacy(),{identity}),context:context()}),/FINITE_CREDENTIAL|SCOPED_PRINCIPAL/);
 });
 test('preexisting transactions and reused clients are rejected without rollback of caller work',async()=>{
  for(const idle of ['T','E','?']){
   const c=fake(READER,legacy(),{idle});await assert.rejects(preflight({client:c,context:context()}),/FRESH_IDLE_CLIENT/);
   assert.deepEqual(c.calls.map(x=>x.sql),[IDLE_SQL]);
  }
  const c=fake(READER,legacy());await preflight({client:c,context:context()});
  const before=c.calls.length;await assert.rejects(preflight({client:c,context:context()}),/FRESH_UNSHARED_CLIENT/);
  assert.equal(c.calls.length,before);
 });
 test('extra SELECT policies, broadened scope, table grants and FORCE drift are rejected',async()=>{
  for(const catalog of [r=>r[0].policies.push({...r[0].policies[0]}),r=>r[0].policies[0].using='true',
   r=>r[0].policies[0].exact_role=false,r=>r[0].can_mutate=true,r=>r[3].force_rls=false,
   r=>r[4].force_rls=false,r=>r[0].owned_by_reader=true,r=>r.pop()]){
   const c=fake(READER,legacy(),{catalog});await assert.rejects(preflight({client:c,context:context()}),/READER_/);
   assert.equal(c.calls.at(-1).sql,'ROLLBACK');
  }
 });
 test('unconfirmed BEGIN has no fabricated rollback or automatic retry',async()=>{
  const c=fake(READER,legacy(),{failBegin:true});
  await assert.rejects(preflight({client:c,context:context()}),e=>{
   assert.equal(e.transactionOutcomeUnknown,true);assert.equal(e.connectionMustClose,true);
   assert.equal(e.retryAllowed,false);return /BEGIN_OUTCOME_UNKNOWN/.test(e.message);
  });
  assert.equal(c.calls.some(x=>x.sql==='ROLLBACK'||x.sql===NONCE_SQL||x.sql===EVENT_SQL),false);
 });
 test('only a real branded 12-event snapshot can feed the internal enrolled verifier',async()=>{
  const f=await setup();try{
   assert.equal(f.snapshot.previousEvents.length,12);assert.equal(f.snapshot.fixtureOnly,true);
   assert.equal(Object.isFrozen(f.snapshot.previousEvents[0].payload),true);
   const c=fake(WRITER,f.state);
   await assert.rejects(execute({client:c,snapshot:clone(f.snapshot),proof:f.proof,context:context()}),/INDEPENDENT_SOURCE_SNAPSHOT/);
   assert.equal(c.calls.length,0);
   const wrong={...f.proof,signature:'A'.repeat(86)};
   const writer=fake(WRITER,f.state);
   await assert.rejects(execute({client:writer,snapshot:f.snapshot,proof:wrong,context:context()}),/SIGNATURE/);
   assert.equal(writer.calls.some(x=>x.sql===NONCE_SQL||x.sql===EVENT_SQL),false);
  }finally{f.cleanup()}
 });
 test('the same operation ID cannot renew snapshot or readback time and credential bounds',async()=>{
  const f=await setup();try{
   const replacements=[{notBefore:stamp(NOW+109000),expiresAt:stamp(NOW+229000)},
    {notBefore:stamp(NOW-2000),expiresAt:stamp(NOW+118000)},
    {credentialDeadline:stamp(NOW+700000)},{operationId:id(901)}];
   for(const delta of replacements){
    const c=fake(WRITER,f.state);
    await assert.rejects(execute({client:c,snapshot:f.snapshot,proof:f.proof,context:{...context(),...delta}}),/BOUND_OPERATION_CONTEXT_CHANGED/);
    assert.equal(c.calls.length,0);
   }
   const out=await execute({client:fake(WRITER,f.state),snapshot:f.snapshot,proof:f.proof,context:context()});
   for(const delta of replacements){
    const c=fake(READER,f.state);
    await assert.rejects(readback({client:c,attempt:out.attempt,context:{...context(),...delta}}),/BOUND_OPERATION_CONTEXT_CHANGED/);
    assert.equal(c.calls.length,0);
   }
  }finally{f.cleanup()}
 });
 test('exact nonce-before-event transaction and separate readback retain all live no-authority flags',async()=>{
  const f=await setup();try{
   const writer=fake(WRITER,f.state),out=await execute({client:writer,snapshot:f.snapshot,proof:f.proof,context:context()});
   const inserts=writer.calls.filter(x=>x.sql===NONCE_SQL||x.sql===EVENT_SQL);
   assert.deepEqual(inserts.map(x=>x.sql),[NONCE_SQL,EVENT_SQL]);assert.equal(inserts[1].values.length,5);
   assert.equal(writer.calls.at(-1).sql,'COMMIT');assert.equal(f.state.events.length,13);
   for(const k of ['hostIdentityAuthenticated','privateKeyCustodyAuthenticated','liveEvent13Authorized','grantsClaim','grantsWorker','grantsAck'])assert.equal(out[k],false,k);
   const checked=await readback({client:fake(READER,f.state),attempt:out.attempt,context:context()});
   assert.equal(checked.rowContentsMatch,true);assert.equal(checked.freshAtReadback,true);assert.equal(checked.liveEvent13Authorized,false);
   await assert.rejects(readback({client:fake(READER,f.state),attempt:clone(out.attempt),context:context()}),/RECONCILIATION_HANDLE/);
  }finally{f.cleanup()}
 });
 test('duplicate nonce, event rejection and changed schema rollback without a partial pair',async()=>{
  for(const change of [{failNonce:true},{failEvent:true},{zeroEvent:true},{nonceCatalog:{policy_count:2}},
   {nonceCatalog:{insert_columns:[...COLUMNS,'consumed_at']}},{principal:{events_force_rls:false}}]){
   const f=await setup();try{
    const c=fake(WRITER,f.state,change);
    await assert.rejects(execute({client:c,snapshot:f.snapshot,proof:f.proof,context:context()}),/B00106_|23505/);
    assert.equal(c.calls.at(-1).sql,'ROLLBACK');assert.equal(f.state.events.length,12);assert.equal(f.state.nonce,undefined);
   }finally{f.cleanup()}
  }
 });
 test('expiry after INSERT and loss of rollback acknowledgment never authorize retry',async()=>{
  const f=await setup();try{
   const shortContext={...context(),expiresAt:stamp(NOW+50000)};
   const shortSnapshot=await preflight({client:fake(READER,f.state),context:shortContext});
   const short=fake(WRITER,f.state);
   await assert.rejects(execute({client:short,snapshot:shortSnapshot,proof:f.proof,
    context:shortContext}),/PROOF_EXCEEDS_OPERATION_DEADLINE/);
   assert.equal(short.calls.some(x=>x.sql===NONCE_SQL||x.sql===EVENT_SQL),false);
   const c=fake(WRITER,f.state,{lateClock:true,failRollback:true});
   await assert.rejects(execute({client:c,snapshot:f.snapshot,proof:f.proof,context:context()}),e=>{
    assert.match(e.message,/DEADLINE_EXPIRED/);assert.equal(e.rollbackOutcomeUnknown,true);assert.equal(e.retryAllowed,false);return true;
   });
   assert.equal(c.calls.some(x=>x.sql==='COMMIT'),false);
  }finally{f.cleanup()}
 });
 test('COMMIT acknowledgment loss preserves a private reconciliation handle without claiming rollback success',async()=>{
  const f=await setup();try{
   let uncertain;const c=fake(WRITER,f.state,{failCommit:true});
   await assert.rejects(execute({client:c,snapshot:f.snapshot,proof:f.proof,context:context()}),e=>{
    uncertain=e;assert.equal(e.commitOutcomeUnknown,true);assert.equal(e.retryAllowed,false);
    assert.equal(e.independentReconciliationRequired,true);return /COMMIT_OUTCOME_UNKNOWN/.test(e.message);
   });
   const checked=await readback({client:fake(READER,f.state),attempt:uncertain.reconciliation,context:context()});
   assert.equal(checked.rowContentsMatch,true);assert.equal(checked.retryAllowed,false);
  }finally{f.cleanup()}
 });
 test('mismatched proof/event rows and stale matching readback cannot become a fresh operational result',async()=>{
  const f=await setup();try{
   const out=await execute({client:fake(WRITER,f.state),snapshot:f.snapshot,proof:f.proof,context:context()});
   for(const change of [{nonceRow:{attestation_json:'{}'}},{eventRow:{payload:{forged:true}}}])
    await assert.rejects(readback({client:fake(READER,f.state,change),attempt:out.attempt,context:context()}),/ROW_BINDING_MISMATCH/);
   const expired=await readback({client:fake(READER,f.state,{now:NOW+80000}),attempt:out.attempt,context:context()});
   assert.equal(expired.rowContentsMatch,true);assert.equal(expired.freshAtReadback,false);
   assert.equal(expired.status,'EXPIRED_POSTCOMMIT_NO_GO');assert.equal(expired.liveEvent13Authorized,false);
   f.state.events[0].payload.changedAfterSnapshot=true;
   await assert.rejects(readback({client:fake(READER,f.state),attempt:out.attempt,context:context()}),/HISTORICAL_SNAPSHOT_CHANGED/);
  }finally{f.cleanup()}
 });
 test('no new connector, route, caller SQL, automatic retry, or weakened isolated executor is introduced',()=>{
  const source=readFileSync(new URL('./b00106-v2-linux-fixed-db-adapter.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(source,/from ['"]pg['"]|require\(['"]pg['"]\)|new (?:pg\.)?Client|\.connect\(/);
  assert.match(source,/TRUSTED_UNUSED_OS_PROCESS_ADMISSION_REQUIRED/);
  assert.match(source,/FROM pg_roles r WHERE r\.rolname=current_user/);
  assert.match(source,/isfinite\(r\.rolvaliduntil\)/);
 });

 // These tests mint through the real Linux process boundary. Their DB sessions
 // remain explicit protocol mocks; the actual PostgreSQL composition is below.
 async function discardUnused(hostAdmission){
  if(!hostAdmission)return;
  try{await discardAdmission({hostAdmission})}
  catch(error){if(!/UNUSED_OS_ADMISSION_REQUIRED/.test(error.message))throw error}
 }
 if(composed){
  async function osSetup(){
   const state=legacy(),ctx=context(Date.now());
   const snapshot=await preflight({client:fake(READER,state,{dynamicClock:true}),context:ctx});
   return {state,ctx,snapshot};
  }
  test('REAL LINUX OS + protocol mocks: admission copies, changed scope and fixture crossing fail before SQL',async()=>{
   const f=await osSetup();let token;
   try{
    token=await osAdmission({snapshot:f.snapshot,context:f.ctx});
    assert.equal(Object.isFrozen(token),true);assert.equal(token.osProcessBindingVerified,true);
    assert.equal(token.fixtureOnly,true);assert.equal(token.liveEvent13Authorized,false);
    for(const copied of [clone(token),{...token},Object.freeze({...token})]){
     const writer=fake(WRITER,f.state,{dynamicClock:true});
     await assert.rejects(execute({client:writer,snapshot:f.snapshot,context:f.ctx,hostAdmission:copied}),
      /TRUSTED_UNUSED_OS_PROCESS_ADMISSION/);assert.equal(writer.calls.length,0);
    }
    for(const delta of [{expiresAt:stamp(Date.parse(f.ctx.expiresAt)-1000)},
     {notBefore:stamp(Date.parse(f.ctx.notBefore)+1000)},
     {credentialDeadline:stamp(Date.parse(f.ctx.credentialDeadline)+1000)},{operationId:id(901)}]){
     const writer=fake(WRITER,f.state,{dynamicClock:true});
     await assert.rejects(execute({client:writer,snapshot:f.snapshot,context:{...f.ctx,...delta},hostAdmission:token}),
      /BOUND_OPERATION_CONTEXT_CHANGED/);assert.equal(writer.calls.length,0);
    }
    const other=await preflight({client:fake(READER,f.state,{dynamicClock:true}),context:f.ctx});
    const wrong=fake(WRITER,f.state,{dynamicClock:true});
    await assert.rejects(execute({client:wrong,snapshot:other,context:f.ctx,hostAdmission:token}),/OS_ADMISSION_SNAPSHOT_MISMATCH/);
    await assert.rejects(execute({client:wrong,snapshot:f.snapshot,context:f.ctx,hostAdmission:token,proof:{}}),
     /CALLER_PROOF_WITH_OS_ADMISSION_DENIED/);assert.equal(wrong.calls.length,0);
    await withLiveMode(async()=>{
     await assert.rejects(execute({client:wrong,snapshot:f.snapshot,context:f.ctx,hostAdmission:token}),
      /TRUSTED_UNUSED_OS_PROCESS_ADMISSION/);assert.equal(wrong.calls.length,0);
    });
    const discarded=await discardAdmission({hostAdmission:token});
    assert.equal(discarded.osFixtureCleanupComplete,true);assert.equal(discarded.writesPerformed,0);
    await assert.rejects(execute({client:wrong,snapshot:f.snapshot,context:f.ctx,hostAdmission:token}),
     /TRUSTED_UNUSED_OS_PROCESS_ADMISSION/);assert.equal(wrong.calls.length,0);
    await assert.rejects(osAdmission({snapshot:f.snapshot,context:f.ctx}),/SNAPSHOT_OS_REQUEST_ALREADY_STARTED/);
   }finally{await discardUnused(token)}
  });
  test('REAL LINUX OS + protocol mocks: concurrent issuance and consumption permit only one attempt',async()=>{
   const f=await osSetup();let token;
   try{
    const firstIssuance=osAdmission({snapshot:f.snapshot,context:f.ctx});
    await assert.rejects(osAdmission({snapshot:f.snapshot,context:f.ctx}),/SNAPSHOT_OS_REQUEST_ALREADY_STARTED/);
    token=await firstIssuance;
    const first=fake(WRITER,f.state,{dynamicClock:true}),second=fake(WRITER,f.state,{dynamicClock:true});
    const transaction=execute({client:first,snapshot:f.snapshot,context:f.ctx,hostAdmission:token});
    await assert.rejects(execute({client:second,snapshot:f.snapshot,context:f.ctx,hostAdmission:token}),
     /TRUSTED_UNUSED_OS_PROCESS_ADMISSION/);assert.equal(second.calls.length,0);
    const out=await transaction;assert.equal(out.osProcessBindingVerified,true);
    assert.equal(out.fixtureOnly,true);assert.equal(out.liveEvent13Authorized,false);
    assert.equal(out.hostIdentityAuthenticated,false);assert.equal(f.state.events.length,13);
    const checked=await readback({client:fake(READER,f.state,{dynamicClock:true}),attempt:out.attempt,context:f.ctx});
    assert.equal(checked.rowContentsMatch,true);assert.equal(checked.freshAtReadback,true);
    assert.equal(checked.osProcessBindingVerified,true);assert.equal(checked.liveEvent13Authorized,false);
    await assert.rejects(execute({client:second,snapshot:f.snapshot,context:f.ctx,hostAdmission:token}),
     /TRUSTED_UNUSED_OS_PROCESS_ADMISSION/);assert.equal(second.calls.length,0);
    await withLiveMode(async()=>{
     const live=fake(READER,f.state,{dynamicClock:true});
     await assert.rejects(readback({client:live,attempt:out.attempt,context:f.ctx}),/INDEPENDENT_RECONCILIATION_HANDLE/);
     assert.equal(live.calls.length,0);
    });
   }finally{await discardUnused(token)}
  });
  test('REAL LINUX OS + protocol mocks: errors burn admission and unknown COMMIT retains independent reconciliation',async()=>{
   for(const change of [{failBegin:true},{failEvent:true},{failCommit:true}]){
    const f=await osSetup();let token;
    try{
     token=await osAdmission({snapshot:f.snapshot,context:f.ctx});
     const writer=fake(WRITER,f.state,{dynamicClock:true,...change});let outcome;
     await assert.rejects(execute({client:writer,snapshot:f.snapshot,context:f.ctx,hostAdmission:token}),error=>{
      outcome=error;return /BEGIN_OUTCOME_UNKNOWN|DUPLICATE_EVENT|COMMIT_OUTCOME_UNKNOWN/.test(error.message);
     });
     const retry=fake(WRITER,f.state,{dynamicClock:true});
     await assert.rejects(execute({client:retry,snapshot:f.snapshot,context:f.ctx,hostAdmission:token}),
      /TRUSTED_UNUSED_OS_PROCESS_ADMISSION/);assert.equal(retry.calls.length,0);
     await assert.rejects(osAdmission({snapshot:f.snapshot,context:f.ctx}),/SNAPSHOT_OS_REQUEST_ALREADY_STARTED/);
     if(change.failCommit){
      assert.equal(outcome.commitOutcomeUnknown,true);assert.equal(outcome.retryAllowed,false);
      const checked=await readback({client:fake(READER,f.state,{dynamicClock:true}),
       attempt:outcome.reconciliation,context:f.ctx});
      assert.equal(checked.rowContentsMatch,true);assert.equal(checked.osProcessBindingVerified,true);
      assert.equal(checked.liveEvent13Authorized,false);assert.equal(checked.retryAllowed,false);
     }else{assert.equal(f.state.events.length,12);assert.equal(f.state.nonce,undefined)}
    }finally{await discardUnused(token)}
   }
  });
 }

 // Explicit local integration mode. No live host/URL is accepted, and neither
 // the admin password nor a privilege-impersonation path is passed to this test.
 if(process.env.B00106_FIXED_DB_INTEGRATION_JSON!==undefined){
  test(composed?'ACTUAL NODE PG17 + LINUX OS: bound admission, TLS/SCRAM transaction and independent readback':
   'ACTUAL NODE PG17: verified TLS/SCRAM, fixed transaction and independent dual-row readback',async()=>{
   const config=JSON.parse(process.env.B00106_FIXED_DB_INTEGRATION_JSON);
   delete process.env.B00106_FIXED_DB_INTEGRATION_JSON;
   assert.deepEqual(Object.keys(config).sort(),['caPem','credentialDeadline','port','readerPassword','writerPassword'].sort());
   assert.ok(Number.isInteger(config.port)&&config.port>1024&&config.port<=65535);
   assert.match(config.caPem,/^-----BEGIN CERTIFICATE-----/);
   assert.equal(new Date(config.credentialDeadline).toISOString(),config.credentialDeadline);
   for(const k of ['readerPassword','writerPassword'])assert.ok(typeof config[k]==='string'&&config[k].length>=24);
   const require=createRequire(new URL('../../package.json',import.meta.url));
   const {Client}=require('pg');
   const clients=[];
   async function connect(role,password){
    const c=new Client({host:'127.0.0.1',port:config.port,database:DB,user:role,password,
     ssl:{ca:config.caPem,rejectUnauthorized:true,servername:'localhost',minVersion:'TLSv1.2'},
     connectionTimeoutMillis:5000,query_timeout:6000});
    clients.push(c);await c.connect();assert.ok(c.connection.stream instanceof TLSSocket);
    assert.equal(c.connection.stream.authorized,true);return c;
   }
   let f,hostAdmission;
   try{
    const reader=await connect(READER,config.readerPassword),ctx=context(Date.now(),Date.parse(config.credentialDeadline));
    const snapshot=await preflight({client:reader,context:ctx});await reader.end();
    if(composed)hostAdmission=await osAdmission({snapshot,context:ctx});
    else f=fixtureProof(snapshot,Date.now());
    const writer=await connect(WRITER,config.writerPassword);
    const out=await execute({client:writer,snapshot,context:ctx,
     ...(composed?{hostAdmission}:{proof:f.proof})});await writer.end();
    const verifier=await connect(READER,config.readerPassword);
    const observed=await readback({client:verifier,attempt:out.attempt,context:ctx});
    assert.equal(observed.rowContentsMatch,true);assert.equal(observed.freshAtReadback,true);
    assert.equal(out.osProcessBindingVerified,composed);assert.equal(observed.osProcessBindingVerified,composed);
    assert.equal(observed.liveEvent13Authorized,false);await verifier.end();
   }finally{
    for(const c of clients)await c.end().catch(()=>{});f?.cleanup();
    if(composed)await discardUnused(hostAdmission);
   }
  });
 }
}
