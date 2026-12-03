// Source-only B005 proposal. Importing/running this module performs no I/O.
// Existing CST-DEV public/ai_task_bridge schema is reused; no schema or role changes.
import { createHash } from 'node:crypto';
import {
  B005_BATCH, B005_JOB, B005_NORMAL, B005_SCENARIO, B005_SOURCE, B005_EVIDENCE,
  b005Admission, b005Command, parseB005Failure, b005FailureReason, canonicalJson, evidenceHash,
} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA = /^[a-f0-9]{64}$/, COMMIT = /^[a-f0-9]{40}$/;
const fail = code => { throw Error(code); };
export const B005_INTERNAL_BASE = 'http://127.0.0.1:18181';
export const B005_EXTERNAL_ID = 'batch:' + B005_BATCH + ':job:' + B005_JOB;
export const B005_ENQUEUE_SQL = "SELECT public.autonomous_batch_enqueue_verified_successor('" + B005_BATCH + "'::uuid,'B001-04','B001-05') AS enqueued;";
export const B005_SOURCE_FILES = Object.freeze([
  'scripts/dev/b00105-controlled-recovery-probe.mjs',
  'scripts/dev/batch-failed-recovery-consumer.mjs',
  'scripts/dev/batch-partial-recovery-consumer.mjs',
  'artifacts/api-server/src/lib/b00105-failed-recovery.mjs',
  'artifacts/api-server/src/lib/b00104-worker-evidence.mjs',
]);
const prefix = '/api/bridge/dev/batches/' + B005_BATCH + '/jobs/' + B005_JOB;
const queuePath = '/api/bridge/dev/openclaw-batch-queue?batchId=' + B005_BATCH;

