// Read-only endpoint for a separately authorized examiner. No approval
// statements, GitHub session, listener, credentials provisioning or writer.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {X509Certificate} from 'node:crypto';
import {evidenceHash as hash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as parent} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {SUCCESSOR_ACTION} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {requireSuccessorObserverScope} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {requireParentDatabaseFence} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {SUCCESSOR_ACTIVATION_ROOT as root,readSuccessorRootProtectedFile} from './b00106-successor-host-checkpoint.mjs';
import {inspectSuccessorNativePhase} from './b00106-successor-native-readback.mjs';
import {ACTUAL_SCOPE_SHA} from './b00106-expired-initial-admin-authority.mjs';
import {ARCHIVAL_POLICY_SHA} from './b00106-archival-admin-authority.mjs';
import {compareSnapshot} from './b00106-vps-audit.mjs';

const readDoc=name=>JSON.parse(readFileSync(new URL('../../docs/ops/'+name,import.meta.url)));
const s=readDoc('b00106-expired-initial-reconciliation-scope.json');
const policy=readDoc('b00106-archival-policy-proposal.json');
const role='ai_task_b00106_owner_approval_reader_dev';
const head='7a7cca9f6d397b8bedb8810de13cc4ebebdd2c96';
const reject=()=>{throw Error('HOLD')};
const ensure=value=>{if(!value)reject()};
const one=q=>{ensure(q?.rowCount===1&&q.rows?.length===1);return q.rows[0]};
const off=['AI_TASK_DEV_B00106_WORKER_EXECUTE','AI_TASK_DEV_B00106_EXECUTE',
 'AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','B00106_SUCCESSOR_COORDINATOR_ENABLED',
 'B00106_SUCCESSOR_RECEIVER_EXECUTE','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'];
