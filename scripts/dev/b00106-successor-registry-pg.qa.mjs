// Real isolated PostgreSQL test of the actual registry transaction module.
// The caller creates a fresh loopback-only fixture database and destroys it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSuccessorLifecycleFixture,observeSuccessorResultFixture} from '../../artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs';
import {CONFIG,initialFixture,solverFixture,executionFixture,fixtureNative} from './b00106-evidence-fixture.mjs';
import {runB006Qa,stageB006Solution} from './b00106-qa-operation.mjs';
import {prepareSuccessorOtpRegistryFixture} from './b00106-successor-otp-pg.fixture.mjs';
import {B006_BATCH,B006_JOB,scopeFor,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT,B006_RECLAIM_CALLBACK} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {B00106_PREDECESSOR_BRIDGE as PREDECESSOR,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {predecessorFixture} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.fixture.mjs';
import {readSuccessorObserverPolicyFingerprint} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {SUCCESSOR_ACTION,SUCCESSOR_KEY,SUCCESSOR_EVENT_KIND,SUCCESSOR_PARENT_FACTS_SQL,
 inspectSuccessorReservationIntent,reserveSuccessorDisposableRegistry,readSuccessorReservation,
 readSuccessorReservationFromScopedObserver,readSuccessorObserverSnapshot,reserveSuccessorFromConfirmedConsentFixture}
 from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
const raw=process.env.B00106_SUCCESSOR_TEST_DSN;
if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||
 process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true'||!raw)throw Error('DISPOSABLE_REGISTRY_TEST_ONLY');
const u=new URL(raw);
if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='127.0.0.1'||!u.port||
 u.username!=='postgres'||u.password||u.search||u.hash||u.pathname!=='/b00106_successor_registry_qa')
 throw Error('EXACT_LOCAL_FIXTURE_DSN_REQUIRED');
