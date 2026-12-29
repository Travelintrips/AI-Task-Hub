import { createHash, timingSafeEqual, X509Certificate, createPublicKey, verify } from 'node:crypto';

export const PURPOSE = 'master483-job08-v1';
export const ORIGIN = 'https://dev-ai-task.cstlogistic.co.id';
export const HOST = 'dev-ai-task.cstlogistic.co.id';
export const PROJECT = 'xssrfshdrtdfupgqwfdw';
export const LOGIN = 'job08_dev_hub_login';
export const RECEIVER_LOGIN = 'job08_dev_receiver_login';
const CA_FINGERPRINT = '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA';
export const SHA = /^[0-9a-f]{40}$/;
export const HEX64 = /^[0-9a-f]{64}$/;
export const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const guard = (ok, code) => { if (!ok) throw Error(code); };
const rec = value => !!value && typeof value === 'object' && !Array.isArray(value);
export const exactBody = (value, keys) => rec(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k));
export const taskId = value => (typeof value === 'number' || typeof value === 'string') && /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 195;
export const exactTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

// A different, reviewed GitHub Owner route cannot impersonate a Supabase UUID.
export const GITHUB_OWNER_PREFIX='github-owner:343134351:';
export function validHubApprover(value,proof) {
  return proof===undefined ? typeof value==='string'&&UUID.test(value) :
    typeof proof==='string'&&HEX64.test(proof)&&value===GITHUB_OWNER_PREFIX+proof;
}
export function configuredScope(env,hostname,buildSha) {
  const deadline=Date.parse(env.JOB08_DEV_ACTIVATION_DEADLINE??'');
  const now=Date.now();
  return (env.JOB08_DEV_GITHUB_OWNER_PROOF_SHA256===undefined||HEX64.test(env.JOB08_DEV_GITHUB_OWNER_PROOF_SHA256)) && Number.isFinite(deadline) && deadline>now && deadline<=now+30*60_000 &&
    env.AI_TASK_DEV_B00106_ADMIN_HOLD==='true' && env.AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED==='false' &&
    hostname===HOST && env.NODE_ENV==='development' && env.APP_ENV==='development' &&
    env.PUBLIC_APP_BASE_URL===ORIGIN && env.SUPABASE_URL_DEV===`https://${PROJECT}.supabase.co` &&
    env.JOB08_DEV_ENABLED==='true' && UUID4.test(env.JOB08_DEV_JOB_ID??'') && SHA.test(buildSha??'') && env.JOB08_DEV_RELEASE_SHA===buildSha &&
    env.AI_TASK_PROD_SOURCE_RECONCILE_ENABLED!=='true' && env.AI_DISPATCHER_ENABLED==='false' &&
    env.AI_DEV_SAFE_WORKERS_ENABLED==='false' && env.AI_PRODUCTION_WORKERS_ALLOWED==='false' && SHA.test(env.JOB08_DEV_CORE_RELEASE_SHA??'');
}

// Mandatory dedicated credential and pinned public CA, never the normal app pool.
export function dedicatedDbConfig(env, role) {
  try {
    if(!['hub','receiver'].includes(role)) return null;
    const login=role==='hub'?LOGIN:RECEIVER_LOGIN;
    const v=role==='hub'?env.JOB08_DEV_HUB_DB_URL:env.JOB08_DEV_RECEIVER_DB_URL;
    const ca=env.JOB08_DEV_DB_CA_PEM;
    if(env.JOB08_DEV_HUB_DB_URL===env.JOB08_DEV_RECEIVER_DB_URL) return null;
    if (!v || !ca || v===env.SUPABASE_DATABASE_URL_DEV || v===env.SUPABASE_DATABASE_URL || v===env.DATABASE_URL ||
        new X509Certificate(ca).fingerprint256!==CA_FINGERPRINT || env.DB_SSL==='false') return null;
    const u=new URL(v);
    const direct=u.hostname===`db.${PROJECT}.supabase.co` && u.username===login;
    const pooled=u.hostname==='aws-1-ap-southeast-2.pooler.supabase.com' && u.username===`${login}.${PROJECT}`;
    if (!['postgres:','postgresql:'].includes(u.protocol) || !(direct||pooled) || u.port!=='5432' ||
        u.pathname!=='/postgres' || !u.password || u.search || u.hash) return null;
    return {connectionString:v,ssl:{ca,rejectUnauthorized:true},application_name:'job08-dev-'+role+'-only',
      connectionTimeoutMillis:3000,statement_timeout:8000,query_timeout:9000};
  }catch{return null;}
}

export function verifiedDedicatedReceiver(env,header) {
  const expected=env.JOB08_DEV_RECEIVER_TOKEN;
  if (typeof expected!=='string'||expected.length<32||expected.length>256||
      [env.AI_TASK_BRIDGE_TOKEN,env.AI_TASK_BRIDGE_ACK_TOKEN,env.SESSION_SECRET].includes(expected)) return 'UNCONFIGURED';
  if(typeof header!=='string'||!header.startsWith('Bearer ')||header.length>263) return 'DENIED';
  const digest=v=>createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(expected),digest(header.slice(7)))?'VERIFIED':'DENIED';
}

