// Disposable-only atomic candidate. No HTTP route, live producer or worker.
// Actual pinned archival history must match; synthetic projected archive cannot
// pass a database re-read. This uses existing SQL and parent fence primitives.
import {readFileSync} from 'node:fs';
import {B006_BATCH,B006_JOB} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {REPLACEMENT_ACTION,REPLACEMENT_ARCHIVED_ID} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {inspectReplacementReservationCandidate} from '../../artifacts/api-server/src/lib/b00106-replacement-reservation.mjs';
import {SUCCESSOR_KEY,SUCCESSOR_PARENT_LOCK_SQL,SUCCESSOR_PARENT_FACTS_SQL,SUCCESSOR_INSERT_SQL}
 from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {B00106_PREDECESSOR_BRIDGE as PREDECESSOR,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {requireParentDatabaseFence} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {ARCHIVED_JOB_SQL,ARCHIVED_EVENTS_SQL,projectReplacementArchive,readReplacementVisibility}
 from './b00106-replacement-archive-reader.mjs';
import {replacementArchivedRegistryFixture} from '../../artifacts/api-server/src/lib/b00106-replacement-test-fixture.mjs';
const deny=c=>{throw Error('B00106_REPLACEMENT_RESERVATION_FIXTURE_'+c)};
const one=q=>{if(q?.rowCount!==1||q.rows?.length!==1)deny('EXACT_ROW_REQUIRED');return q.rows[0]};
const scope=()=>JSON.parse(readFileSync(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url),'utf8'));
const parentArgs=[B006_BATCH,B006_JOB,PARENT],predArgs=[B006_BATCH,'B001-05',PREDECESSOR];
const predecessorLock=`SELECT b.id::text AS id FROM public.autonomous_batch_jobs j
 JOIN public.autonomous_batches a ON a.id=j.batch_id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
 WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key=$2 AND b.id=$3::uuid FOR SHARE OF j,b`;
const common='job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256';
async function ledger(client){
 const records={};
 for(const [key,table,fields] of [['confirmation','confirmations',common+',consent_sha256,otp_attempt_sha256,confirmed_at'],
  ['issue','issues',common+',owner_session_sha256,issued_at,expires_at,created_at'],
  ['attempt','attempts',common+',consent_sha256,otp_attempt_sha256,attempted_at']]){
  records[key]=one(await client.query('SELECT '+fields+' FROM ai_task_bridge.b00106_recovery_otp_'+table+
   ' WHERE job_id=$1::uuid AND action=$2'+(key==='confirmation'?'':' AND issue_nonce_sha256=$3')+' LIMIT 2',
   [PARENT,REPLACEMENT_ACTION,...(key==='confirmation'?[]:[records.confirmation.issue_nonce_sha256])]));
 }
 return records;
}
export const reserveReplacementDisposableFixture=input=>reserve(input,false);
export const reserveReplacementEndToEndFixture=input=>reserve(input,true);
async function reserve({client,reviewEvidence,exclusionSha256,readback}={},commitFixture=false){
 if(commitFixture&&process.env.B00106_REPLACEMENT_E2E_FIXTURE!=='true')deny('E2E_DEFAULT_OFF');
 if(process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development'||process.env.NODE_TEST_CONTEXT!=='child-v8'||
  process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true'||process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED!=='true')
  deny('DISPOSABLE_ONLY');
 if(!client||typeof client.query!=='function')deny('CLIENT_REQUIRED');
 const db=one(await client.query(`SELECT current_database() AS name,current_setting('cst.b00106_successor_fixture',true) AS fixture,
  (inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet) OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local,
  current_user='postgres' AND session_user='postgres' AS admin`));
 if(db.name!=='b00106_successor_registry_qa'||db.fixture!=='DISPOSABLE_REGISTRY_ONLY'||db.local!==true||db.admin!==true)
  deny('DISPOSABLE_ONLY');
 let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  await client.query("SET LOCAL lock_timeout='2s'");
  // Disposable test only: serialize all writers in this collision domain so
  // no session, event or alternate ID appears between the read and INSERT.
  await client.query(`LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,
   ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,
   ai_task_bridge.b00106_recovery_otp_confirmations IN SHARE ROW EXCLUSIVE MODE`);
  if(one(await client.query(predecessorLock,predArgs)).id!==PREDECESSOR||
   one(await client.query(SUCCESSOR_PARENT_LOCK_SQL,parentArgs)).id!==PARENT)deny('PARENT_LOCK_REQUIRED');
  if(one(await client.query('SELECT id::text AS id FROM ai_task_bridge.jobs WHERE id=$1 FOR UPDATE',[REPLACEMENT_ARCHIVED_ID])).id!==REPLACEMENT_ARCHIVED_ID)
   deny('ARCHIVE_LOCK_REQUIRED');
  const parentFacts=one(await client.query(SUCCESSOR_PARENT_FACTS_SQL,parentArgs)).facts;
  await requireParentDatabaseFence(client);
  const predecessor=inspectB00106SuccessorPredecessor(one(await client.query(B00106_PREDECESSOR_SQL,predArgs)).snapshot);
  const j=one(await client.query(ARCHIVED_JOB_SQL,[REPLACEMENT_ARCHIVED_ID,SUCCESSOR_KEY]));
  const e=one(await client.query(ARCHIVED_EVENTS_SQL,[REPLACEMENT_ARCHIVED_ID]));
  const visibility=await readReplacementVisibility(client),records=await ledger(client);
  const dbObservedAt=one(await client.query('SELECT clock_timestamp() AS at')).at.toISOString();
  const archive=projectReplacementArchive(j,e,dbObservedAt);archive.activeSessions=visibility.archived_sessions;
  const projected=commitFixture?replacementArchivedRegistryFixture(archive,parentFacts,predecessor.acceptanceSha256):{scope:scope(),archive};
  const plan=inspectReplacementReservationCandidate({...projected,reviewEvidence,exclusionSha256,
   dbObservedAt,...records,readback,parentFacts,predecessorAcceptanceSha256:predecessor.acceptanceSha256,visibility});
  const id=plan.identity;
  const result=one(await client.query(SUCCESSOR_INSERT_SQL,[id.bridgeJobId,id.externalId,id.idempotencyKey,
   id.reservationEventId,JSON.stringify(plan.payload)]));
  if(result.successorId!==id.bridgeJobId||typeof result.receiptId!=='string'||
   new Date(result.receivedAt).getTime()<Date.parse(plan.payload.confirmedAt))deny('INSERT_RECEIPT_INVALID');
  if(commitFixture){
   await client.query('COMMIT');begun=false;
   return Object.freeze({kind:'B00106_REPLACEMENT_E2E_RESERVATION',fixtureOnly:true,plan,receiptId:result.receiptId,
    successorId:id.bridgeJobId,reservationSha256:plan.reservationSha256,grantsExecution:false,grantsAck:false});
  }
  // Candidate does not commit even in a disposable database yet. An actual
  // exact archive fixture and replacement lifecycle/receiver are prerequisites.
  await client.query('ROLLBACK');begun=false;
  return Object.freeze({kind:'B00106_REPLACEMENT_RESERVATION_ROLLBACK_CANDIDATE',fixtureOnly:true,
   operationId:id.operationId,callbackId:id.callbackId,reservationSha256:plan.reservationSha256,
   rolledBack:true,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{})}
}