const requireApi=createRequire(new URL('../../artifacts/api-server/package.json',import.meta.url));
const {Client}=requireApi('pg');
const fresh=async()=>{const c=new Client({connectionString:raw,connectionTimeoutMillis:5000,query_timeout:15000});await c.connect();return c};
const migration=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const oldLease=randomUUID(),b5Lease=randomUUID(),child=randomUUID(),h=x=>x.repeat(64);
const facts=async c=>(await c.query(SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,B006_JOB,PARENT])).rows[0].facts;
const one=async(c,sql,params=[])=>Object.values((await c.query(sql,params)).rows[0])[0];
async function seed(c){
 const admission=(await c.query("SELECT current_database() AS db,current_setting('cst.b00106_successor_fixture',true) AS fixture,(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS isolated_network,current_user='postgres' AND session_user='postgres' AS fixture_admin,to_regclass('ai_task_bridge.jobs') IS NULL AS empty")).rows[0];
 assert.deepEqual(admission,{db:'b00106_successor_registry_qa',fixture:'DISPOSABLE_REGISTRY_ONLY',isolated_network:true,fixture_admin:true,empty:true});
 await c.query("SET TIME ZONE 'UTC'");
 await c.query("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$");
 await c.query(migration('supabase/migrations/20261013154257_ai_task_unified_job_registry.sql'));
 await c.query('CREATE TABLE public.ai_tasks(id integer PRIMARY KEY)');
 for(const name of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_bridge_identity.sql','20261130_dev_batch_dispatch_outbox.sql'])
  await c.query(migration('artifacts/api-server/migrations/'+name));
 const s=predecessorFixture(),result=JSON.parse(s.resultSummary);
 await c.query("INSERT INTO public.autonomous_batches(id,company_id,label) VALUES($1,'default','disposable successor registry')",[B006_BATCH]);
 await c.query("INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status,owner,lease_token,lease_until,callback_id,result_summary,callback_received_at,result_verified_at) VALUES($1,'OPENCLAW',$2,$2,'fixture predecessor','COMPLETED',$3,$4,clock_timestamp()-interval '1 hour',$5,$6,$7,$8)",[PREDECESSOR,s.externalId,s.owner,b5Lease,s.callbackId,s.resultSummary,s.callbackReceivedAt,s.resultVerifiedAt]);
 await c.query("INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status,owner,lease_token,lease_until) VALUES($1,'OPENCLAW',$2,$2,'fixture historical parent','RUNNING','gpt02-dev',$3,clock_timestamp()-interval '1 hour')",[PARENT,'batch:'+B006_BATCH+':job:'+B006_JOB,oldLease]);
 await c.query("INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status) VALUES($1,'B001-04','fixture trigger','PENDING')",[B006_BATCH]);
 await c.query("INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status,checkpoint,evidence,bridge_job_id,bridge_callback_id) VALUES($1,'B001-05','fixture predecessor','PASS',$2,$3::jsonb,$4,$5)",[B006_BATCH,s.checkpoint,JSON.stringify(s.evidence),PREDECESSOR,s.callbackId]);
 await c.query("INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status,bridge_job_id,bridge_callback_id) VALUES($1,'B001-06','fixture parent','PENDING',$2,$3)",[B006_BATCH,PARENT,B006_RECLAIM_CALLBACK]);
 await c.query("INSERT INTO public.autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key,status) VALUES($1,'B001-05','B001-04','DELIVERED'),($1,'B001-06','B001-05','DELIVERED')",[B006_BATCH]);
 for(let n=0;n<s.events.length;n++){
  const e=s.events[n],eventId=e.kind==='JOB_CLAIMED'?(n===1?'claimed:'+randomUUID():'b00105-recovery-claimed:'+(n===4?b5Lease:randomUUID())):e.eventId;
  if(e.kind==='RESULT_RECORDED')e.payload.resultHash=createHash('sha256').update(JSON.stringify([B006_BATCH,'B001-05',s.owner,b5Lease,s.callbackId,s.resultSummary,e.payload.admissionId])).digest('hex');
  await c.query('INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)',[e.id,PREDECESSOR,eventId,e.kind,e.sender,JSON.stringify(e.payload),e.receivedAt]);
 }
 await c.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) SELECT $1,'historical-fixture-'||n,CASE WHEN n IN(2,5,8) THEN 'JOB_CLAIMED' ELSE 'ARCHIVED_FIXTURE' END,'fixture',jsonb_build_object('n',n) FROM generate_series(1,13) n",[PARENT]);
 const orig=(await c.query(B00106_PREDECESSOR_SQL,[B006_BATCH,'B001-05',PREDECESSOR])).rows[0].snapshot;
 return inspectB00106SuccessorPredecessor(orig);
}
test('actual registry schema: atomic reserve, exclusive identity, immutable parent and separate readback',async t=>{
 const admin=await fresh(),a=await fresh(),b=await fresh(),reader=await fresh();
 t.after(async()=>{await Promise.allSettled([admin,a,b,reader].map(c=>c.end()))});
 const predecessor=await seed(admin),before=await facts(admin);
 assert.equal(before.bridgeStatus,'RUNNING');
 const quarantine=migration('scripts/dev/b00106-parent-quarantine-review-candidate.sql');
 const oldShape=await one(admin,"SELECT to_jsonb(b)-'status'-'updated_at' FROM ai_task_bridge.jobs b WHERE id=$1",[PARENT]);
 const originalBatch=await one(admin,"SELECT to_jsonb(j) FROM public.autonomous_batch_jobs j WHERE batch_id=$1 AND job_key='B001-06'",[B006_BATCH]);
 await assert.rejects(admin.query(quarantine),/QUARANTINE_EXPLICIT_GATE_REQUIRED/);await admin.query('ROLLBACK');
 await admin.query("SET cst.b00106_parent_quarantine_fixture='DISPOSABLE_ONLY'");
 for(const [name,value] of [['parent',before.parentRowSha256],['history',before.historySha256],['fence',before.oldFenceSha256]])
  await admin.query('SELECT set_config($1,$2,false)',['cst.b00106_fixture_'+name+'_sha',value]);
 await admin.query("SET cst.b00106_fixture_history_sha='wrong'");
 await assert.rejects(admin.query(quarantine),/FIXTURE_DIGEST_MISMATCH/);await admin.query('ROLLBACK');
 assert.equal((await facts(admin)).bridgeStatus,'RUNNING');
 await admin.query("SELECT set_config('cst.b00106_fixture_history_sha',$1,false)",[before.historySha256]);
 await admin.query("INSERT INTO ai_task_bridge.sessions(source,session_id,state,job_id) VALUES('OPENCLAW','fixture-active','RUNNING',$1)",[PARENT]);
 await assert.rejects(admin.query(quarantine),/LINK_OR_SESSION_CHANGED/);await admin.query('ROLLBACK');
 await admin.query("UPDATE ai_task_bridge.sessions SET session_id='fixture-old-inactive',state='IDLE',last_seen_at=now()-interval '1 hour' WHERE session_id='fixture-active'");
 await admin.query(quarantine);
 const initial=await facts(admin);
 assert.equal(initial.bridgeStatus,'BLOCKED');
 assert.deepEqual(await one(admin,"SELECT to_jsonb(b)-'status'-'updated_at' FROM ai_task_bridge.jobs b WHERE id=$1",[PARENT]),oldShape);
 assert.deepEqual(await one(admin,"SELECT to_jsonb(j) FROM public.autonomous_batch_jobs j WHERE batch_id=$1 AND job_key='B001-06'",[B006_BATCH]),originalBatch);
 for(const key of ['historySha256','oldFenceSha256','eventCount','claimCount'])assert.equal(initial[key],before[key]);
 assert.equal(await one(admin,"SELECT count(*)::int FROM pg_trigger WHERE tgname LIKE 'b00106_frozen_parent_%' AND tgenabled='A'"),10);
 const denied=async(sql,params=[])=>assert.rejects(admin.query(sql,params),e=>e.code==='23514'&&/B00106_FROZEN_PARENT/.test(e.message));
 await denied("UPDATE ai_task_bridge.jobs SET status='RUNNING',lease_token=gen_random_uuid(),lease_until=now()+interval '15 minutes' WHERE id=$1",[PARENT]);
 await denied("UPDATE ai_task_bridge.jobs SET status='WAITING_FOR_ACK',callback_id='forged',result_summary='forged' WHERE id=$1",[PARENT]);
 await denied("UPDATE ai_task_bridge.jobs SET status='COMPLETED',result_verified_at=now() WHERE id=$1",[PARENT]);
 await denied("DELETE FROM ai_task_bridge.jobs WHERE id=$1",[PARENT]);
 await denied("INSERT INTO ai_task_bridge.jobs(source,external_id,idempotency_key,title) VALUES('OPENCLAW',$1,'alias-old-parent','duplicate')",['batch:'+B006_BATCH+':job:B001-06']);
 await denied("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) VALUES($1,'late-old-claim','JOB_CLAIMED','fixture')",[PARENT]);
 await denied("UPDATE ai_task_bridge.job_events SET payload='{}'::jsonb WHERE job_id=$1",[PARENT]);
 await denied("DELETE FROM ai_task_bridge.job_events WHERE job_id=$1",[PARENT]);
 await denied("INSERT INTO ai_task_bridge.sessions(source,session_id,state,job_id) VALUES('OPENCLAW','late-heartbeat','RUNNING',$1)",[PARENT]);
 await denied("UPDATE ai_task_bridge.sessions SET last_seen_at=now() WHERE job_id=$1",[PARENT]);
 await denied("UPDATE public.autonomous_batch_jobs SET bridge_job_id=$3 WHERE batch_id=$1 AND job_key=$2",[B006_BATCH,B006_JOB,randomUUID()]);
 await denied("DELETE FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key=$2",[B006_BATCH,B006_JOB]);
 await denied("UPDATE public.autonomous_batch_dispatch_outbox SET status='PENDING' WHERE batch_id=$1 AND job_key=$2",[B006_BATCH,B006_JOB]);
 await denied('TRUNCATE ai_task_bridge.job_events');
 await assert.rejects(admin.query(quarantine),/QUARANTINE_ALREADY_PRESENT/);await admin.query('ROLLBACK');
 const unchanged=await facts(admin);
 for(const key of ['parentRowSha256','historySha256','oldFenceSha256','eventCount','claimCount'])assert.equal(unchanged[key],initial[key]);
 console.log('PARENT_DATABASE_QUARANTINE=PASS; exact old state; ten ALWAYS triggers; no re-claim/result/ACK/event/heartbeat/re-link/redispatch; original evidence preserved');
 const consent=await prepareSuccessorOtpRegistryFixture({admin,Client,dsn:raw,successorId:child});
 const timestamp=Date.now(),stamp=d=>new Date(timestamp+d).toISOString();
 const intent=consent.intent;
 const call=(client,extra={})=>reserveSuccessorFromConfirmedConsentFixture({client,readback:{...consent,intent:{...intent,...extra}}});
 await assert.rejects(reserveSuccessorFromConfirmedConsentFixture({client:a,readback:{...consent,confirmationRecordSha256:h('8')}}),/LEDGER_CONFIRMATION_CHANGED/);
 await assert.rejects(call(a,{action:'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'}),/NEW_CONSENT/);
 await assert.rejects(call(a,{historySha256:h('e')}),/PARENT_NOT_EXCLUDED_OR_CHANGED/);
 await assert.rejects(call(a,{predecessorAcceptanceSha256:h('e')}),/PREDECESSOR_BINDING_CHANGED/);
 await assert.rejects(call(a,{issuedAt:stamp(-150000),confirmedAt:stamp(-130000),expiresAt:stamp(100000)}),/FRESH_CONSENT/);
 // The durable parent trigger now refuses heartbeat changes; active-session
 // rejection was exercised before installing the quarantine above.
 await admin.query("ALTER TABLE ai_task_bridge.job_events ADD CONSTRAINT fixture_fail_reservation CHECK(kind<>'B00106_SUCCESSOR_RESERVED')");
 await assert.rejects(call(a),e=>e.code==='23514');
 assert.equal(await one(admin,'SELECT count(*)::int FROM ai_task_bridge.jobs WHERE idempotency_key=$1',[SUCCESSOR_KEY]),0);
 await admin.query('ALTER TABLE ai_task_bridge.job_events DROP CONSTRAINT fixture_fail_reservation');
 const results=await Promise.allSettled([call(a),call(b)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 const receipt=results.find(x=>x.status==='fulfilled').value;
 assert.equal(receipt.fixtureOnly,true);assert.equal(receipt.grantsExecution,false);
 await assert.rejects(call(a),/EXACT_ROW_REQUIRED/);
 const after=await facts(admin);
 for(const key of ['parentRowSha256','historySha256','oldFenceSha256','eventCount','claimCount'])assert.equal(after[key],initial[key]);
 const plan=inspectSuccessorReservationIntent(intent,after.dbObservedAt);
 const readback=await readSuccessorReservation({client:reader,plan,receiptId:receipt.receiptId});
 assert.equal(readback.parentUnchanged,true);assert.equal(readback.independentDbAuthenticated,false);
 assert.equal(await one(admin,'SELECT count(*)::int FROM ai_task_bridge.jobs WHERE idempotency_key=$1 AND status=\'BLOCKED\' AND lease_token IS NULL AND callback_id IS NULL',[SUCCESSOR_KEY]),1);
 assert.equal(await one(admin,'SELECT count(*)::int FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind=$2',[child,SUCCESSOR_EVENT_KIND]),1);
 assert.equal(await one(admin,"SELECT count(*)::int FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind IN ('JOB_CLAIMED','RESULT_RECORDED','CALLBACK_ACK')",[child]),0);
 assert.equal(await one(admin,"SELECT count(*)::int FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-06' AND bridge_job_id=$2 AND status='PENDING'",[B006_BATCH,PARENT]),1);
 console.log('REAL_REGISTRY_RESERVATION=PASS; one concurrent winner; exact independent-client readback; original link and history preserved; no dispatch');
 // Establish the actual existing observer baseline in the same disposable
 // registry, including the other outbox users and denied foreign identities.
 await admin.query("CREATE ROLE aicore_dev_runtime NOLOGIN NOINHERIT NOBYPASSRLS; CREATE ROLE ai_task_hostinger LOGIN BYPASSRLS; CREATE ROLE fixture_unreviewed NOLOGIN; GRANT USAGE ON SCHEMA public,ai_task_bridge TO aicore_dev_runtime,ai_task_hostinger; GRANT SELECT,INSERT,UPDATE,DELETE ON public.autonomous_batches,public.autonomous_batch_jobs,public.autonomous_batch_dispatch_outbox TO aicore_dev_runtime,ai_task_hostinger");
 await admin.query("SET cst.b00106_synthetic_fixture='on'");
 await admin.query(migration('docs/ops/b00106/observer-rls-synthetic-only.sql'));
 await admin.query('ALTER ROLE ai_task_b00106_observer_dev LOGIN');
 const foreignBatch=randomUUID(),foreignBridge=randomUUID(),spoof=randomUUID();
 await admin.query("INSERT INTO public.autonomous_batches(id,company_id,label) VALUES($1,'foreign','foreign fixture')",[foreignBatch]);
 await admin.query("INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title) VALUES($1,'B001-05','foreign predecessor'),($1,'B001-06','foreign job'),($2,'B001-07','future job')",[foreignBatch,B006_BATCH]);
 await admin.query("INSERT INTO public.autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key,status) VALUES($1,'B001-06','B001-05','DELIVERED'),($2,'B001-07','B001-06','PENDING')",[foreignBatch,B006_BATCH]);
 await admin.query("INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title) VALUES($1,'OPENCLAW',$2,'foreign-key','foreign job'),($3,'OPENCLAW',$4,'spoof-key','spoof successor')",[foreignBridge,'batch:'+foreignBatch+':job:B001-06',spoof,SUCCESSOR_KEY+':'+spoof]);
 await admin.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) VALUES($1,'fixture-foreign-event','JOB_CREATED','fixture'),($2,'fixture-spoof-event','JOB_CREATED','fixture')",[foreignBridge,spoof]);
 await admin.query("INSERT INTO ai_task_bridge.sessions(source,session_id,state,job_id,last_seen_at) VALUES('OPENCLAW','fixture-foreign-session','RUNNING',$1,now())",[foreignBridge]);
 const sql=migration('scripts/dev/b00106-successor-observer-review-candidate.sql');
 await assert.rejects(admin.query(sql),/SUCCESSOR_OBSERVER_EXPLICIT_GATE_REQUIRED/);await admin.query('ROLLBACK');
 await admin.query("SET cst.b00106_successor_observer_fixture='DISPOSABLE_ONLY'");
 await admin.query('GRANT SELECT ON public.autonomous_batch_dispatch_outbox TO fixture_unreviewed');
 await assert.rejects(admin.query(sql),/SUCCESSOR_OUTBOX_UNREVIEWED_EXISTING_ROLE/);await admin.query('ROLLBACK');
 await admin.query('REVOKE SELECT ON public.autonomous_batch_dispatch_outbox FROM fixture_unreviewed');
 await admin.query(sql);
 const observerDsn=new URL(raw);observerDsn.username='ai_task_b00106_observer_dev';
 const observer=new Client({connectionString:observerDsn.href,connectionTimeoutMillis:5000,query_timeout:15000});
 await observer.connect();t.after(()=>observer.end());
 console.log('OBSERVER_POLICY_FINGERPRINT='+JSON.stringify(await readSuccessorObserverPolicyFingerprint(observer)));
 assert.equal(await one(observer,'SELECT count(*)::int FROM public.autonomous_batches'),1);
 assert.equal(await one(observer,'SELECT count(*)::int FROM public.autonomous_batch_jobs'),2);
 assert.equal(await one(observer,'SELECT count(*)::int FROM ai_task_bridge.jobs'),3);
 assert.equal(await one(observer,'SELECT count(*)::int FROM ai_task_bridge.job_events'),21);
 assert.equal(await one(observer,'SELECT count(job_id)::int FROM ai_task_bridge.sessions'),1);
 assert.equal(await one(observer,'SELECT count(job_key)::int FROM public.autonomous_batch_dispatch_outbox'),2);
 for(const q of ['SELECT session_id FROM ai_task_bridge.sessions','SELECT lease_token FROM public.autonomous_batch_dispatch_outbox',
  "UPDATE ai_task_bridge.jobs SET status='QUEUED'","DELETE FROM ai_task_bridge.job_events",
  "INSERT INTO ai_task_bridge.sessions(source,session_id,state) VALUES('OPENCLAW','denied','RUNNING')"])
  await assert.rejects(observer.query(q),e=>e.code==='42501'||e.code==='25006');
 // Read all the original proof and successor reservation using the separate
 // actual observer LOGIN, not a postgres readback masquerading as that role.
 const scoped=await readSuccessorReservationFromScopedObserver({client:observer,plan,receiptId:receipt.receiptId});
 assert.equal(scoped.parentUnchanged,true);assert.equal(scoped.independentDbAuthenticated,false);
 assert.equal(scoped.scopePolicyVerified,true);assert.equal(scoped.databaseFenceVerified,true);
 const observation=await readSuccessorObserverSnapshot({client:observer});
 assert.equal(observation.databaseFenceVerified,true);
 await admin.query('ALTER TABLE ai_task_bridge.jobs DISABLE TRIGGER b00106_frozen_parent_jobs_row');
 await assert.rejects(readSuccessorObserverSnapshot({client:observer}),/PARENT_DATABASE_FENCE_NOT_VERIFIED/);
 await admin.query('ALTER TABLE ai_task_bridge.jobs ENABLE ALWAYS TRIGGER b00106_frozen_parent_jobs_row');
 assert.equal(observation.parentFacts.id,PARENT);assert.equal(observation.predecessor.predecessorBridgeId,PREDECESSOR);
 assert.equal(observation.successor.id,child);assert.equal(observation.oldWorkerExclusionVerified,false);
 assert.equal(observation.grantsExecution,false);
 // A permissive policy alone cannot broaden the observer's restrictive guard.
 await admin.query('CREATE POLICY fixture_broad_probe ON ai_task_bridge.jobs FOR SELECT TO ai_task_b00106_observer_dev USING(true)');
 assert.equal(await one(observer,'SELECT count(*)::int FROM ai_task_bridge.jobs'),3);
 await assert.rejects(readSuccessorObserverSnapshot({client:observer}),/EXACT_POLICY_FINGERPRINT_REQUIRED/);
 await admin.query('DROP POLICY fixture_broad_probe ON ai_task_bridge.jobs');
 assert.equal((await readSuccessorObserverSnapshot({client:observer})).scopePolicyVerified,true);
 await admin.query('SET ROLE aicore_dev_runtime');
 assert.equal(await one(admin,'SELECT count(*)::int FROM public.autonomous_batch_dispatch_outbox'),4);
 await admin.query("UPDATE public.autonomous_batch_dispatch_outbox SET status='PENDING' WHERE batch_id=$1 AND job_key='B001-06'",[foreignBatch]);
 assert.equal(await one(admin,"SELECT status FROM public.autonomous_batch_dispatch_outbox WHERE batch_id=$1 AND job_key='B001-06'",[foreignBatch]),'PENDING');
 await admin.query('RESET ROLE; SET ROLE pg_read_all_data');
 assert.equal(await one(admin,'SELECT count(*)::int FROM public.autonomous_batch_dispatch_outbox'),4);
 await admin.query('RESET ROLE; SET ROLE ai_task_hostinger');
 assert.equal(await one(admin,'SELECT count(*)::int FROM public.autonomous_batch_dispatch_outbox'),4);
 await admin.query('RESET ROLE');
 console.log('SUCCESSOR_OBSERVER_SCOPE=PASS; exact separate login and readback; foreign rows and secret columns denied; existing outbox readers and writers preserved');
 // Execute the complete successor state machine on this same isolated
 // database. Use real QA file effects and the real parser/receipt validators.
 // Native OpenClaw envelopes, Owner identity and mail are explicit fixtures;
 // the actual HMAC OTP and committed role-separated ledger are real.
 const config={...CONFIG,sourceCommit:intent.candidateSha};
 const life=createSuccessorLifecycleFixture({client:a,config,consentReadback:consent});
 const concurrentLife=createSuccessorLifecycleFixture({client:b,config,consentReadback:consent});
 const invalidLife=createSuccessorLifecycleFixture({client:a,config,consentReadback:{...consent,confirmationRecordSha256:h('9')}});
 const candidateRoot=await mkdtemp(join(tmpdir(),'b00106-full-local-'));
 t.after(()=>rm(candidateRoot,{recursive:true,force:true}));
 const localScope=scopeFor(child);
 const dbNow=async()=>new Date(await one(admin,'SELECT clock_timestamp()')).toISOString();
 const runQaChild=(phase,at,expected)=>{
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('./b00106-successor-qa-child.fixture.mjs',import.meta.url)),candidateRoot,child,config.sourceCommit,phase,at],{
   env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,USERPROFILE:process.env.USERPROFILE,TEMP:process.env.TEMP,TMP:process.env.TMP,NODE_ENV:'test',B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true',B00106_QA_CHILD_FIXTURE:'true'},encoding:'utf8',timeout:15000,windowsHide:true});
  assert.equal(result.error,undefined);assert.equal(result.signal,null);assert.equal(result.status,expected,result.stderr);
  const report=JSON.parse(result.stdout.trim());assert.equal(report.exitCode,expected);return report;
 };
 await assert.rejects(life.accept(),/PHASE_ORDER/);
 await assert.rejects(invalidLife.claimInitial(),/LEDGER_CONFIRMATION_CHANGED/);
 const claims=await Promise.allSettled([life.claimInitial(),concurrentLife.claimInitial()]);
 assert.equal(claims.filter(x=>x.status==='fulfilled').length,1);
 const normal=claims.find(x=>x.status==='fulfilled').value.task;
 const first=initialFixture({scope:localScope,config,task:normal,issuedAt:await dbNow()});
 const actualFirst=runQaChild('initial',first.report.release.issuedAt,65);
 assert.equal(actualFirst.exitCode,65);assert.equal(actualFirst.cached,false);
 first.observation={exitCode:actualFirst.exitCode,artifactBytes:await readFile(join(candidateRoot,'attempt1.json'),'utf8'),originalSha256:actualFirst.originalSha256,outputAbsent:actualFirst.outputAbsent};
 first.report.artifact.sha256=evidenceHash(first.observation.artifactBytes);
 first.workerRun=fixtureNative(first.report,'initial',{config});
 await assert.rejects(life.recordFailure({...first,leaseToken:randomUUID()}),/ACTIVE_EXACT_LEASE_REQUIRED/);
 const fail=await life.recordFailure({...first,leaseToken:normal.lease_token});
 assert.equal(fail.status,'FAILED');
 await assert.rejects(life.recordFailure({...first,leaseToken:normal.lease_token}),/PHASE_ORDER/);
 await assert.rejects(life.claimRemedial(),/WAIT_FOR_ORIGINAL_LEASE_EXPIRY/);
 // Advance only the isolated fixture lease, not a real production clock.
 await admin.query("UPDATE ai_task_bridge.jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[child]);
 const remedy=await life.claimRemedial();
 assert.notEqual(remedy.task.lease_token,normal.lease_token);
 const solver=solverFixture(fail.proof,{config,task:remedy.task,issuedAt:await dbNow()});
 await assert.rejects(life.recordSolution({...solver,leaseToken:normal.lease_token}),/ACTIVE_EXACT_LEASE_REQUIRED/);
 const solved=await life.recordSolution({...solver,leaseToken:remedy.task.lease_token});
 await stageB006Solution({root:candidateRoot,operationId:child,sourceCommit:config.sourceCommit,solutionBytes:solved.proof.solutionBytes});
 const run=executionFixture(fail.proof,solved.proof,{config,task:remedy.task,issuedAt:await dbNow()});
 const actual=runQaChild('execute',run.report.release.issuedAt,0);
 assert.equal(actual.exitCode,0);assert.equal(actual.effectPerformed,true);
 run.observation={exitCode:actual.exitCode,artifactBytes:await readFile(join(candidateRoot,'attempt2.json'),'utf8'),originalSha256:actual.originalSha256,outputSha256:actual.outputSha256,solutionBytes:await readFile(join(candidateRoot,'solution.json'),'utf8')};
 run.report.artifact.sha256=evidenceHash(run.observation.artifactBytes);
 run.workerRun=fixtureNative(run.report,'execute',{config});
 const result=await life.recordResult({...run,leaseToken:remedy.task.lease_token});
 assert.equal(result.status,'WAITING_FOR_ACK');
 await assert.rejects(life.accept(),/PHASE_ORDER/);
 await assert.rejects(life.ack({resultReceiptId:result.receiptId}),/INDEPENDENT_CURRENT_RECEIVER_REQUIRED/);
 // Independent receiver reads filesystem bytes AGAIN, not worker-provided
 // observation hashes, and reads registry via the separate observer login.
 const observed={
  initial:{workerRun:structuredClone(first.workerRun),observation:{...first.observation,artifactBytes:await readFile(join(candidateRoot,'attempt1.json'),'utf8'),originalSha256:evidenceHash(await readFile(join(candidateRoot,'original.json')))}},
  solve:{workerRun:structuredClone(solver.workerRun),observation:{solutionBytes:await readFile(join(candidateRoot,'solution.json'),'utf8')}},
  execute:{workerRun:structuredClone(run.workerRun),observation:{...run.observation,artifactBytes:await readFile(join(candidateRoot,'attempt2.json'),'utf8'),originalSha256:evidenceHash(await readFile(join(candidateRoot,'original.json'))),outputSha256:evidenceHash(await readFile(join(candidateRoot,'repaired.json'))),solutionBytes:await readFile(join(candidateRoot,'solution.json'),'utf8')}}
 };
 await assert.rejects(observeSuccessorResultFixture({client:admin,config,observed}),/EXACT_FIXTURE_CLIENT_REQUIRED/);
 const wrong=structuredClone(observed);wrong.execute.observation.outputSha256=h('a');
 await assert.rejects(observeSuccessorResultFixture({client:observer,config,observed:wrong}));
 const receiptProof=await observeSuccessorResultFixture({client:observer,config,observed});
 await assert.rejects(life.ack({...receiptProof}),/INDEPENDENT_CURRENT_RECEIVER_REQUIRED/);
 const ack=await life.ack(receiptProof);assert.equal(ack.status,'COMPLETED');
 await assert.rejects(life.ack(receiptProof),/PHASE_ORDER/);
 const accepted=await life.accept();assert.equal(accepted.status,'PASS');assert.equal(accepted.nextJobIntentQueued,false);
 const finalParent=await facts(admin);
 assert.equal(finalParent.batchStatus,'PASS');assert.equal(finalParent.bridgeStatus,'BLOCKED');
 for(const key of ['parentRowSha256','historySha256','oldFenceSha256','eventCount','claimCount'])assert.equal(finalParent[key],initial[key]);
 assert.equal(await one(admin,"SELECT count(*)::int FROM ai_task_bridge.job_events WHERE job_id=$1",[child]),8);
 assert.equal(await one(admin,"SELECT count(*)::int FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind='CALLBACK_ACK'",[child]),1);
 assert.equal(await one(admin,"SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-07'",[B006_BATCH]),'PENDING');
 // The B001-07 row/outbox in this fixture was seeded earlier as a foreign
 // access probe. Its original status has not been modified or dispatched.
 assert.equal(await one(admin,"SELECT status FROM public.autonomous_batch_dispatch_outbox WHERE batch_id=$1 AND job_key='B001-07'",[B006_BATCH]),'PENDING');
 const replay=await runB006Qa({root:candidateRoot,operationId:child,sourceCommit:config.sourceCommit,phase:'execute'});
 assert.equal(replay.cached,true);assert.equal(replay.effectPerformed,false);
 console.log('SUCCESSOR_FULL_LOCAL_LIFECYCLE=PASS; real QA exit65->exit0, one repair, atomic claims and separate receiver/ACK, parent preserved; SYNTHETIC_NATIVE_AND_CONSENT_ONLY');
});