export function assertSingleton(row,buildSha,ownerProof) {
  guard(rec(row)&&row.purpose===PURPOSE&&UUID.test(row.job_id)&&taskId(row.hub_task_id)&&
    SHA.test(row.hub_release_sha)&&row.hub_release_sha===buildSha&&HEX64.test(row.owner_approval_ref)&&validHubApprover(row.approver,ownerProof)&&
    exactTime(row.approval_deadline),'JOB08_BINDING_INVALID');
  return row;
}
const ts = v => exactTime(v)?Date.parse(v):NaN;
const positivePid = v => Number.isSafeInteger(v)&&v>1;
const label = v => typeof v==='string'&&v.length>0&&v.length<=256;
const equalTs = (a,b) => Number.isFinite(ts(a))&&ts(a)===ts(b);

// Independently validate the private canonical database readback, never an
// event/result/status supplied by a worker or caller. SQL rechecks its full
// snapshot digest atomically when committing the ACK.
export function verifySourceSnapshot(row,expectedJobId,expectedTaskId,expectedResultId,buildSha,coreSha,ownerProof) {
  guard(rec(row)&&row.purpose===PURPOSE&&row.job_id===expectedJobId&&UUID.test(expectedJobId)&&
    taskId(row.hub_task_id)&&Number(row.hub_task_id)===Number(expectedTaskId)&&row.hub_release_sha===buildSha&&SHA.test(buildSha)&&
    validHubApprover(row.hub_approver,ownerProof)&&row.approver===row.hub_approver&&typeof row.core_approver==='string'&&/^core-owner:[^\s]{1,128}$/.test(row.core_approver)&&row.core_release_sha===coreSha&&SHA.test(coreSha)&&
    UUID.test(row.task_id)&&UUID.test(row.command_id)&&row.task_id!==row.command_id&&HEX64.test(row.source_snapshot_sha256), 'JOB08_BINDING_INVALID');
  guard(row.source_state==='COMPLETED'&&row.fence===2&&row.manifest_a===53&&row.manifest_b===14&&row.manifest_result===67&&
    row.checkpoint_a===53&&row.result_value===67&&row.result_id===expectedResultId&&UUID.test(expectedResultId)&&
    label(row.runner_a)&&label(row.runner_b)&&row.runner_a!==row.runner_b&&label(row.process_a)&&label(row.process_b)&&row.process_a!==row.process_b&&
    positivePid(row.pid_a)&&positivePid(row.pid_b)&&row.pid_a!==row.pid_b&&row.exit_signal===9&&HEX64.test(row.exit_evidence_ref)&&typeof row.exit_attestation==='string', 'JOB08_SOURCE_INVALID');
  const events=row.source_events;
  const kinds=['CORE_ADMITTED','A_CLAIMED','A_CHECKPOINTED','B_RECOVERED','B_COMPLETED'];
  guard(Array.isArray(events)&&events.length===5&&events.every((e,i)=>rec(e)&&e.ordinal===i+1&&e.kind===kinds[i]&&UUID.test(e.event_id)&&exactTime(e.recorded_at)&&rec(e.payload))&&
    new Set(events.map(e=>e.event_id)).size===5&&events.every((e,i)=>i===0||ts(e.recorded_at)>=ts(events[i-1].recorded_at)), 'JOB08_EVENT_CHAIN_INVALID');
  const [admitted,a,checkpoint,b,result]=events.map(e=>e.payload);
  guard(admitted.task_id===row.task_id&&admitted.core_release_sha===row.core_release_sha&&
    a.runner_id===row.runner_a&&a.process_id===row.process_a&&a.pid===row.pid_a&&a.fence===1&&
    checkpoint.runner_id===row.runner_a&&checkpoint.fence===1&&checkpoint.value===53&&
    b.runner_id===row.runner_b&&b.process_id===row.process_b&&b.pid===row.pid_b&&b.fence===2&&
    b.old_process_id===row.process_a&&b.old_pid===row.pid_a&&equalTs(b.old_lease_until,a.lease_until)&&b.exit_signal===9&&b.exit_evidence_ref===row.exit_evidence_ref&&b.exit_attestation===row.exit_attestation&&
    equalTs(b.lease_until,row.lease_until)&&result.runner_id===row.runner_b&&result.fence===2&&result.result_id===row.result_id&&result.value===67,
  'JOB08_EVENT_CHAIN_INVALID');
  guard(ts(events[1].recorded_at)<ts(a.lease_until)&&ts(row.checkpoint_at)>=ts(events[1].recorded_at)&&ts(row.checkpoint_at)<=ts(events[2].recorded_at)&&
    ts(events[2].recorded_at)<ts(a.lease_until)&&ts(row.recovery_at)>=ts(a.lease_until)&&ts(row.recovery_at)<=ts(events[3].recorded_at)&&
    ts(events[3].recorded_at)<ts(b.lease_until)&&ts(row.result_at)>=ts(row.recovery_at)&&ts(row.result_at)<=ts(events[4].recorded_at)&&
    ts(row.result_at)<ts(b.lease_until)&&ts(row.result_at)<ts(row.approval_deadline), 'JOB08_TIMELINE_INVALID');
  return {jobId:row.job_id,hubTaskId:Number(row.hub_task_id),resultId:row.result_id,sourceDigest:row.source_snapshot_sha256,exitEvidenceRef:row.exit_evidence_ref};
}
const canonical = v => Array.isArray(v) ? '['+v.map(canonical).join(',')+']' : rec(v) ? '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}' : JSON.stringify(v);
const EXIT_FIELDS=['purpose','jobId','hubTaskId','coreTaskId','commandId','coreReleaseSha','hubReleaseSha','supervisorPid','supervisorProcessId','oldRunnerId','oldPid','oldProcessId','newRunnerId','newPid','newProcessId','signal','exitCode','killRequestedAt','exitedAt','oldLeaseUntil','dbLeaseObservedAt','checkpoint','checkpointEventId','fenceFrom','fenceTo'];