// Caller must obtain these exact bytes from git show <reviewed full commit>:<path>.
// This digest binds bytes; it does not claim that a review/activation was approved.
export function buildInitialSourceManifest(sourceCommit, files) {
  if (!COMMIT.test(sourceCommit ?? '') || !files || Object.keys(files).sort().join('\n') !== [...B005_SOURCE_FILES].sort().join('\n')) fail('B00105_SOURCE_FILES_REQUIRED');
  return {kind:'B00105_SOURCE_MANIFEST',sourceCommit,files:B005_SOURCE_FILES.map(path => {
    const bytes = Buffer.from(files[path]);
    return {path,gitBlob:createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex'),
      sha256:createHash('sha256').update(bytes).digest('hex')};
  })};
}
export function initialSourcePlan({sourceCommit,node,admissionId,manifest} = {}) {
  if (!COMMIT.test(sourceCommit ?? '') || !/^[a-z0-9][a-z0-9._:-]{2,119}$/i.test(admissionId ?? '') ||
      manifest?.kind !== 'B00105_SOURCE_MANIFEST' || manifest.sourceCommit !== sourceCommit ||
      !Array.isArray(manifest.files) || manifest.files.length !== B005_SOURCE_FILES.length ||
      manifest.files.some((item,i) => item.path !== B005_SOURCE_FILES[i] || !COMMIT.test(item.gitBlob ?? '') || !SHA.test(item.sha256 ?? '') ||
        Object.keys(item).some(k => !['path','gitBlob','sha256'].includes(k))) ||
      Object.keys(manifest).some(k => !['kind','sourceCommit','files'].includes(k))) fail('B00105_APPROVED_SOURCE_PLAN_REQUIRED');
  b005Command({sourceCommit,node,operationId:'00000000-0000-4000-8000-000000000005'});
  return {kind:'B00105_INITIAL_SOURCE_PLAN',sourceCommit,node,admissionId,sourceRoot:B005_SOURCE + sourceCommit,
    manifest:structuredClone(manifest),manifestPath:B005_SOURCE + sourceCommit + '\\source-manifest.json',
    manifestSha256:evidenceHash(canonicalJson(manifest) + '\n')};
}
function scopeFor(bridgeJobId) {
  if (!UUID.test(bridgeJobId ?? '')) fail('B00105_REGISTERED_BRIDGE_REQUIRED');
  return {batchId:B005_BATCH,jobKey:B005_JOB,bridgeJobId,callbackId:'b00105-owner-' + bridgeJobId};
}
export function initialPhase1Instruction(plan, bridgeJobId) {
  const checked = initialSourcePlan(plan), scope = scopeFor(bridgeJobId);
  const command = b005Command({sourceCommit:checked.sourceCommit,node:checked.node,operationId:bridgeJobId});
  return {kind:'B00105_INITIAL_PLAN',...scope,admissionId:checked.admissionId,sourcePlan:checked,command,commandHash:evidenceHash(command),
    openClaw:{agent:'gpt02-dev',sessionKey:'batch-' + B005_BATCH + '-' + B005_JOB + '-initial',timeoutSeconds:420},
    resultContract:{kind:'B00105_FAILED_CHECKPOINT',outcome:'FAILED',scenarioId:B005_SCENARIO,...scope,operationId:bridgeJobId,
      sourceCommit:checked.sourceCommit,command,commandHash:evidenceHash(command),
      completedStep:'Replace with measured facts, maximum 500 characters.',
      remainingStep:'After the official failure checkpoint and genuine old-lease expiry, recover the same operation under a distinct recovery lease.',
      failure:{classification:'TRANSIENT',code:'CONTROLLED_TRANSIENT_EXIT75',exitCode:75},
      evidenceFile:{path:B005_EVIDENCE + bridgeJobId + '.attempt1.json',sha256:'REPLACE_WITH_ACTUAL_FILE_SHA256'},
      evidence:['Replace with 1 to 5 actual evidence references, each at most 240 characters.']},
    instructions:[
      'Run only after the coordinator confirms the original normal lease is live. Desktop Commander launches OpenClaw; use native read/exec inside the existing gpt02-dev agent. Do not invent run/session IDs.',
      'Read sourcePlan.manifestPath, verify its exact byte SHA256 against manifestSha256, source commit and every listed file Git blob/SHA256. Do not fetch or substitute source.',
      'Before executing, confirm operation attempt1, attempt2 and lock files do not exist. Any existing file is a reconciliation condition; never invoke the probe again during phase1.',
      'Invoke command.executable with command.args once, in command.cwd. Capture the actual native process exit code. The admitted controlled QA outcome is exit75, attempt1, cached=false, effectPerformed=false.',
      'Read the actual immutable attempt1 JSON and hash its bytes. Confirm scenario, operation, source, command hash, attempt1, TRANSIENT classification and exit75; attempt2 must remain absent.',
      'Return one JSON matching resultContract with measured facts only. Non-75 exit, existing history, missing/changed source or evidence means BLOCKED, not this controlled failure proof. Never rerun the probe to improve output.',
      'Stop after this failure. Do not access credentials, producer APIs, database, dispatch, claim, result or ACK; do not change settings, reset files/locks, use PROD or run another batch job. Coordinator retains the private lease on VPS.',
    ]};
}
export function verifyInitialFailure(plan, scope, workerRun, observedEvidence) {
  const parsed = parseB005Failure(workerRun, scope), report = parsed.report;
  if (canonicalJson(scope) !== canonicalJson(scopeFor(scope.bridgeJobId)) || report.sourceCommit !== plan.sourceCommit ||
      canonicalJson(report.command) !== canonicalJson(b005Command({sourceCommit:plan.sourceCommit,node:plan.node,operationId:scope.bridgeJobId}))) fail('B00105_INITIAL_SOURCE_MISMATCH');
  if (observedEvidence?.path !== report.evidenceFile.path || typeof observedEvidence.bytes !== 'string' ||
      observedEvidence.bytes.length > 32768 || observedEvidence.exitCode !== 75 ||
      observedEvidence.secondAttemptAbsent !== true || evidenceHash(observedEvidence.bytes) !== report.evidenceFile.sha256) fail('B00105_OBSERVED_FAILURE_REQUIRED');
  let artifact;
  try { artifact = JSON.parse(observedEvidence.bytes); } catch { fail('B00105_OBSERVED_FAILURE_REQUIRED'); }
  if (artifact?.kind !== 'B00105_CONTROLLED_FAILURE' || artifact.scenarioId !== B005_SCENARIO ||
      artifact.operationId !== scope.bridgeJobId || artifact.sourceCommit !== plan.sourceCommit ||
      canonicalJson(artifact.command) !== canonicalJson(report.command) || artifact.commandHash !== report.commandHash ||
      artifact.attempt !== 1 || artifact.classification !== 'TRANSIENT' || artifact.code !== 'CONTROLLED_TRANSIENT_EXIT75' ||
      artifact.exitCode !== 75 || !Number.isFinite(Date.parse(artifact.recordedAt))) fail('B00105_OBSERVED_FAILURE_REQUIRED');
  // The coordinator independently retrieves bytes/exit evidence from the real native run.
  // Projection and hashes are correlation checks, not authentication of a worker by themselves.
  return {...parsed,reason:b005FailureReason(parsed.workerRun,scope)};
}
function admission(env, plan) {
  const id = b005Admission(env);
  if (!id || env.AI_TASK_DEV_B00105_INITIAL_EXECUTE !== 'true' || (plan && id !== plan.admissionId)) fail('B00105_INITIAL_EXECUTION_DISABLED');
}
export function internalProducerClient(env, {fetchImpl = fetch} = {}) {
  admission(env);
  const token = env.AI_TASK_BRIDGE_TOKEN;
  if (typeof token !== 'string' || token.length < 32) fail('B00105_PRODUCER_NOT_CONFIGURED');
  return async (method,path,body) => {
    const workerPath = /^\/api\/bridge\/jobs\/([a-f0-9-]+)\/(claim|fail)$/.exec(path);
    const allowed = (method === 'POST' && (path === '/api/bridge/jobs' || path === prefix + '/dispatch-claim' ||
      path === prefix + '/dispatch-confirm' || (workerPath && UUID.test(workerPath[1])))) || (method === 'GET' && path === queuePath);
    if (!allowed) fail('B00105_INTERNAL_PRODUCER_PATH_DENIED');
    let response;
    try {
      response = await fetchImpl(B005_INTERNAL_BASE + path,{method,redirect:'manual',
        headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
        ...(body === undefined ? {} : {body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
    } catch { fail('B00105_DELIVERY_UNCERTAIN_RECONCILE'); }
    if (!response.ok) fail('B00105_PRODUCER_HTTP_' + response.status);
    let text;
    try { text = await response.text(); } catch { fail('B00105_DELIVERY_UNCERTAIN_RECONCILE'); }
    if (text.length > 131072) fail('B00105_PRODUCER_RESPONSE_INVALID');
    try { return JSON.parse(text); } catch { fail('B00105_PRODUCER_RESPONSE_INVALID'); }
  };
}

// One coordinator, separate explicit stages. State adapter must be atomic, private,
// durable before returning and protected by a VPS single-writer lock (see runbook).
// No DB adapter, Owner JWT, OpenClaw subprocess, recovery token or ACK is loaded here.
export function createInitialOrchestration({env,plan,request,readPrivateState,writePrivateState,now = Date.now}) {
  plan = initialSourcePlan(plan); admission(env,plan);
  if (typeof readPrivateState !== 'function' || typeof writePrivateState !== 'function') fail('B00105_PRIVATE_STATE_REQUIRED');
  request ??= internalProducerClient(env);
  const planHash = evidenceHash(plan);
  let busy = false;
  async function stage(action) {
    if (busy) fail('B00105_COORDINATOR_BUSY');
    busy = true;
    try {
      admission(env,plan);
      const state = await readPrivateState() ?? {version:1,planHash};
      if (state.version !== 1 || state.planHash !== planHash) fail('B00105_PRIVATE_STATE_PLAN_MISMATCH');
      const save = () => writePrivateState(structuredClone(state));
      return await action(state,save);
    } finally { busy = false; }
  }
  function registered(state) {
    if (!state.registration) fail('B00105_REGISTRATION_REQUIRED');
    return scopeFor(state.registration.task.id);
  }
  const summary = scope => ({kind:'B00105_INITIAL_PLAN',...scope,sourceCommit:plan.sourceCommit,admissionId:plan.admissionId});
  async function verifyQueue(scope) {
    const data = await request('GET',queuePath);
    const matches = data?.jobs?.filter(job => job.external_id === B005_EXTERNAL_ID);
    if (!Array.isArray(matches) || matches.length !== 1 || matches[0].id !== scope.bridgeJobId ||
        !['QUEUED','WAITING_FOR_WORKER'].includes(matches[0].status)) fail('B00105_NORMAL_QUEUE_NOT_READY');
  }
  return {
    register: () => stage(async (state,save) => {
      if (!state.registration) {
        // This one call is server-idempotent by the same source + exact stable key.
        state.registrationRequested = true; await save();
        const response = await request('POST','/api/bridge/jobs',{source:'OPENCLAW',externalId:B005_EXTERNAL_ID,
          idempotencyKey:B005_EXTERNAL_ID,title:'Auto Recovery FAILED'});
        if (response?.accepted !== true || !UUID.test(response.task?.id ?? '') || response.task.source !== 'OPENCLAW' ||
            response.task.external_id !== B005_EXTERNAL_ID || response.task.status !== 'QUEUED' || typeof response.created !== 'boolean' ||
            Object.keys(response).some(k => !['accepted','created','task'].includes(k)) ||
            Object.keys(response.task).some(k => !['id','source','external_id','status','created_at'].includes(k))) fail('B00105_REGISTRATION_RECEIPT_INVALID');
        state.registration = structuredClone(response); await save();
      }
      return {stage:'REGISTERED',registrationReceipt:structuredClone(state.registration),plan:summary(registered(state))};
    }),
    dispatch: ownerLink => stage(async (state,save) => {
      const scope = registered(state);
      if (ownerLink?.status !== 'PENDING' || ownerLink.batchId !== B005_BATCH || ownerLink.jobKey !== B005_JOB ||
          ownerLink.bridgeJobId !== scope.bridgeJobId || ownerLink.callbackId !== scope.callbackId) fail('B00105_OWNER_LINK_READBACK_REQUIRED');
      if (state.dispatch?.status !== 'DELIVERED') {
        if (state.dispatch) fail('B00105_DISPATCH_UNCERTAIN_RECONCILE');
        // Existing guarded SQL enqueue is a separate approved managed-DB action.
        // dispatch-claim fails if there is no real eligible outbox row.
        state.dispatch = {status:'CLAIM_REQUESTED'}; await save();
        const claimed = await request('POST',prefix + '/dispatch-claim',{leaseSeconds:180});
        if (claimed?.batchId !== B005_BATCH || claimed.jobKey !== B005_JOB || !UUID.test(claimed.leaseToken ?? '')) fail('B00105_DISPATCH_RECEIPT_INVALID');
        state.dispatch = {status:'CONFIRM_REQUESTED',leaseToken:claimed.leaseToken}; await save();
        const confirmed = await request('POST',prefix + '/dispatch-confirm',{leaseToken:claimed.leaseToken});
        if (confirmed?.confirmed !== true || confirmed.batchId !== B005_BATCH || confirmed.jobKey !== B005_JOB) fail('B00105_DISPATCH_RECEIPT_INVALID');
        state.dispatch.status = 'DELIVERED'; await save();
      }
      await verifyQueue(scope);
      return {stage:'DISPATCH_DELIVERED',plan:summary(scope)};
    }),
    claim: () => stage(async (state,save) => {
      const scope = registered(state);
      if (state.dispatch?.status !== 'DELIVERED') fail('B00105_DISPATCH_REQUIRED');
      if (state.normal?.status === 'CLAIM_REQUESTED') fail('B00105_NORMAL_CLAIM_UNCERTAIN_RECONCILE');
      if (!state.normal) {
        await verifyQueue(scope);
        state.normal = {status:'CLAIM_REQUESTED'}; await save();
        const result = await request('POST','/api/bridge/jobs/' + scope.bridgeJobId + '/claim',{owner:B005_NORMAL,leaseSeconds:600});
        const task = result?.task;
        if (result?.accepted !== true || task?.id !== scope.bridgeJobId || task.owner !== B005_NORMAL || task.status !== 'RUNNING' ||
            !UUID.test(task.lease_token ?? '') || !Number.isFinite(Date.parse(task.lease_until)) ||
            Date.parse(task.lease_until) - now() < 450000) fail('B00105_NORMAL_CLAIM_RECEIPT_INVALID');
        state.normal = {status:'CLAIMED',task:structuredClone(task)}; await save();
      }
      if (state.failure || Date.parse(state.normal.task.lease_until) - now() < 450000) fail('B00105_INITIAL_TURN_NOT_READY');
      const instruction = initialPhase1Instruction(plan,scope.bridgeJobId), instructionHash = evidenceHash(instruction);
      const original = () => ({stage:'NORMAL_LEASE_HELD',plan:summary(scope),leaseUntil:state.normal.task.lease_until,
        phase1:structuredClone(state.normal.phase1Instruction)});
      if (state.normal.phase1Prepared) {
        if (!state.normal.phase1Instruction || state.normal.phase1InstructionHash !== instructionHash ||
            evidenceHash(state.normal.phase1Instruction) !== instructionHash ||
            canonicalJson(state.normal.phase1Instruction) !== canonicalJson(instruction)) fail('B00105_PHASE1_HANDOFF_RECONCILE');
        return {stage:'NORMAL_LEASE_ALREADY_HELD',plan:summary(scope),leaseUntil:state.normal.task.lease_until,
          phase1AlreadyPrepared:true,phase1Materialization:original()};
      }
      if (state.normal.phase1Instruction !== undefined || state.normal.phase1InstructionHash !== undefined) fail('B00105_PHASE1_HANDOFF_RECONCILE');
      // Commit the exact non-secret handoff with its prepared marker, before any adapter artifact writes.
      state.normal.phase1Instruction = instruction; state.normal.phase1InstructionHash = instructionHash;
      state.normal.phase1Prepared = true; await save();
      return original();
    }),
    reportFailure: ({workerRun,observedEvidence}) => stage(async (state,save) => {
      const scope = registered(state);
      if (state.normal?.status !== 'CLAIMED') fail('B00105_NORMAL_CLAIM_REQUIRED');
      const verified = verifyInitialFailure(plan,scope,workerRun,observedEvidence);
      const inputHash = evidenceHash({native:verified.workerRun,reason:verified.reason,evidenceSha256:verified.report.evidenceFile.sha256});
      if (state.failure && state.failure.inputHash !== inputHash) fail('B00105_CHANGED_FAILURE_REJECTED');
      if (!state.failure?.receiptId) {
        if (state.failure) fail('B00105_FAILURE_DELIVERY_UNCERTAIN_RECONCILE');
        if (Date.parse(state.normal.task.lease_until) <= now()) fail('B00105_NORMAL_LEASE_EXPIRED');
        state.failure = {inputHash,status:'FAIL_REQUESTED',runId:verified.workerRun.runId}; await save();
        const response = await request('POST','/api/bridge/jobs/' + scope.bridgeJobId + '/fail',{
          eventId:'b00105-worker-failed:' + verified.workerRun.runId,owner:B005_NORMAL,
          leaseToken:state.normal.task.lease_token,reason:verified.reason});
        // An unexpected duplicate needs actual event/payload reconciliation: the
        // existing generic /fail replay path does not compare the reason payload.
        if (response?.accepted !== true || response.duplicate === true || response.status !== 'FAILED' ||
            !UUID.test(response.receiptId ?? '')) fail('B00105_FAILURE_RECEIPT_RECONCILE');
        state.failure.receiptId = response.receiptId; state.failure.status = 'FAILED'; await save();
      }
      return {stage:'FAILED_RECORDED',plan:summary(scope),runId:verified.workerRun.runId,
        normalLeaseUntil:state.normal.task.lease_until,recoveryRequiresNaturalExpiry:true,
        ownerCheckpointInput:{bridgeJobId:scope.bridgeJobId,callbackId:scope.callbackId,
          failureReceiptId:state.failure.receiptId,workerRun:verified.workerRun}};
    }),
  };
}
