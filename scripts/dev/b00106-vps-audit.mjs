// Incident diagnostic only. No evidence exported to a writer or approval endpoint.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {evidenceHash as hash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as parentBridgeId} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {ACTUAL_SCOPE_SHA} from './b00106-expired-initial-admin-authority.mjs';
import {SUCCESSOR_ACTIVATION_ROOT as root,readSuccessorRootProtectedFile} from './b00106-successor-host-checkpoint.mjs';
import {inspectSuccessorNativePhase} from './b00106-successor-native-readback.mjs';
import {requireJournalBinding} from './b00106-plan-binding.qa.mjs';
import {B006_SOURCE_FILES,sourceManifest} from './b00106-openai-solution-orchestration.mjs';
const deny=reason=>{throw Error(reason)};
const hold=Object.freeze({decision:'HOLD',originAuthenticated:false,independentObserver:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
const scope=JSON.parse(readFileSync(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url)));
if(hash(scope)!==ACTUAL_SCOPE_SHA)deny('SCOPE_CHANGED');
export function compareSnapshot(x){
 if(x?.readonly!==true||x?.off!==true||x?.tls!==true)deny('RUNTIME_GUARD');
 if(x.id!==scope.successorId||x.status!=='RUNNING'||x.expired!==true||x.empty!==true||x.count!==2||
 x.job!==scope.expectedJobSha256||x.events!==scope.expectedEventsSha256)deny('DATABASE_DRIFT');
 if(typeof x.observed!=='string'||!Number.isFinite(Date.parse(x.observed))||new Date(x.observed).toISOString()!==x.observed)deny('STALE_SAMPLE');
 const age=Date.now()-Date.parse(x.observed);
 if(!Number.isFinite(age)||age< -1000||age>5000)deny('STALE_SAMPLE');
 return {...hold,dbObservedAt:x.observed,dbStatus:x.status,eventCount:x.count,dbDigestsMatch:true};
}
async function archive(){
 async function file(name,digest){
  const data=await readSuccessorRootProtectedFile(root+'/'+name,2097152);
  if(hash(data)!==digest)deny('PROTECTED_BYTES_CHANGED');
  return JSON.parse(data);
 }
 const s=scope,plan=await file('plan.json',s.protectedPlanFileSha256);
 const state=await file('coordinator/state.json',s.coordinatorJournalFileSha256);
 const bundle=await file('receiver/'+s.successorId+'/initial.json',s.initialArchiveFileSha256);
 const {config}=plan;
 if(hash(config)!==s.originalConfigSha256||hash(bundle.filesSha256)!==hash(s.initialFilesSha256))deny('ARCHIVE_CHANGED');
 const files=Object.fromEntries(B006_SOURCE_FILES.map(path=>[path,execFileSync('/usr/bin/git',['--no-replace-objects','-C','/opt/cst-b00106-otp-v4-bfb8648c','show',s.originalCandidateSha+':'+path],{env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'},timeout:5000,stdio:['ignore','pipe','ignore']})]));
 requireJournalBinding({config,manifest:sourceManifest(s.originalCandidateSha,files),successorId:s.successorId,reservationSha256:s.originalReservationSha256,state});
 const a=inspectSuccessorNativePhase({bundle,phase:'initial',config,reservation:{parentBridgeId,successorId:s.successorId,reservationSha256:s.originalReservationSha256}});
 const inputHash=hash({native:a.parsed.native,observation:a.observed.observation,leaseFenceHash:s.oldLeaseFenceSha256});
 if(a.parsed.artifact.exitCode!==65||a.bundleSha256!==s.initialBundleSha256||
 hash({inputHash,bundleSha256:a.bundleSha256})!==s.failureIntentSha256||state.steps.failure.inputHash!==s.failureIntentSha256||
 state.steps.failure.error!==s.failedRequestError||state.steps.failure.requestedAt!==s.failedRequestAt)deny('INTENT_CHANGED');
 return {archiveFiles:Object.keys(a.filesSha256).length,archiveMatches:true,journalMatches:true,originalExit:65};
}
const sql=`SELECT clock_timestamp() AS observed, j.id, j.status, j.lease_until<clock_timestamp() AS expired,
 j.result_summary IS NULL AND j.callback_id IS NULL AND j.result_verified_at IS NULL AND j.callback_received_at IS NULL AS empty,
 current_setting('transaction_read_only')='on' AS readonly,
 encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS job,
 e.count,e.events FROM ai_task_bridge.jobs j CROSS JOIN LATERAL
 (SELECT count(*)::integer AS count,encode(sha256(convert_to(jsonb_agg(to_jsonb(v) ORDER BY received_at,id)::text,'UTF8')),'hex') AS events
 FROM (SELECT * FROM ai_task_bridge.job_events WHERE job_id=j.id ORDER BY received_at,id LIMIT 3) v) e WHERE j.id=$1`;
// This function is serialized into the existing container. Never accept shell or SQL arguments from the caller.
async function inside(project,id,query,reviewHead,merge){
 const {lstatSync,readFileSync}=await import('node:fs');
 const marker='/app/artifacts/api-server/dist/build-sha';
 const st=lstatSync(marker);
 if(!st.isFile()||st.uid!==0||(st.mode&0o222)||st.size!==41||readFileSync(marker,'utf8')!==merge+'\n')throw Error('BUILD');
 const env=process.env;
 const off=['AI_TASK_DEV_B00106_WORKER_EXECUTE','AI_TASK_DEV_B00106_EXECUTE','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','B00106_SUCCESSOR_RECEIVER_EXECUTE','B00106_SUCCESSOR_COORDINATOR_ENABLED','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'].every(k=>env[k]==='false')&&[undefined,'false'].includes(env.B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED);
 if(env.PUBLIC_APP_BASE_URL!=='https://dev-ai-task.cstlogistic.co.id'||env.B00106_SUCCESSOR_REVIEW_HEAD!==reviewHead||
    env.B00106_SUCCESSOR_REVIEW_MERGE!==merge||env.B00106_SUCCESSOR_REVIEW_PR!=='438')throw Error('BUILD');
 if(!off||env.APP_ENV!=='development'||env.NODE_ENV!=='development')throw Error('FLAGS');
 const u=new URL(env.SUPABASE_DATABASE_URL_DEV);
 if(u.hostname!=='aws-1-ap-southeast-2.pooler.supabase.com'||u.port!=='5432'||u.username!=='postgres.'+project||!['postgresql:','postgres:'].includes(u.protocol)||u.pathname!=='/postgres'||u.search||u.hash)throw Error('TARGET');
 const {X509Certificate,createHash}=await import('node:crypto');
 const cert=new X509Certificate(env.B00106_DB_CA_PEM);
 if(!cert.ca||!cert.verify(cert.publicKey)||createHash('sha256').update(cert.raw).digest('hex')!=='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa'||Date.parse(cert.validTo)<=Date.now()||Date.parse(cert.validFrom)>Date.now())throw Error('TLS');
 const {default:pg}=await import('pg');
 const c=new pg.Client({connectionString:u.href,ssl:{ca:cert.toString(),rejectUnauthorized:true},connectionTimeoutMillis:5000,statement_timeout:4000});
 try{
  await c.connect();
  const tls=c.connection.stream.encrypted===true&&c.connection.stream.authorized===true;
  if(!tls)throw Error('TLS');
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await c.query("SET LOCAL TIME ZONE 'UTC'");
  const r=await c.query(query,[id]);
  await c.query('ROLLBACK');
  if(r.rowCount!==1)throw Error('COUNT');
  console.log(JSON.stringify({...r.rows[0],off,tls}));
 }finally{await c.end()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.platform!=='linux'||process.argv.length!==2||process.geteuid()!==0||process.env.NODE_TEST_CONTEXT!==undefined||process.env.CI!==undefined)deny('LOCAL_ONLY');
  const files=await archive();
  const input='('+inside.toString()+')(...'+JSON.stringify([scope.projectRef,scope.successorId,sql,scope.originalCandidateSha,scope.originalMergeSha])+').catch(e=>{console.log(JSON.stringify({failure:["BUILD","FLAGS","TARGET","TLS","COUNT"].includes(e.message)?e.message:"DB_READ_FAILED"}))})';
  const x=JSON.parse(execFileSync('/usr/bin/docker',['exec','-i','-w','/app/artifacts/api-server','ai-task-development','node','--input-type=module'],{input,env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent'},timeout:15000,stdio:['pipe','pipe','ignore']}));
  if(x.failure)deny(['BUILD','FLAGS','TARGET','TLS','COUNT'].includes(x.failure)?x.failure:'DB_READ_FAILED');
  console.log(JSON.stringify({...files,...compareSnapshot(x)}));
 }catch(e){console.log(JSON.stringify({...hold,error:['BUILD','FLAGS','TARGET','TLS','COUNT','DB_READ_FAILED','LOCAL_ONLY','RUNTIME_GUARD','DATABASE_DRIFT','STALE_SAMPLE','PROTECTED_BYTES_CHANGED','ARCHIVE_CHANGED','INTENT_CHANGED','PLAN_CHANGED','RESERVE_CHANGED','CLAIM_CHANGED'].includes(e.message)?e.message:'AUDIT_UNAVAILABLE'}));process.exitCode=1}
}