export function checkRuntime(e){
 ensure(e.APP_ENV==='development'&&e.NODE_ENV==='development'&&
   e.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED==='true'&&e.B00106_REVIEW_447_READ_ONLY==='true'&&
   /^[1-9][0-9]{0,15}$/.test(e.B00106_REVIEW_447_EXAMINER_ID??'')&&
   e.PUBLIC_APP_BASE_URL==='https://dev-ai-task.cstlogistic.co.id'&&
   e.B00106_SUCCESSOR_REVIEW_PR==='438'&&e.B00106_SUCCESSOR_REVIEW_MERGE===s.originalMergeSha&&
   e.B00106_SUCCESSOR_REVIEW_HEAD===s.originalCandidateSha&&off.every(k=>e[k]==='false')&&
   ['B00106_ARCHIVAL_ADMIN_ENABLED','B00106_ARCHIVAL_ADMIN_APPLY_ENABLED',
    'B00106_EXPIRED_INITIAL_ADMIN_ENABLED','B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED'].every(k=>[undefined,'false'].includes(e[k]))&&
   !Object.keys(e).some(k=>k==='CI'||k==='NODE_TEST_CONTEXT'||k==='B00106_SUCCESSOR_DISPOSABLE_REGISTRY'||
     k.startsWith('B00106_')&&k.includes('FIXTURE')));
 ensure(hash(s)===ACTUAL_SCOPE_SHA&&hash(policy)===ARCHIVAL_POLICY_SHA&&s.environment==='CST-DEV'&&
   policy.previousScopeSha256===ACTUAL_SCOPE_SHA&&policy.successorId===s.successorId&&policy.liveApplyAuthorized===false);
}
async function protectedArchive(){
 const paths=['plan.json','coordinator/state.json','receiver/'+s.successorId+'/initial.json'];
 const [planBytes,journal,archive]=await Promise.all(paths.map(p=>readSuccessorRootProtectedFile(root+'/'+p,2097152)));
 const plan=JSON.parse(planBytes),state=JSON.parse(journal),bundle=JSON.parse(archive);
 ensure(hash(planBytes)===s.protectedPlanFileSha256&&hash(journal)===s.coordinatorJournalFileSha256&&
   hash(archive)===s.initialArchiveFileSha256&&hash(plan.config)===s.originalConfigSha256&&
   plan.successorId===s.successorId&&plan.candidateSha===s.originalCandidateSha&&plan.mergeSha===s.originalMergeSha);
 const a=inspectSuccessorNativePhase({bundle,phase:'initial',config:plan.config,
   reservation:{parentBridgeId:parent,successorId:s.successorId,reservationSha256:s.originalReservationSha256}});
 const inputHash=hash({native:a.parsed.native,observation:a.observed.observation,leaseFenceHash:s.oldLeaseFenceSha256});
 ensure(a.bundleSha256===s.initialBundleSha256&&hash(a.filesSha256)===hash(s.initialFilesSha256)&&
   Object.keys(a.filesSha256).length===8&&a.parsed.artifact.exitCode===65&&
   hash({inputHash,bundleSha256:a.bundleSha256})===s.failureIntentSha256&&
   state.steps.failure.inputHash===s.failureIntentSha256&&state.steps.failure.error===s.failedRequestError&&
   state.steps.failure.requestedAt===s.failedRequestAt);
 return {archiveFileSha256:hash(archive),journalFileSha256:hash(journal),archiveCount:Object.keys(a.filesSha256).length};
}
// No lease token, event payload, confirmation row or OTP leaves this boundary.
const snapshotSQL=[
 'SELECT clock_timestamp() AS observed, j.id, j.status, j.lease_until<clock_timestamp() AS expired,',
 'j.result_summary IS NULL AND j.callback_id IS NULL AND j.result_verified_at IS NULL AND j.callback_received_at IS NULL AS empty,',
 "current_setting('transaction_read_only')='on' AS readonly,",
 "encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS job,e.count,e.events,e.confirmation",
 'FROM ai_task_bridge.jobs j CROSS JOIN LATERAL (',
 "SELECT count(*)::int AS count,encode(sha256(convert_to(jsonb_agg(to_jsonb(v) ORDER BY received_at,id)::text,'UTF8')),'hex') AS events,",
 "max(v.payload->>'confirmationRecordSha256') FILTER (WHERE v.id=$2 AND v.kind='JOB_CLAIMED') AS confirmation",
 'FROM (SELECT * FROM ai_task_bridge.job_events WHERE job_id=j.id ORDER BY received_at,id LIMIT 3) v',
 ') e WHERE j.id=$1'
].join(' ');
const guardSQL=[
 'SELECT current_user::text AS actor,session_user::text AS login,',
 "current_setting('transaction_read_only')='on' AS ro,current_setting('transaction_isolation')='repeatable read' AS rr,",
 'r.rolcanlogin AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)',
 'AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) AS scoped,',
 '(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,',
 '(SELECT count(*)=3 FROM pg_class c WHERE c.relrowsecurity AND c.relforcerowsecurity',
 "AND has_any_column_privilege(current_user,c.oid,'SELECT')",
 "AND NOT has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES')",
 "AND NOT has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN')",
 "AND c.oid IN ('ai_task_bridge.b00106_recovery_otp_issues'::regclass,",
 "'ai_task_bridge.b00106_recovery_otp_attempts'::regclass,'ai_task_bridge.b00106_recovery_otp_confirmations'::regclass)) AS restricted",
 'FROM pg_roles r WHERE r.rolname=current_user'
].join(' ');
const confirmationSQL=[
 'SELECT job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,',
 'ticket_sha256,issue_nonce_sha256,consent_sha256,otp_attempt_sha256,confirmed_at',
 'FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE job_id=$1 AND action=$2 LIMIT 2'
].join(' ');
export async function inReadOnly(client,work){
 let failed=false,begun=false;
 client.on('error',()=>{failed=true});
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const result=await work(client);
  ensure(!failed);
  return result;
 }finally{
  try{if(begun)await client.query('ROLLBACK')}finally{await client.end()}
  ensure(!failed);
 }
}
async function readLedger(){
 const e=process.env,host=e.B00106_APPROVAL_READER_DB_HOST,caPem=e.B00106_DB_CA_PEM;
 const ca=new X509Certificate(caPem);
 ensure(ca.ca&&ca.verify(ca.publicKey)&&Date.parse(ca.validFrom)<=Date.now()&&Date.now()<Date.parse(ca.validTo)&&
   (caPem.match(/-----BEGIN CERTIFICATE-----/g)||[]).length===1&&
   hash(ca.raw)==='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa');
 const {connectB00106ApprovalReader}=await import('../../artifacts/api-server/src/lib/b00106-owner-approval-reader-tls-client.mjs');
 const c=await connectB00106ApprovalReader({settings:{host,port:Number(e.B00106_APPROVAL_READER_DB_PORT),
   database:'postgres',user:e.B00106_APPROVAL_READER_DB_USER,password:e.B00106_APPROVAL_READER_DB_PASSWORD,
   caPem,tlsServerName:host,caSha256:e.B00106_DB_CA_SHA256}});
 return inReadOnly(c,async client=>{
  const p=one(await client.query(guardSQL));
  ensure(p.actor===role&&p.login===role&&p.ro===true&&p.rr===true&&p.scoped===true&&p.restricted===true&&p.tls===true);
  const row=one(await client.query(confirmationSQL,[parent,SUCCESSOR_ACTION]));
  ensure(row.job_id===parent&&row.action===SUCCESSOR_ACTION&&row.snapshot_sha256===s.originalAuthorizationManifestSha256&&
    row.candidate_sha===s.originalCandidateSha);
  const digest=hash({...row,confirmed_at:new Date(row.confirmed_at).toISOString()});
  ensure(digest===s.originalConfirmationRecordSha256);
  return digest;
 });
}
async function readEvidence(nonce){
 checkRuntime(process.env);
 ensure(/^[a-f0-9]{64}$/.test(nonce));
 const files=await protectedArchive();
 const c=await connectAuthenticatedB00106ObserverClient();
 const reading=await inReadOnly(c,async client=>{
  await requireSuccessorObserverScope(client);
  await requireParentDatabaseFence(client);
  const row=one(await client.query(snapshotSQL,[s.successorId,s.originalClaimId]));
  const raw={...row,observed:row.observed.toISOString(),off:true,tls:client.connection.stream.authorized===true};
  compareSnapshot(raw);
  ensure(row.confirmation===s.originalConfirmationRecordSha256);
  const digest=await readLedger();
  ensure(digest===row.confirmation);
  return {raw,digest};
 });
 ensure(hash(files)===hash(await protectedArchive()));
 checkRuntime(process.env);
 const x=reading.raw;
 compareSnapshot(x);
 return {version:1,nonce,head,examinerId:process.env.B00106_REVIEW_447_EXAMINER_ID,observed:x.observed,environment:s.environment,
  decision:'HOLD',status:x.status,expired:x.expired,eventCount:x.count,...files,
  scopeSha256:hash(s),policySha256:hash(policy),successorId:x.id,jobSha256:x.job,
  eventsSha256:x.events,confirmationRecordSha256:reading.digest};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  ensure(process.platform==='linux'&&process.geteuid?.()===0&&process.argv.length===2&&!process.stdin.isTTY);
  checkRuntime(process.env);
  let input='';
  for await(const chunk of process.stdin){input+=chunk;ensure(input.length<=65)}
  ensure(input.length===65&&input.endsWith('\n'));
  console.log(JSON.stringify(await readEvidence(input.slice(0,-1))));
 }catch{console.log('{"decision":"HOLD","error":"PEMBACA_BELUM_SIAP"}');process.exitCode=1}
}
