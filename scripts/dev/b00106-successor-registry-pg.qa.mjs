// Real isolated PostgreSQL test of the actual registry transaction module.
// The caller creates a fresh loopback-only fixture database and destroys it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm,readFile,mkdir,writeFile,copyFile,rename,open,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {observeExpiredInitialFixture,reconcileExpiredInitialFixture,RECONCILED_EVENT} from './b00106-expired-initial-reconcile.fixture.mjs';
import {ARCHIVED_JOB_SQL,ARCHIVED_EVENTS_SQL,projectReplacementArchive,readReplacementVisibility} from './b00106-replacement-archive-reader.mjs';
import {requireBoundedObserverRole} from './b00106-replacement-observer-window.mjs';
import {reconcileArchivedInitialDispositionFixture,readArchivedInitialDispositionFixture,ARCHIVAL_DISPOSITION_KIND} from './b00106-expired-initial-reconcile.mjs';
import {createSuccessorLifecycleFixture,observeSuccessorResultFixture,readSuccessorResultRegistry} from '../../artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs';
import {CONFIG,initialFixture,solverFixture,executionFixture,fixtureNative} from './b00106-evidence-fixture.mjs';
import {B006_SOURCE_FILES,sourceManifest} from './b00106-openai-solution-orchestration.mjs';
import {readSuccessorDellPhase,inspectSuccessorNativePhase} from './b00106-successor-native-readback.mjs';
import {inspectSuccessorReceiverArchive} from './b00106-successor-root-receiver.mjs';
import {createSuccessorCoordinator} from './b00106-successor-coordinator.mjs';
import {runB006Qa,stageB006Solution} from './b00106-qa-operation.mjs';
import {runReplacementEndToEndFixture} from './b00106-replacement-e2e.fixture.mjs';
import {prepareSuccessorOtpRegistryFixture} from './b00106-successor-otp-pg.fixture.mjs';
import {B006_BATCH,B006_JOB,scopeFor,evidenceHash,canonicalJson,projectB006Native} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT,B006_RECLAIM_CALLBACK} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {B00106_PREDECESSOR_BRIDGE as PREDECESSOR,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {predecessorFixture} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.fixture.mjs';
import {readSuccessorObserverPolicyFingerprint,requireSuccessorObserverScope,requireReplacementObserverScope,
 REPLACEMENT_OBSERVER_POLICY_SHA} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {REPLACEMENT_ID,REPLACEMENT_ARCHIVED_ID,REPLACEMENT_KEY,REPLACEMENT_EVENT_ID}
 from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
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
const oldLease=randomUUID(),b5Lease=randomUUID(),child=process.env.B00106_REPLACEMENT_E2E_FIXTURE==='true'?REPLACEMENT_ARCHIVED_ID:randomUUID(),h=x=>x.repeat(64);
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
 let receipt;
 const consent=await prepareSuccessorOtpRegistryFixture({admin,Client,dsn:raw,successorId:child,reserveAfterConfirm:async consent=>{
 const timestamp=Date.now(),stamp=d=>new Date(timestamp+d).toISOString();
 const intent=consent.intent;
 const call=(client,extra={})=>reserveSuccessorFromConfirmedConsentFixture({client,readback:{...consent,intent:{...intent,...extra}}});
 await assert.rejects(reserveSuccessorFromConfirmedConsentFixture({client:a,readback:{...consent,confirmationRecordSha256:h('8')}}),/LEDGER_CONFIRMATION_CHANGED/);
 await assert.rejects(call(a,{action:'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'}),/NEW_CONSENT/);
 await assert.rejects(call(a,{historySha256:h('e')}),/PARENT_NOT_EXCLUDED_OR_CHANGED/);
 await assert.rejects(call(a,{predecessorAcceptanceSha256:h('e')}),/PREDECESSOR_BINDING_CHANGED/);
 await assert.rejects(call(a,{issuedAt:stamp(-150000),confirmedAt:stamp(-130000),expiresAt:stamp(-140000)}),/FRESH_CONSENT/);
 // The durable parent trigger now refuses heartbeat changes; active-session
 // rejection was exercised before installing the quarantine above.
 await admin.query("ALTER TABLE ai_task_bridge.job_events ADD CONSTRAINT fixture_fail_reservation CHECK(kind<>'B00106_SUCCESSOR_RESERVED')");
 await assert.rejects(call(a),e=>e.code==='23514');
 assert.equal(await one(admin,'SELECT count(*)::int FROM ai_task_bridge.jobs WHERE idempotency_key=$1',[SUCCESSOR_KEY]),0);
 await admin.query('ALTER TABLE ai_task_bridge.job_events DROP CONSTRAINT fixture_fail_reservation');
 const results=await Promise.allSettled([call(a),call(b)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 receipt=results.find(x=>x.status==='fulfilled').value;
 assert.equal(receipt.fixtureOnly,true);assert.equal(receipt.grantsExecution,false);
 await assert.rejects(call(a),/EXACT_ROW_REQUIRED/);
 const committed=await readSuccessorReservation({client:reader,plan:inspectSuccessorReservationIntent(intent,(await facts(admin)).dbObservedAt),receiptId:receipt.receiptId});
 assert.equal(committed.grantsClaim,false);assert.equal(committed.grantsExecution,false);
 return {...receipt,independentReservationVerified:true};
 }});
 assert.ok(receipt,'HTTP confirmation must automatically reserve');
 const intent=consent.intent;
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
 // Model the measured VPS round-trip delay on the real independent
 // disposable observer. Historical receipt cryptography is synthetic in
 // this fixture; production historicalProof remains the fixed verifier.
 const {collectFreshObserverFactsFixture}=await import('./b00106-successor-host-checkpoint.mjs');
 const observerQueries=[];
 const slowObserver={query:async(...args)=>{observerQueries.push(args[0]);await new Promise(r=>setTimeout(r,225));return observer.query(...args)}};
 const ordered=await collectFreshObserverFactsFixture({
  readHistorical:async()=>{await new Promise(r=>setTimeout(r,5100));return {parentFacts:observation.parentFacts,historicalReceiptSha256:h('d')}},
  readSnapshot:()=>readSuccessorObserverSnapshot({client:slowObserver})
 });
 const oldAge=Date.now()-Date.parse(observation.parentFacts.dbObservedAt);
 const freshAge=Date.now()-Date.parse(ordered.snapshot.parentFacts.dbObservedAt);
 assert.ok(oldAge>5000,'old observation must expire in the delayed fixture');
 assert.ok(freshAge>=0&&freshAge<5000,'fresh actual DB observation must remain within unchanged gate');
 assert.ok(freshAge<1000,'compact snapshot must leave practical network headroom');
 const compact=observerQueries.filter(sql=>typeof sql==='string'&&sql.includes('WITH parent_read AS MATERIALIZED'));
 assert.equal(compact.length,1);
 assert.ok(compact[0].includes('predecessor_read AS MATERIALIZED')&&compact[0].includes('child_read AS MATERIALIZED'));
 assert.equal(observerQueries.filter(sql=>sql===SUCCESSOR_PARENT_FACTS_SQL||sql===B00106_PREDECESSOR_SQL).length,0);
 assert.equal(observerQueries.at(-1),'ROLLBACK');
 console.log('SINGLE_STATEMENT_OBSERVER=PASS; actual same-role parent/predecessor/child; no timestamp change; observer round trips='+observerQueries.length);
 assert.equal(ordered.snapshot.parentFacts.parentRowSha256,observation.parentFacts.parentRowSha256);
 assert.equal(ordered.snapshot.parentFacts.historySha256,observation.parentFacts.historySha256);
 assert.equal(ordered.snapshot.parentFacts.oldFenceSha256,observation.parentFacts.oldFenceSha256);
 assert.equal(ordered.snapshot.reservation.receiptId,receipt.receiptId);
 assert.equal(ordered.snapshot.grantsExecution,false);
 console.log('ORDERED_CHECKPOINT_LATENCY_FIXTURE=PASS '+JSON.stringify({oldAgeMs:oldAge,freshAgeMs:freshAge,simulatedRoundTripMs:225,syntheticHistoricalDelayMs:5100,unchangedFreshnessMs:5000}));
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
 let life=createSuccessorLifecycleFixture({client:a,config,consentReadback:consent});
 const concurrentLife=createSuccessorLifecycleFixture({client:b,config,consentReadback:consent});
 const invalidLife=createSuccessorLifecycleFixture({client:a,config,consentReadback:{...consent,confirmationRecordSha256:h('9')}});
 const candidateRoot=await mkdtemp(join(tmpdir(),'b00106-full-local-'));
 t.after(()=>rm(candidateRoot,{recursive:true,force:true}));
 const localScope=scopeFor(child);
 const captureRoot=await mkdtemp(join(tmpdir(),'b00106-receiver-bytes-'));
 t.after(()=>rm(captureRoot,{recursive:true,force:true}));
 const captureDir=join(captureRoot,child);await mkdir(captureDir);
 const manifest=sourceManifest(config.sourceCommit,Object.fromEntries(B006_SOURCE_FILES.map(p=>[p,'synthetic source '+p])));
 const reservation={parentBridgeId:PARENT,successorId:child,reservationSha256:(await life.preflight()).reservationSha256};
 const bundles={};
 const journalRoot=await mkdtemp(join(tmpdir(),'b00106-successor-journal-'));
 t.after(()=>rm(journalRoot,{recursive:true,force:true}));
 const readEntry=async name=>{
  try{return {found:true,value:JSON.parse(await readFile(join(journalRoot,name),'utf8'))}}catch(e){if(e.code==='ENOENT')return {found:false};throw e}
 };
 const store={readEntry,async writeState(state){
   const tmp=join(journalRoot,'state-'+randomUUID()+'.tmp'),f=await open(tmp,'wx',0o600);
   try{await f.writeFile(canonicalJson(state)+'\n');await f.sync()}finally{await f.close()}
   await rename(tmp,join(journalRoot,'state.json'));
  },async withLock(work){
   const name=join(journalRoot,'lock'),f=await open(name,'wx',0o600);
   try{return await work()}finally{await f.close();await unlink(name)}
  }};
 const calls=[],handoffs={};let failureDeliveryUncertain=true,remedialDeliveryCount=0;
 const options={config,manifest,successorId:child,store,
  async request(action,body){
   calls.push(action);
   if(action==='reserve'){
    assert.equal((await readSuccessorReservationFromScopedObserver({client:observer,plan,receiptId:receipt.receiptId})).reservationSha256,receipt.reservationSha256);
    return receipt; // The actual one-winner reservation has already been committed and read back above.
   }
   if(action==='claim-initial'){
    const claims=await Promise.allSettled([life.claimInitial(),concurrentLife.claimInitial()]);
    assert.equal(claims.filter(x=>x.status==='fulfilled').length,1);return claims.find(x=>x.status==='fulfilled').value;
   }
   if(action==='failure'){
    const r=await life.recordFailure(body);if(failureDeliveryUncertain){failureDeliveryUncertain=false;throw Error('B00106_TEST_TRANSPORT_UNCERTAIN')}return r;
   }
   if(action==='claim-remedial'){remedialDeliveryCount++;return life.claimRemedial()}
   if(action==='plan')return life.recordSolution(body);
   if(action==='result')return life.recordResult(body);
   if(action==='preflight')return life.preflight();
   throw Error('producer must not call receiver or generic path');
  },async readBundle(phase){return structuredClone(bundles[phase])},
  async writeHandoff(phase,ins){
   handoffs[phase]=structuredClone(ins);const file=join(captureDir,phase+'-instruction.json'),bytes=canonicalJson(ins)+'\n';
   try{await writeFile(file,bytes,{flag:'wx'})}catch(e){if(e.code!=='EEXIST'||await readFile(file,'utf8')!==bytes)throw e}
   return {instructionSha256:evidenceHash(bytes)};
  },async stageSolution(value){
   const r=await stageB006Solution({root:candidateRoot,operationId:child,sourceCommit:config.sourceCommit,solutionBytes:value.bytes});
   return {path:value.path,sha256:r.solutionHash};
  }
 };
 let coordinator=createSuccessorCoordinator(options);
 const journal=async()=> (await readEntry('state.json')).value;
 async function capturePhase(phase,fixture,failure,solution){
  const ins=handoffs[phase];assert.ok(ins);
  assert.equal(ins.release.releaseHash,fixture.report.release.releaseHash);
  const json=value=>canonicalJson(value)+'\n',instruction=json(ins),raw=json(fixture.workerRun);
  const nativeIntent={kind:'B00106_NATIVE_ONCE_INTENT',phase,operationId:child,sourceCommit:config.sourceCommit,instructionHash:evidenceHash(instruction),releaseHash:ins.release.releaseHash};
  for(const [name,value] of Object.entries({'native-intent.json':json(nativeIntent),'native.stdout.json':raw,'native.capture.json':json({...nativeIntent,kind:'B00106_NATIVE_CAPTURE',exitCode:0,uncertain:false,stdoutSha256:evidenceHash(raw)}),'native.receipt.json':json(projectB006Native(fixture.workerRun,phase,config))}))await writeFile(join(captureDir,phase+'-'+name),value,{flag:'wx'});
  for(const n of phase==='initial'?['original.json','attempt1.json','initial-intent.json']:phase==='execute'?['attempt2.json','solution.json','repaired.json','repair-intent.json']:[])await copyFile(join(candidateRoot,n),join(captureDir,n));
  const bundle=await readSuccessorDellPhase({phase,successorId:child,root:captureRoot});
  bundles[phase]=bundle;return inspectSuccessorNativePhase({bundle,phase,config,reservation,failure,solution}).observed;
 }
 const runQaChild=(phase,at,expected)=>{
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('./b00106-successor-qa-child.fixture.mjs',import.meta.url)),candidateRoot,child,config.sourceCommit,phase,at],{
   env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,USERPROFILE:process.env.USERPROFILE,TEMP:process.env.TEMP,TMP:process.env.TMP,NODE_ENV:'test',B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true',B00106_QA_CHILD_FIXTURE:'true'},encoding:'utf8',timeout:15000,windowsHide:true});
  assert.equal(result.error,undefined);assert.equal(result.signal,null);assert.equal(result.status,expected,result.stderr);
  const report=JSON.parse(result.stdout.trim());assert.equal(report.exitCode,expected);return report;
 };
 await assert.rejects(life.accept(),/PHASE_ORDER/);
 await assert.rejects(invalidLife.claimInitial(),/LEDGER_CONFIRMATION_CHANGED/);
 // Change only the scratch role in the admitted loopback registry.
 const windowMinutes=async minutes=>{
  assert.ok([4,12,30].includes(minutes));
  const deadline=await one(admin,"SELECT clock_timestamp()+make_interval(mins => $1::int)",[minutes]);
  await admin.query("ALTER ROLE ai_task_b00106_observer_dev LOGIN VALID UNTIL '"+deadline.toISOString()+"'");
 };
 const rejectShortWindow=async (claim,expected)=>{
  const snapshot=()=>admin.query('SELECT status,lease_until,lease_token,(SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=$1) events FROM ai_task_bridge.jobs WHERE id=$1',[child]).then(r=>r.rows[0]);
  const before=await snapshot();
  assert.equal(before.status,expected);
  await assert.rejects(claim(),/OBSERVER_WINDOW_INSUFFICIENT/);
  assert.deepEqual(await snapshot(),before);
 };
 await windowMinutes(4);
 await rejectShortWindow(life.claimInitial,'BLOCKED');
 // Reservation already exists; a known short role must not spend initial claim.
 assert.deepEqual(await coordinator.initial(),{waiting:true,reason:'B00106_WAIT_FOR_OBSERVER_WINDOW'});
 const reservedJournal=await journal();
 assert.ok(reservedJournal.steps.reserve.result);
 assert.equal(reservedJournal.steps['claim-initial'],undefined);
 assert.equal(calls.filter(x=>x==='claim-initial').length,0);
 await windowMinutes(12);
 await admin.query('ALTER ROLE ai_task_b00106_observer_dev NOLOGIN');
 await rejectShortWindow(life.claimInitial,'BLOCKED');
 await windowMinutes(12);
 const initialHandoff=await coordinator.initial();
 assert.equal(initialHandoff.pending,true);
 let normal=(await journal()).steps['claim-initial'].result.task;
 const expiredFixture=process.env.B00106_INITIAL_RECONCILE_FIXTURE==='true';
 if(expiredFixture){
  // Scratch registry only: model an original short historical lease instead
  // of waiting ten minutes. Never change a live lease or inject a live clock.
  const deadline=await one(admin,"SELECT clock_timestamp()+interval '8 seconds'");
  await admin.query('UPDATE ai_task_bridge.jobs SET lease_until=$2 WHERE id=$1',[child,deadline]);
  normal={...normal,lease_until:deadline.toISOString()};
  const short=initialFixture({scope:localScope,config,task:normal,issuedAt:new Date().toISOString()});
  const h=handoffs.initial;
  h.release=short.report.release;h.resultContract.release=short.report.release;
  const raw=canonicalJson(h)+'\n',hash=evidenceHash(raw);
  await writeFile(join(captureDir,'initial-instruction.json'),raw);
  const j=await journal();
  j.steps['claim-initial'].result.task=normal;
  j.steps['handoff-initial'].instruction=h;
  j.steps['handoff-initial'].inputHash=evidenceHash(h);
  j.steps['handoff-initial'].result.instructionSha256=hash;
  await store.writeState(j);
 }
 const first=initialFixture({scope:localScope,config,task:normal,issuedAt:handoffs.initial.release.issuedAt});
 const actualFirst=runQaChild('initial',first.report.release.issuedAt,65);
 assert.equal(actualFirst.exitCode,65);assert.equal(actualFirst.cached,false);
 first.observation={exitCode:actualFirst.exitCode,artifactBytes:await readFile(join(candidateRoot,'attempt1.json'),'utf8'),originalSha256:actualFirst.originalSha256,outputAbsent:actualFirst.outputAbsent};
 first.report.artifact.sha256=evidenceHash(first.observation.artifactBytes);
 first.workerRun=fixtureNative(first.report,'initial',{config});
 await assert.rejects(life.recordFailure({...first,leaseToken:randomUUID()}),/ACTIVE_EXACT_LEASE_REQUIRED/);
 const initialObserved=await capturePhase('initial',first);
 let fail,priorReconciledEvents,priorReconciledLedger;
 if(expiredFixture){
  const state=await journal(),bundle=bundles.initial,leaseFenceHash=evidenceHash(normal.lease_token);
  const native=inspectSuccessorNativePhase({bundle,phase:'initial',config,reservation});
  const inputHash=evidenceHash({native:native.parsed.native,observation:native.observed.observation,leaseFenceHash});
  state.steps.failure={intent:true,inputHash:evidenceHash({inputHash,bundleSha256:native.bundleSha256}),requestedAt:new Date().toISOString(),error:'B00106_SUCCESSOR_COORDINATOR_HTTP_409'};
  await store.writeState(state);
  const readback=()=>observeExpiredInitialFixture({client:observer,config,bundle,state});
  await assert.rejects(readback(),/EXPIRED_TWO_EVENT_CLAIM_REQUIRED/);
  await new Promise(r=>setTimeout(r,Math.max(0,Date.parse(normal.lease_until)-Date.now()+100)));
  const getState=async()=>({
   row:await one(admin,'SELECT to_jsonb(j) FROM ai_task_bridge.jobs j WHERE id=$1',[child]),
   events:await one(admin,'SELECT jsonb_agg(to_jsonb(e) ORDER BY received_at,id) FROM ai_task_bridge.job_events e WHERE job_id=$1',[child]),
   parent:await facts(admin),
   ledger:await one(admin,"SELECT jsonb_build_array((SELECT jsonb_agg(to_jsonb(i) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_issues i),(SELECT jsonb_agg(to_jsonb(a) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_attempts a),(SELECT jsonb_agg(to_jsonb(c) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_confirmations c))"),
   next:await one(admin,"SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-07'",[B006_BATCH])
  });
  const before=await getState();
  await assert.rejects(life.recordFailure({...initialObserved,leaseToken:normal.lease_token}),/ACTIVE_EXACT_LEASE_REQUIRED/);
  await assert.rejects(life.claimRemedial(),/PHASE_ORDER/);
  const invalid=structuredClone(state);invalid.steps.failure.inputHash=h('0');
  await assert.rejects(observeExpiredInitialFixture({client:observer,config,bundle,state:invalid}),/FAILURE_INTENT_HASH/);
  const changed=structuredClone(bundle);changed.files['attempt1.json']='YQ==';
  await assert.rejects(observeExpiredInitialFixture({client:observer,config,bundle:changed,state}),/FILE_HASH_CHANGED/);
  const p=await readback();
  assert.equal(p.independentOriginAuthenticated,false);
  assert.equal(p.observedFailureExit,65);
  await assert.rejects(reconcileExpiredInitialFixture({client:a,proof:{...p}}),/INDEPENDENT_FIXTURE_READBACK_REQUIRED/);
  await admin.query("ALTER TABLE ai_task_bridge.jobs ADD CONSTRAINT fixture_no_failed_reconciliation CHECK(status<>'FAILED') NOT VALID");
  await assert.rejects(reconcileExpiredInitialFixture({client:a,proof:await readback()}));
  await admin.query('ALTER TABLE ai_task_bridge.jobs DROP CONSTRAINT fixture_no_failed_reconciliation');
  const afterRollback=await getState();
  // Parent facts contain a new observation timestamp; compare protected hashes.
  for(const k of ['row','events','ledger','next'])assert.deepEqual(afterRollback[k],before[k]);
  const proof=await readback();
  if(process.env.B00106_ARCHIVAL_DISPOSITION_FIXTURE==='true'){
   // Exercise the archival-only policy proposal on the same disposable
   // registry and original consent. No native proof may be minted.
   await assert.rejects(reconcileArchivedInitialDispositionFixture({client:a,proof:{...proof}}),/INDEPENDENT_FIXTURE_READBACK_REQUIRED/);
   await admin.query("ALTER TABLE ai_task_bridge.jobs ADD CONSTRAINT fixture_no_archival_failed CHECK(status<>'FAILED') NOT VALID");
   try{await assert.rejects(reconcileArchivedInitialDispositionFixture({client:a,proof:await readback()}))}
   finally{await admin.query('ALTER TABLE ai_task_bridge.jobs DROP CONSTRAINT fixture_no_archival_failed')}
   const rolled=await getState();
   for(const k of ['row','events','ledger','next'])assert.deepEqual(rolled[k],before[k]);
   // A trigger that modifies an unrelated column must roll back the
   // receipt and status transition before COMMIT, not merely fail readback.
   await admin.query("CREATE FUNCTION ai_task_bridge.fixture_archival_drift() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status='FAILED' THEN NEW.title=NEW.title||' fixture drift'; END IF; RETURN NEW; END $$");
   await admin.query("CREATE TRIGGER fixture_archival_drift BEFORE UPDATE ON ai_task_bridge.jobs FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.fixture_archival_drift()");
   try{
    await assert.rejects(reconcileArchivedInitialDispositionFixture({client:a,proof:await readback()}),/ARCHIVAL_PRECOMMIT_DELTA_CHANGED/);
   }finally{
    await admin.query('DROP TRIGGER fixture_archival_drift ON ai_task_bridge.jobs');
    await admin.query('DROP FUNCTION ai_task_bridge.fixture_archival_drift()');
   }
   const afterDriftRollback=await getState();
   for(const k of ['row','events','ledger','next'])assert.deepEqual(afterDriftRollback[k],before[k]);
   // Enforce the existing five-second bound even after batching.
   const stale=await readback();
   await new Promise(resolve=>setTimeout(resolve,5100));
   await assert.rejects(reconcileArchivedInitialDispositionFixture({client:a,proof:stale}),/CURRENT_FINGERPRINT_REQUIRED/);
   const staleRollback=await getState();
   for(const k of ['row','events','ledger','next'])assert.deepEqual(staleRollback[k],before[k]);
   // Emulate the measured VPS RTT on actual disposable PG17 statements.
   const observed=await readback(),clients=[a,b],originals=clients.map(c=>c.query),counts=[0,0];
   let attempts;
   for(const [i,c] of clients.entries())c.query=async function(...args){
    counts[i]++;await new Promise(resolve=>setTimeout(resolve,232));
    return originals[i].apply(this,args);
   };
   try{
    attempts=await Promise.allSettled(clients.map(client=>reconcileArchivedInitialDispositionFixture({client,proof:observed})));
   }finally{for(const [i,c] of clients.entries())c.query=originals[i]}
   assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
   const winner=attempts.findIndex(x=>x.status==='fulfilled');
   assert.ok(counts[winner]<=16,'archival round-trip budget exceeded');
   console.log('ARCHIVAL_RTT_232MS_FIXTURE_PASS');
   const result=attempts.find(x=>x.status==='fulfilled').value,after=await getState();
   assert.equal(result.kind,ARCHIVAL_DISPOSITION_KIND);
   assert.equal(after.row.status,'FAILED');assert.equal(after.row.lease_token,before.row.lease_token);assert.equal(after.row.lease_until,before.row.lease_until);
   assert.equal(after.row.callback_id,null);assert.equal(after.row.callback_received_at,null);assert.equal(after.row.result_verified_at,null);
   assert.equal(after.events.length,3);assert.deepEqual(after.events.slice(0,2),before.events);
   assert.equal(after.events[2].kind,RECONCILED_EVENT);assert.equal(after.events[2].id,result.receiptId);
   assert.deepEqual(Object.keys(after.events[2].payload),['receipt']);
   assert.equal(after.events[2].payload.receipt.nativeOriginAuthenticated,false);
   assert.equal(after.events[2].payload.receipt.ownerDecisionAuthorized,false);
   for(const key of ['grantsClaim','grantsExecution','grantsAck','grantsResult'])assert.equal(result[key],false);
   assert.deepEqual(after.ledger,before.ledger);assert.equal(after.next,before.next);
   for(const k of ['parentRowSha256','historySha256','oldFenceSha256','eventCount','claimCount','batchStatus'])assert.equal(after.parent[k],before.parent[k]);
   const verified=await readArchivedInitialDispositionFixture({client:observer,proof:observed,result});
   assert.equal(verified.eventCount,3);assert.equal(verified.hold,true);assert.equal(verified.nativeOriginAuthenticated,false);
   // Exercise the replacement reader's exact SQL on the already established
   // disposable PG17 scoped observer. The synthetic child must never become
   // authenticated historical scope evidence or an executable proposal.
   await observer.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   try{
    await observer.query("SET LOCAL TIME ZONE 'UTC'");
    const jobs=await observer.query(ARCHIVED_JOB_SQL,[child,SUCCESSOR_KEY]);
    const events=await observer.query(ARCHIVED_EVENTS_SQL,[child]);
    assert.equal(jobs.rowCount,1);assert.equal(events.rowCount,1);
    const projected=projectReplacementArchive(jobs.rows[0],events.rows[0],await one(observer,'SELECT clock_timestamp() AS at'));
    assert.equal(projected.status,'FAILED');assert.equal(projected.eventCount,3);
    assert.equal(projected.activeSessions,null);
    assert.equal(projected.id,child);
    assert.equal(projected.leaseFenceSha256,evidenceHash(String(after.row.lease_token)));
    assert.equal(projected.dbFirstTwoEventsSha256,after.events[2].payload.receipt.dbFirstTwoEventsSha256);
    assert.equal(projected.reservation.payloadSha256,evidenceHash(after.events[0].payload));
    assert.equal(projected.disposition.id,result.receiptId);
    assert.equal(projected.callbackAbsent,true);assert.equal(projected.resultUnverified,true);
    assert.notEqual(projected.dbHistorySha256,projected.dbFirstTwoEventsSha256);
    assert.equal(Object.hasOwn(projected,'independentDbAuthenticated'),false);
    assert.equal((await observer.query(ARCHIVED_JOB_SQL,[child,'wrong-key'])).rowCount,0);
    assert.doesNotMatch(JSON.stringify(projected),new RegExp(String(after.row.lease_token)));
   }finally{await observer.query('ROLLBACK')}
   console.log('REPLACEMENT_ARCHIVE_SQL_FIXTURE_PASS; scoped read only; no authority');
   await assert.rejects(readArchivedInitialDispositionFixture({client:observer,proof:{...observed},result}),/ARCHIVAL_READBACK_REQUIRED/);
   await assert.rejects(readArchivedInitialDispositionFixture({client:observer,proof:observed,result:{...result,expectedPayloadHash:h('0')}}),/ARCHIVAL_READBACK_CHANGED/);
   await assert.rejects(reconcileArchivedInitialDispositionFixture({client:a,proof:observed}),/EXPIRED_TWO_EVENT_CLAIM_REQUIRED/);
   await assert.rejects(life.preflight(),/ARCHIVAL_DISPOSITION_NON_EXECUTABLE/);
   const compatible=createSuccessorLifecycleFixture({client:a,config,consentReadback:consent,allowReconciledFixture:true});
   await assert.rejects(compatible.preflight(),/ARCHIVAL_DISPOSITION_NON_EXECUTABLE/);
   await assert.rejects(compatible.claimRemedial(),/ARCHIVAL_DISPOSITION_NON_EXECUTABLE/);
   await assert.rejects(compatible.accept(),/ARCHIVAL_DISPOSITION_NON_EXECUTABLE/);
   await assert.rejects(readSuccessorResultRegistry({client:observer,config,allowReconciledFixture:true}),/ARCHIVAL_DISPOSITION_NON_EXECUTABLE/);
   const final=await getState();
   for(const k of ['row','events','ledger','next'])assert.deepEqual(final[k],after[k]);
   const strip=row=>Object.fromEntries(Object.entries(row).filter(([k])=>!['status','result_summary','updated_at'].includes(k)));
   assert.deepEqual(strip(final.row),strip(before.row));
   // The receipt-only readback must not ignore unrelated job-field drift.
   await admin.query("UPDATE ai_task_bridge.jobs SET title=title||' fixture drift' WHERE id=$1",[child]);
   try{await assert.rejects(readArchivedInitialDispositionFixture({client:observer,proof:observed,result}),/ARCHIVAL_UNRELATED_JOB_FIELDS_CHANGED/)}
   finally{await admin.query('UPDATE ai_task_bridge.jobs SET title=$2,updated_at=$3 WHERE id=$1',[child,final.row.title,final.row.updated_at])}
   console.log('ARCHIVAL_DISPOSITION_FIXTURE_PASS; actual isolated PG17 transaction and separate scoped readback, rollback, one concurrent winner, replay denied, old V4/lease/history preserved; no native proof, claim or ACK; policy and live apply NOT authorized');
   // A separate candidate RLS policy is exercised only after all legacy
   // archival tests pass; this database is destroyed by the existing runner.
   const applyScope=migration('scripts/dev/b00106-replacement-scope-cstdev-review-apply.sql');
   const rollbackScope=migration('scripts/dev/b00106-replacement-scope-cstdev-review-rollback.sql');
   const originalScope=await readSuccessorObserverPolicyFingerprint(observer);
   const beforeScope=await getState();
   const policyDenied=async(sql,pattern)=>{
    await assert.rejects(admin.query(sql),pattern);
    await admin.query('ROLLBACK');
   };
   const assertScope=async(expected)=>assert.deepEqual(await readSuccessorObserverPolicyFingerprint(observer),expected);
   const setScopeReview=async value=>admin.query("SELECT set_config('cst.b00106_replacement_scope_review',$1,false)",[value]);
   // Exact live project marker cannot admit a disposable database, nor can
   // a missing or wrong action marker change its policies.
   await policyDenied(applyScope,/B00106_SCOPE_EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);
   await setScopeReview('EXPLICIT_CSTDEV_APPLY_REVIEWED');
   await admin.query("SET cst.verified_supabase_project_ref='xssrfshdrtdfupgqwfdw'");
   await policyDenied(applyScope,/B00106_SCOPE_EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);
   await admin.query("RESET cst.verified_supabase_project_ref");
   await setScopeReview('FIXTURE_ONLY_ROLLBACK');
   await policyDenied(applyScope,/B00106_SCOPE_EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);
   await policyDenied(rollbackScope,/B00106_SCOPE_BEFORE_FINGERPRINT_MISMATCH/);
   await assertScope(originalScope);
   await setScopeReview('FIXTURE_ONLY_APPLY');
   await admin.query('CREATE POLICY fixture_scope_drift ON ai_task_bridge.jobs FOR SELECT TO ai_task_b00106_observer_dev USING(false)');
   await policyDenied(applyScope,/B00106_SCOPE_BEFORE_FINGERPRINT_MISMATCH/);
   await admin.query('DROP POLICY fixture_scope_drift ON ai_task_bridge.jobs');
   await assertScope(originalScope);
   // An active transaction holding a read lock must prevent NOWAIT DDL,
   // rather than wait on the live application traffic.
   await observer.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   try{
    await observer.query('SELECT count(*) FROM ai_task_bridge.jobs');
    await policyDenied(applyScope,/could not obtain lock/);
   }finally{await observer.query('ROLLBACK')}
   await assertScope(originalScope);
   // Exercise the actual candidate and inverse, not a rewritten SQL body.
   await admin.query(applyScope);
   await assertScope({count:15,sha256:REPLACEMENT_OBSERVER_POLICY_SHA});
   await policyDenied(applyScope,/B00106_SCOPE_BEFORE_FINGERPRINT_MISMATCH/);
   await observer.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   try{
    await requireReplacementObserverScope(observer);
    await assert.rejects(requireSuccessorObserverScope(observer),/EXACT_POLICY_FINGERPRINT_REQUIRED/);
   }finally{await observer.query('ROLLBACK')}
   await setScopeReview('FIXTURE_ONLY_ROLLBACK');
   await admin.query(rollbackScope);
   await assertScope(originalScope);
   await policyDenied(rollbackScope,/B00106_SCOPE_BEFORE_FINGERPRINT_MISMATCH/);
   await observer.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   try{
    await requireSuccessorObserverScope(observer);
    await assert.rejects(requireReplacementObserverScope(observer),/EXACT_POLICY_FINGERPRINT_REQUIRED/);
   }finally{await observer.query('ROLLBACK')}
   await admin.query("RESET cst.b00106_replacement_scope_review");
   const afterScope=await getState();
   for(const k of ['row','events','ledger','next'])assert.deepEqual(afterScope[k],beforeScope[k]);
   for(const k of ['parentRowSha256','historySha256','oldFenceSha256','eventCount','claimCount','batchStatus'])assert.equal(afterScope.parent[k],beforeScope.parent[k]);
   console.log('REPLACEMENT_SCOPE_CSTDEV_REVIEW_ROUNDTRIP_PASS; fixture only; exact policy pins, denied admission, drift, lock contention, replay, rollback, historical rows unchanged');
   await admin.query(migration('scripts/dev/b00106-replacement-observer-scope.fixture.sql'));
   // Actual bounded-role query on the existing disposable observer connection,
   // never a live credential renewal. Restore the fixture role after testing.
   const roleBefore=(await admin.query("SELECT rolconnlimit,rolvaliduntil FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev'")).rows[0];
   const clock=await one(admin,'SELECT clock_timestamp() AS at');
   const roleWindow={issuedAt:new Date(clock.getTime()-1000).toISOString(),expiresAt:new Date(clock.getTime()+150000).toISOString()};
   const roleCheck=async expected=>{
    await observer.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try{
     if(expected)await requireBoundedObserverRole(observer,roleWindow);
     else await assert.rejects(requireBoundedObserverRole(observer,roleWindow),/EXACT_BOUNDED_OBSERVER_ROLE_REQUIRED/);
    }finally{await observer.query('ROLLBACK')}
   };
   try{
    const alter=async(limit,deadline)=>admin.query("ALTER ROLE ai_task_b00106_observer_dev CONNECTION LIMIT "+limit+" VALID UNTIL '"+deadline+"'");
    await alter(1,new Date(clock.getTime()+300000).toISOString());await roleCheck(false);
    await alter(1,new Date(clock.getTime()-1000).toISOString());await roleCheck(false);
    await alter(-1,new Date(clock.getTime()+90000).toISOString());await roleCheck(false);
    await alter(1,new Date(clock.getTime()+90000).toISOString());await roleCheck(true);
   }finally{
    const deadline=roleBefore.rolvaliduntil instanceof Date?roleBefore.rolvaliduntil.toISOString():'infinity';
    await admin.query("ALTER ROLE ai_task_b00106_observer_dev CONNECTION LIMIT "+roleBefore.rolconnlimit+" VALID UNTIL '"+deadline+"'");
   }
   console.log('REPLACEMENT_ONESHOT_BOUNDED_ROLE_FIXTURE_PASS; actual scoped read-only PG17 query; extended, expired and multi-connection windows denied; fixture role restored');
   const expandedFingerprint=await readSuccessorObserverPolicyFingerprint(observer);
   assert.deepEqual(expandedFingerprint,{count:15,sha256:REPLACEMENT_OBSERVER_POLICY_SHA});
   const visible=async()=>{
    await observer.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try{
     await assert.rejects(requireSuccessorObserverScope(observer),/EXACT_POLICY_FINGERPRINT_REQUIRED/);
     await requireReplacementObserverScope(observer);
     assert.equal(await one(observer,'SELECT count(job_id)::int FROM ai_task_bridge.sessions WHERE job_id=$1',[foreignBridge]),0);
     return await readReplacementVisibility(observer);
    }finally{await observer.query('ROLLBACK')}
   };
   assert.deepEqual(await visible(),{archived_sessions:0,replacement_sessions:0,replacement_jobs:0,replacement_reservations:0});
   if(process.env.B00106_REPLACEMENT_E2E_FIXTURE==='true'){
    await runReplacementEndToEndFixture({admin,writer:a,concurrent:b,observer,Client,dsn:raw});
    return;
   }
   // Malformed collisions must be visible by each exact unique identifier;
   // a foreign unrelated session stays hidden.
   await admin.query("INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title) VALUES($1,'OPENCLAW','fixture-archive-x','fixture-archive-x','archive identity probe'),($2,'OPENCLAW','fixture-replacement-id','fixture-replacement-id','id collision'),($3,'OPENCLAW','fixture-replacement-key',$4,'key collision'),($5,'OPENCLAW',$6,'fixture-replacement-external','external collision')",
    [REPLACEMENT_ARCHIVED_ID,REPLACEMENT_ID,randomUUID(),REPLACEMENT_KEY,randomUUID(),REPLACEMENT_KEY+':'+REPLACEMENT_ID]);
   await admin.query("INSERT INTO ai_task_bridge.sessions(source,session_id,state,job_id) VALUES('OPENCLAW','fixture-archive-collision','RUNNING',$1),('OPENCLAW','fixture-replacement-collision','RUNNING',$2)",[REPLACEMENT_ARCHIVED_ID,REPLACEMENT_ID]);
   await admin.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) VALUES($1,$2,'JOB_CREATED','fixture')",[foreignBridge,REPLACEMENT_EVENT_ID]);
   assert.deepEqual(await visible(),{archived_sessions:1,replacement_sessions:1,replacement_jobs:3,replacement_reservations:1});
   console.log('REPLACEMENT_OBSERVER_SCOPE_FIXTURE_PASS; exact new fingerprint; all collision identifiers and sessions visible; unrelated rows hidden; legacy scope denied; no write grants');
   return;
  }
  await assert.rejects(reconcileArchivedInitialDispositionFixture({client:a,proof}),/ARCHIVAL_DISPOSITION_DEFAULT_OFF/);
  const attempts=await Promise.allSettled([reconcileExpiredInitialFixture({client:a,proof}),reconcileExpiredInitialFixture({client:b,proof})]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  const result=attempts.find(x=>x.status==='fulfilled').value;
  assert.equal(result.grantsClaim,false);assert.equal(result.grantsExecution,false);assert.equal(result.grantsAck,false);
  const after=await getState();
  assert.equal(after.row.status,'FAILED');assert.equal(after.row.lease_token,before.row.lease_token);
  assert.equal(after.row.lease_until,before.row.lease_until);
  assert.equal(after.events.length,3);assert.deepEqual(after.events.slice(0,2),before.events);
  assert.equal(after.events[2].kind,RECONCILED_EVENT);assert.equal(after.events[2].sender,'cst-dev-successor-reconciler');
  assert.equal(after.events[2].id,result.receiptId);
  assert.deepEqual(after.ledger,before.ledger);assert.equal(after.next,before.next);
  for(const k of ['parentRowSha256','historySha256','oldFenceSha256','eventCount','claimCount','batchStatus'])assert.equal(after.parent[k],before.parent[k]);
  await assert.rejects(reconcileExpiredInitialFixture({client:a,proof}),/EXPIRED_TWO_EVENT_CLAIM_REQUIRED/);
  // Default consumer still denies the new event. Only the explicit disposable
  // compatibility seam can read it, with all original lease checks retained.
  await assert.rejects(life.preflight(),/EXACT_HISTORY_REQUIRED/);
  life=createSuccessorLifecycleFixture({client:a,config,consentReadback:consent,allowReconciledFixture:true});
  const recorded=await life.preflight();
  assert.equal(recorded.proofs.failure.reconciliationReceiptSha256,evidenceHash(after.events[2].payload.receipt));
  const event=after.events[2],bad=structuredClone(event.payload);
  bad.receipt.fingerprint=h('0');
  await admin.query('UPDATE ai_task_bridge.job_events SET payload=$2::jsonb WHERE id=$1',[event.id,JSON.stringify(bad)]);
  await assert.rejects(life.preflight(),/RECONCILED_FIXTURE_PROOF_CHANGED/);
  await admin.query('UPDATE ai_task_bridge.job_events SET payload=$2::jsonb WHERE id=$1',[event.id,JSON.stringify(event.payload)]);
  coordinator=createSuccessorCoordinator(options);
  fail=await coordinator['record-initial'](); // readback only, no repeat POST
  assert.equal(fail.duplicate,true);assert.equal(fail.status,'FAILED');
  assert.equal(calls.filter(x=>x==='failure').length,0);
  assert.equal(fail.proof.failureReceiptId,event.id);
  assert.equal(fail.proof.inputHash,inputHash);
  assert.equal((await journal()).steps.failure.result.proof.proofHash,fail.proof.proofHash);
  await assert.rejects(life.recordFailure({...initialObserved,leaseToken:normal.lease_token}),/PHASE_ORDER/);
  priorReconciledEvents=after.events;priorReconciledLedger=after.ledger;
  console.log('EXPIRED_INITIAL_RECONCILIATION=PASS; actual isolated registry; independent scoped observer, preserved first two events, rollback, one concurrent winner, replay denied, no claim or ACK; SYNTHETIC_ORIGIN_FIXTURE_ONLY');
 }else{
  await assert.rejects(coordinator['record-initial'](),/B00106_TEST_TRANSPORT_UNCERTAIN/);
  coordinator=createSuccessorCoordinator(options);
  fail=await coordinator['record-initial']();
  assert.equal(calls.filter(x=>x==='failure').length,1);
  assert.equal(fail.duplicate,true);
  assert.equal(fail.status,'FAILED');
  await assert.rejects(life.recordFailure({...first,leaseToken:normal.lease_token}),/PHASE_ORDER/);
  await assert.rejects(life.claimRemedial(),/WAIT_FOR_ORIGINAL_LEASE_EXPIRY/);
  assert.equal((await coordinator.solve()).waiting,true);assert.equal(remedialDeliveryCount,0);
  // Advance only the isolated fixture lease, not a real production clock.
  await admin.query("UPDATE ai_task_bridge.jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[child]);
 }
 await rejectShortWindow(life.claimRemedial,'FAILED');
 const beforeSolve=await journal();
 const expectWindowWait=async runner=>{
  assert.deepEqual(await runner.solve(),{waiting:true,reason:'B00106_WAIT_FOR_OBSERVER_WINDOW'});
  assert.deepEqual(await journal(),beforeSolve);
  assert.equal(remedialDeliveryCount,0);
  assert.equal(handoffs.solve,undefined);
 };
 await windowMinutes(12);
 await expectWindowWait(coordinator);
 await windowMinutes(30);
 await admin.query('ALTER ROLE ai_task_b00106_observer_dev NOLOGIN');
 await expectWindowWait(coordinator);
 await rejectShortWindow(life.claimRemedial,'FAILED');
 await windowMinutes(30);
 for(const value of [undefined,'true']){
  const oldApi=createSuccessorCoordinator({...options,async request(action){
   assert.equal(action,'preflight');
   const p=await life.preflight();
   if(value===undefined)delete p.remedialObserverWindowReady;
   else p.remedialObserverWindowReady=value;
   return p;
  }});
  await expectWindowWait(oldApi);
 }
 console.log('MINIMAL_OBSERVER_WAIT_FIXTURE_PASS; no initial or remedial claim intent spent during inadequate observer window; no retry of uncertain calls');
 const solveHandoff=await coordinator.solve();assert.equal(solveHandoff.pending,true);
 const remedy=(await journal()).steps['claim-remedial'].result;
 assert.notEqual(remedy.task.lease_token,normal.lease_token);
 const solver=solverFixture(fail.proof,{config,task:remedy.task,issuedAt:handoffs.solve.release.issuedAt});
 await assert.rejects(life.recordSolution({...solver,leaseToken:normal.lease_token}),/ACTIVE_EXACT_LEASE_REQUIRED/);
 const solveObserved=await capturePhase('solve',solver,fail.proof);
 const solved=await coordinator['record-solve']();
 const executeHandoff=await coordinator.execute();assert.equal(executeHandoff.pending,true);
 const run=executionFixture(fail.proof,solved.proof,{config,task:remedy.task,issuedAt:handoffs.execute.release.issuedAt});
 const actual=runQaChild('execute',run.report.release.issuedAt,0);
 assert.equal(actual.exitCode,0);assert.equal(actual.effectPerformed,true);
 run.observation={exitCode:actual.exitCode,artifactBytes:await readFile(join(candidateRoot,'attempt2.json'),'utf8'),originalSha256:actual.originalSha256,outputSha256:actual.outputSha256,solutionBytes:await readFile(join(candidateRoot,'solution.json'),'utf8')};
 run.report.artifact.sha256=evidenceHash(run.observation.artifactBytes);
 run.workerRun=fixtureNative(run.report,'execute',{config});
 const executeObserved=await capturePhase('execute',run,fail.proof,solved.proof);
 const result=await coordinator['record-execute']();
 const again=await coordinator['record-execute']();assert.equal(again.receiptId,result.receiptId);
 assert.equal(calls.filter(x=>x==='result').length,1);
 assert.equal(remedialDeliveryCount,1);
 assert.ok(Object.values((await coordinator.inspect()).steps).every(x=>x.completed));
 assert.equal(calls.includes('complete'),false);
 console.log('DURABLE_SUCCESSOR_COORDINATOR=PASS; on-disk journal; one claim per lease; reconcile uncertain failure by readback; no duplicate POST; receiver separate');
 assert.equal(result.status,'WAITING_FOR_ACK');
 await assert.rejects(life.accept(),/PHASE_ORDER/);
 await assert.rejects(life.ack({resultReceiptId:result.receiptId}),/INDEPENDENT_CURRENT_RECEIVER_REQUIRED/);
 // Independent receiver reads filesystem bytes AGAIN, not worker-provided
 // observation hashes, and reads registry via the separate observer login.
 const observed={initial:initialObserved,solve:solveObserved,execute:executeObserved};
 if(expiredFixture)await assert.rejects(readSuccessorResultRegistry({client:observer,config}),/EXACT_HISTORY_REQUIRED/);
 const registry=await readSuccessorResultRegistry({client:observer,config,allowReconciledFixture:expiredFixture});
 const planForReceiver={successorId:child,candidateSha:config.sourceCommit,mergeSha:'b'.repeat(40),config,configSha256:evidenceHash(config),exclusionSha256:registry.exclusionSha256};
 const receiverArchiveReceipt={kind:'B00106_SUCCESSOR_ADMINISTRATIVE_RECEIVER_RECEIPT',version:1,environment:'CST-DEV',host:'DELL',successorId:child,
  candidateSha:config.sourceCommit,mergeSha:planForReceiver.mergeSha,exclusionSha256:registry.exclusionSha256,
  reservationSha256:registry.reservationSha256,resultReceiptId:registry.resultReceiptId,
  phaseBundleSha256:Object.fromEntries(Object.entries(bundles).map(([k,v])=>[k,evidenceHash(v)])),
  observationId:'fixture-administrator-only',observedAt:new Date().toISOString(),captureMethod:'INDEPENDENT_ADMINISTRATIVE_DELL_READBACK_V1',
  independentAdministratorReadback:true,initialAbsenceObservedBeforeRepair:true,nativeAndQaBytesCollected:true,
  grantsClaim:false,grantsExecution:false,grantsAck:false};
 const archiveArgs={plan:planForReceiver,registry,bundles,receipt:receiverArchiveReceipt};
 const archive=inspectSuccessorReceiverArchive(archiveArgs);
 assert.equal(archive.independentOriginAuthenticated,false);
 assert.equal(archive.resultReceiptId,result.receiptId);
 assert.throws(()=>inspectSuccessorReceiverArchive({...archiveArgs,receipt:{...receiverArchiveReceipt,independentAdministratorReadback:false}}));
 const damaged=structuredClone(bundles);damaged.execute.files['repaired.json']=Buffer.from('changed').toString('base64');
 assert.throws(()=>inspectSuccessorReceiverArchive({...archiveArgs,bundles:damaged}));
 await assert.rejects(readSuccessorDellPhase({phase:'initial',successorId:child,root:captureRoot}),/INITIAL_ALREADY_ADVANCED/);
 await assert.rejects(observeSuccessorResultFixture({client:admin,config,observed}),/EXACT_FIXTURE_CLIENT_REQUIRED/);
 const wrong=structuredClone(observed);wrong.execute.observation.outputSha256=h('a');
 await assert.rejects(observeSuccessorResultFixture({client:observer,config,observed:wrong,allowReconciledFixture:expiredFixture}));
 if(expiredFixture)await assert.rejects(observeSuccessorResultFixture({client:observer,config,observed}),/EXACT_HISTORY_REQUIRED/);
 const receiptProof=await observeSuccessorResultFixture({client:observer,config,observed,allowReconciledFixture:expiredFixture});
 await assert.rejects(life.complete({...receiptProof}),/INDEPENDENT_CURRENT_RECEIVER_REQUIRED/);
 // Failure of the last acceptance INSERT must roll back BOTH ACK and PASS.
 await admin.query("ALTER TABLE ai_task_bridge.job_events ADD CONSTRAINT fixture_reject_acceptance CHECK(kind<>'B00106_SUCCESSOR_ACCEPTED')");
 await assert.rejects(life.complete(receiptProof));
 assert.equal(await one(admin,"SELECT status FROM ai_task_bridge.jobs WHERE id=$1",[child]),'WAITING_FOR_ACK');
 assert.equal(await one(admin,"SELECT count(*)::int FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind='CALLBACK_ACK'",[child]),0);
 assert.equal((await facts(admin)).batchStatus,'PENDING');
 await admin.query('ALTER TABLE ai_task_bridge.job_events DROP CONSTRAINT fixture_reject_acceptance');
 const accepted=await life.complete(receiptProof);
 assert.equal(accepted.status,'PASS');assert.equal(accepted.nextJobIntentQueued,false);
 await assert.rejects(life.complete(receiptProof),/PHASE_ORDER/);
 const final=await readSuccessorResultRegistry({client:observer,config,terminal:true,allowReconciledFixture:expiredFixture});
 assert.equal(final.ackReceiptId,accepted.ackReceiptId);assert.equal(final.acceptanceReceiptId,accepted.acceptanceReceiptId);
 assert.equal(final.acceptanceProofHash,accepted.proof.proofHash);
 assert.equal(inspectSuccessorReceiverArchive({...archiveArgs,registry:final}).archiveManifestSha256,archive.archiveManifestSha256);
 console.log('INDEPENDENT_NATIVE_ARCHIVE_AND_ATOMIC_ACK_ACCEPTANCE=PASS; real file reads; reject changed bytes and producer proof; rollback ACK on acceptance failure; terminal readback');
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
 if(expiredFixture){
  const events=await one(admin,'SELECT jsonb_agg(to_jsonb(e) ORDER BY received_at,id) FROM ai_task_bridge.job_events e WHERE job_id=$1',[child]);
  assert.deepEqual(events.slice(0,3),priorReconciledEvents);
  assert.equal(events.filter(e=>e.kind==='WORKER_FAILED').length,0);
  assert.equal(events.filter(e=>e.kind==='JOB_CLAIMED').length,2);
  assert.equal(events.filter(e=>e.kind===RECONCILED_EVENT).length,1);
  const ledger=await one(admin,"SELECT jsonb_build_array((SELECT jsonb_agg(to_jsonb(i) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_issues i),(SELECT jsonb_agg(to_jsonb(a) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_attempts a),(SELECT jsonb_agg(to_jsonb(c) ORDER BY action,issue_nonce_sha256) FROM ai_task_bridge.b00106_recovery_otp_confirmations c))");
  assert.deepEqual(ledger,priorReconciledLedger);
  assert.equal(calls.filter(x=>x==='failure').length,0);
  console.log('EXPIRED_INITIAL_FULL_FIXTURE_ACK=PASS; no repeat initial POST or native run; distinct reconciliation event; one repair; atomic ACK and acceptance; ledger/history preserved; SYNTHETIC_ONLY');
 }
 console.log('SUCCESSOR_FULL_LOCAL_LIFECYCLE=PASS; real QA exit65->exit0, one repair, atomic claims and separate receiver/ACK, parent preserved; SYNTHETIC_NATIVE_AND_CONSENT_ONLY');
});