export function verifySignedExit(row,env) {
  // Verification key and fingerprint are release-pinned independently of the
  // worker-supplied source, never accepted from a body or source event.
  let key;
  try {
    const pem=env.JOB08_DEV_EXIT_PUBLIC_KEY_PEM;
    guard(typeof pem==='string'&&pem.startsWith('-----BEGIN PUBLIC KEY-----')&&!pem.includes('PRIVATE KEY'),'JOB08_EXIT_KEY_UNAVAILABLE');
    key=createPublicKey(pem);
    guard(key.asymmetricKeyType==='ed25519'&&HEX64.test(env.JOB08_DEV_EXIT_PUBLIC_KEY_SHA256??'')&&
      createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex')===env.JOB08_DEV_EXIT_PUBLIC_KEY_SHA256,'JOB08_EXIT_KEY_UNAVAILABLE');
  }catch{throw Error('JOB08_EXIT_KEY_UNAVAILABLE');}
  const raw=row.exit_attestation;
  guard(typeof raw==='string'&&raw.length>=64&&raw.length<=8192&&createHash('sha256').update(raw,'utf8').digest('hex')===row.exit_evidence_ref,'JOB08_EXIT_DIGEST_INVALID');
  let envelope;
  try{envelope=JSON.parse(raw);}catch{throw Error('JOB08_EXIT_PROOF_INVALID');}
  guard(exactBody(envelope,['payload','signature'])&&exactBody(envelope.payload,EXIT_FIELDS)&&typeof envelope.signature==='string'&&/^[A-Za-z0-9_-]{86}$/.test(envelope.signature)&&canonical(envelope)===raw,'JOB08_EXIT_PROOF_INVALID');
  const sig=Buffer.from(envelope.signature,'base64url');
  guard(sig.length===64&&sig.toString('base64url')===envelope.signature&&verify(null,Buffer.from(canonical(envelope.payload),'utf8'),key,sig),'JOB08_EXIT_SIGNATURE_INVALID');
  const p=envelope.payload,es=row.source_events;
  guard(p.purpose===PURPOSE&&p.jobId===row.job_id&&p.hubTaskId===Number(row.hub_task_id)&&p.coreTaskId===row.task_id&&p.commandId===row.command_id&&
    p.coreReleaseSha===row.core_release_sha&&p.hubReleaseSha===row.hub_release_sha&&p.oldRunnerId==='job08-v1-worker-a'&&p.oldRunnerId===row.runner_a&&
    p.newRunnerId==='job08-v1-worker-b'&&p.newRunnerId===row.runner_b&&p.oldPid===row.pid_a&&p.newPid===row.pid_b&&p.oldProcessId===row.process_a&&p.newProcessId===row.process_b&&
    HEX64.test(p.oldProcessId)&&HEX64.test(p.newProcessId)&&HEX64.test(p.supervisorProcessId)&&positivePid(p.supervisorPid)&&
    ![p.oldPid,p.newPid].includes(p.supervisorPid)&&![p.oldProcessId,p.newProcessId].includes(p.supervisorProcessId)&&p.signal===9&&p.exitCode===null&&p.checkpoint===53&&
    p.checkpointEventId===es[2].event_id&&p.fenceFrom===1&&p.fenceTo===2&&equalTs(p.oldLeaseUntil,es[1].payload.lease_until),'JOB08_EXIT_BINDING_INVALID');
  guard(ts(p.killRequestedAt)>=ts(es[2].recorded_at)&&ts(p.exitedAt)>=ts(p.killRequestedAt)&&ts(p.dbLeaseObservedAt)>=ts(p.exitedAt)&&
    ts(p.dbLeaseObservedAt)>=ts(p.oldLeaseUntil)&&ts(p.dbLeaseObservedAt)<=ts(row.recovery_at),'JOB08_EXIT_TIMELINE_INVALID');
  return {exitEvidenceRef:row.exit_evidence_ref,exitSignatureVerified:true};
}

