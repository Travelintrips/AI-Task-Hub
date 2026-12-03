// Explicit no-effect reconciliation for this existing B005 operation; import performs no I/O.
// ASSUMPTION: the existing Supabase-backed normal claim API is authoritative; no schema or status SQL is introduced.
import {B005_EXTERNAL_ID,initialSourcePlan,initialPhase1Instruction,verifyInitialFailure,internalProducerClient} from './b00105-initial-orchestration.mjs';
import {b005Admission,canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';

export const RECONCILE_SCOPE=Object.freeze({
 projectRef:'xssrfshdrtdfupgqwfdw',batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-05',
 bridgeJobId:'11a51a2c-05f6-4a4f-972a-6b88f19b6e7d',callbackId:'b00105-owner-11a51a2c-05f6-4a4f-972a-6b88f19b6e7d',
 sourceCommit:'44c9620153b81aac73670fc5566b427047e22490',admissionId:'b00105-owner-20261203-pr282',
});
export const RECONCILE_PRIOR=Object.freeze({
 normalClaimReceiptId:'835f5b12-2557-4423-9212-f7109bb40231',normalClaimReceivedAt:'2026-12-03T08:57:03.093858Z',
 normalLeaseUntil:'2026-12-03T09:07:03.093858Z',blockedRunId:'476886c2-7291-4039-942f-7abca3603e60',
 nativeSha256:'457388be940967233c333490a796a1f8d1de4f825b970182ac343c46dba7ef75',
 noEffectVerificationSha256:'0ca9f3e34a40ca0802cd1719cdb76f07e90cf822974cbd21cd3215d2e53b3150',
});
export const ORIGINAL_INSTRUCTION_SHA256='a49a85c41cfd4c01dd4e7d63fe4b0852f0d4616993bb47522334a3afe4d1d082';
export const ORIGINAL_MANIFEST_SHA256='4d61acd0e71a1f712a5378b763a111364f8a5d525515aaa8f96b989450b756ab';
const B4_HASH='997080133586e91ef46620cc7d9922dad51acfde5dbc055fc0ecf0a6097ab769';
const SHA=/^[a-f0-9]{64}$/,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const require=(value,code)=>{if(!value)throw Error('B00105_RECONCILE_'+code);};
const stamp=value=>Date.parse(value);
const sameTime=(a,b)=>Number.isFinite(stamp(a))&&stamp(a)===stamp(b);
const scoped=value=>require(Object.entries(RECONCILE_SCOPE).every(([k,v])=>value?.[k]===v),'EXACT_SCOPE_REQUIRED');
function fresh(value,now){const t=stamp(value);require(Number.isFinite(t)&&t<=now+5000&&now-t<=120000,'FRESH_OBSERVATION_REQUIRED');}
const nativeScope=()=>{const {batchId,jobKey,bridgeJobId,callbackId}=RECONCILE_SCOPE;return {batchId,jobKey,bridgeJobId,callbackId};};

export function validateOriginalReconciliation({plan,original,noEffect,pins,release}){
 const checked=initialSourcePlan(plan);
 require(checked.sourceCommit===RECONCILE_SCOPE.sourceCommit&&checked.admissionId===RECONCILE_SCOPE.admissionId&&checked.manifestSha256===ORIGINAL_MANIFEST_SHA256,'WORKER_PLAN_CHANGED');
 require(pins?.noEffectSha256===RECONCILE_PRIOR.noEffectVerificationSha256&&
  pins?.instructionSha256===ORIGINAL_INSTRUCTION_SHA256&&pins?.manifestSha256===ORIGINAL_MANIFEST_SHA256&&
  SHA.test(pins?.originalStateSha256??'')&&SHA.test(pins?.readbackSha256??'')&&SHA.test(pins?.releaseSha256??''),'INPUT_PINS_REQUIRED');
 require(original?.version===1&&original.planHash===evidenceHash(checked)&&original.registration?.accepted===true&&
  original.registration.task?.id===RECONCILE_SCOPE.bridgeJobId&&original.registration.task.source==='OPENCLAW'&&
  original.registration.task.external_id===B005_EXTERNAL_ID&&original.dispatch?.status==='DELIVERED'&&
  original.normal?.status==='CLAIMED'&&original.normal.phase1Prepared===true&&original.failure===undefined,'ORIGINAL_JOURNAL_CHANGED');
 const old=original.normal.task;
 require(old.id===RECONCILE_SCOPE.bridgeJobId&&old.owner==='gpt02-dev'&&old.status==='RUNNING'&&
  UUID.test(old.lease_token??'')&&sameTime(old.lease_until,RECONCILE_PRIOR.normalLeaseUntil),'ORIGINAL_CLAIM_CHANGED');
 const instruction=initialPhase1Instruction(checked,RECONCILE_SCOPE.bridgeJobId);
 require(canonicalJson(original.normal.phase1Instruction)===canonicalJson(instruction)&&
  original.normal.phase1InstructionHash===evidenceHash(instruction),'ORIGINAL_HANDOFF_CHANGED');
 scoped(noEffect);
 require(noEffect.kind==='B00105_NO_EFFECT_VERIFICATION'&&noEffect.version===1&&
  noEffect.verifier==='cst-dev-independent-source-verifier'&&
  noEffect.disposition==='NOT_CLEAR_NO_CONTROLLED_PROBE_EXECUTION','NO_EFFECT_PROOF_REQUIRED');
 const n=noEffect.findings,d=noEffect.deviceObservation,r=noEffect.registryObservation;
 require(n?.nativeOutcome==='BLOCKED'&&n.nativeCliExitCode===0&&n.successfulToolCount===0&&n.bridgeToolCallCount===0&&
  n.initialFailureArtifactAbsent===true&&n.recoveryArtifactAbsent===true&&n.probeLockAbsent===true&&
  n.originalBlockedNativePreserved===true&&n.originalLaunchLockPreserved===true&&n.confirmationReleaseAndArtifactsAbsent===true&&
  n.validExit75FailureEvidence===false&&n.officialFailureReceiptPresent===false&&n.resultReceiptPresent===false&&n.ackReceiptPresent===false&&
  d?.runId===RECONCILE_PRIOR.blockedRunId&&d.noProbeEffectObserved===true&&
  d.finish?.stdoutSha256===RECONCILE_PRIOR.nativeSha256&&
  r?.currentNormalFenceReceiptId===RECONCILE_PRIOR.normalClaimReceiptId&&r.leaseExpired===true&&
  sameTime(r.leaseUntil,RECONCILE_PRIOR.normalLeaseUntil),'NO_EFFECT_PROOF_CHANGED');
 scoped(release);
 require(release.kind==='B00105_NORMAL_RECONCILIATION_RELEASE'&&release.version===1&&
  release.action==='CLAIM_ONCE_AFTER_NO_EFFECT_AND_EXPIRY'&&/^[a-f0-9]{40}$/.test(release.adapterCommit??'')&&
  release.originalStateSha256===pins.originalStateSha256&&release.noEffectVerificationSha256===pins.noEffectSha256&&
  release.readbackSha256===pins.readbackSha256&&release.originalInstructionSha256===pins.instructionSha256&&
  release.sourceManifestSha256===pins.manifestSha256,'EXPLICIT_ROOT_RELEASE_REQUIRED');
 return {plan:checked,instruction};
}

export function validateFreshReconciliation(readback,release,now){
 scoped(readback);
 require(readback.kind==='B00105_NORMAL_RECONCILIATION_READBACK'&&readback.version===1&&
  readback.verifier==='cst-dev-independent-source-verifier'&&
  readback.priorNoEffectVerificationSha256===RECONCILE_PRIOR.noEffectVerificationSha256,'READBACK_REQUIRED');
 const d=readback.deviceObservation,r=readback.registryObservation;
 fresh(d?.observedAt,now);fresh(r?.observedAt,now);fresh(release.releasedAt,now);
 require(stamp(release.releasedAt)>=Math.max(stamp(d.observedAt),stamp(r.observedAt)),'RELEASE_PRECEDES_OBSERVATION');
 require(d.priorNativeSha256===RECONCILE_PRIOR.nativeSha256&&d.originalBlockedNativePreserved===true&&
  d.originalLaunchLockPreserved===true&&d.attempt1Absent===true&&d.attempt2Absent===true&&d.probeLockAbsent===true&&
  d.confirmationArtifactsAbsent===true,'DEVICE_NO_EFFECT_REQUIRED');
 require(r.bridgeId===RECONCILE_SCOPE.bridgeJobId&&r.source==='OPENCLAW'&&r.externalId===B005_EXTERNAL_ID&&
  r.bridgeStatus==='RUNNING'&&r.owner==='gpt02-dev'&&r.batchStatus==='PENDING'&&r.outboxStatus==='DELIVERED'&&
  r.bridgeCallbackId===RECONCILE_SCOPE.callbackId&&r.callbackId===null&&r.evidenceCount===0&&r.resultPresent===false&&
  r.originalClaimFenceMatches===true&&r.currentNormalFenceReceiptId===RECONCILE_PRIOR.normalClaimReceiptId&&
  r.leaseExpired===true&&sameTime(r.leaseUntil,RECONCILE_PRIOR.normalLeaseUntil)&&
  stamp(r.observedAt)>=stamp(r.leaseUntil)&&stamp(r.leaseUntil)<=now,'EXPIRED_ORIGINAL_FENCE_REQUIRED');
 require(Array.isArray(r.events)&&r.events.length===2&&r.events.filter(e=>e.kind==='JOB_CREATED'&&e.sender==='OPENCLAW').length===1&&
  r.events.filter(e=>e.kind==='JOB_CLAIMED'&&e.sender==='gpt02-dev'&&e.id===RECONCILE_PRIOR.normalClaimReceiptId&&
   sameTime(e.receivedAt,RECONCILE_PRIOR.normalClaimReceivedAt)).length===1,'UNCHANGED_RECEIPT_HISTORY_REQUIRED');
 require(r.b004?.status==='PASS'&&r.b004.evidenceCount===8&&r.b004.evidenceSha256===B4_HASH,'B004_HISTORY_CHANGED');
}

export function createNoEffectReconciliation(options){
 const {env,original,noEffect,pins,release,readback,readJournal,writeJournal,now=Date.now}=options;
 const {plan,instruction}=validateOriginalReconciliation({...options});
 const allowed=()=>require(env.AI_TASK_DEV_B00105_INITIAL_EXECUTE==='true'&&b005Admission(env)===RECONCILE_SCOPE.admissionId,'EXECUTION_DISABLED');
 allowed();require(typeof readJournal==='function'&&typeof writeJournal==='function','PRIVATE_JOURNAL_REQUIRED');
 const request=options.request??internalProducerClient(env);
 const bindingHash=evidenceHash({scope:RECONCILE_SCOPE,planHash:evidenceHash(plan),pins});
 let busy=false;
 async function stage(action){
  require(!busy,'COORDINATOR_BUSY');busy=true;
  try{
   allowed();let j=await readJournal();
   if(j!==undefined)require(j&&typeof j==='object'&&!Array.isArray(j)&&j.version===1&&j.kind==='B00105_NORMAL_RECONCILIATION_STATE'&&j.bindingHash===bindingHash,'JOURNAL_BINDING_CHANGED');
   else j={kind:'B00105_NORMAL_RECONCILIATION_STATE',version:1,bindingHash,prior:{...RECONCILE_PRIOR},inputPins:{...pins}};
   return await action(j,()=>writeJournal(structuredClone(j)));
  }finally{busy=false;}
 }
 function safeClaim(j){
  require(j.normal?.status==='CLAIMED'&&j.handoff&&j.handoffSha256===evidenceHash(canonicalJson(j.handoff)+'\n'),'DURABLE_HANDOFF_REQUIRED');
  require(j.normal.task.lease_until===j.handoff.coordinatorConfirmation.normalLeaseUntil,'HANDOFF_LEASE_CHANGED');
  return {stage:'RECONCILED_NORMAL_LEASE_HELD',...RECONCILE_SCOPE,normalLeaseUntil:j.normal.task.lease_until,
   priorNormalClaimReceiptId:RECONCILE_PRIOR.normalClaimReceiptId,handoffSha256:j.handoffSha256,handoff:structuredClone(j.handoff)};
 }
 return {
  claim:()=>stage(async(j,save)=>{
   require(!j.failure,'FAILURE_ALREADY_STARTED');
   if(j.normal){
    require(j.normal.status==='CLAIMED','CLAIM_UNCERTAIN_RECONCILE');
    require(stamp(j.normal.task.lease_until)-now()>=450000,'INITIAL_WINDOW_EXPIRED');
    return {...safeClaim(j),alreadyClaimed:true};
   }
   validateFreshReconciliation(readback,release,now());
   j.normal={status:'CLAIM_REQUESTED',requestedAt:new Date(now()).toISOString()};await save();
   const result=await request('POST','/api/bridge/jobs/'+RECONCILE_SCOPE.bridgeJobId+'/claim',{owner:'gpt02-dev',leaseSeconds:600});
   const task=result?.task,observedAt=new Date(now()).toISOString();
   require(result?.accepted===true&&task?.id===RECONCILE_SCOPE.bridgeJobId&&task.owner==='gpt02-dev'&&task.status==='RUNNING'&&
    UUID.test(task.lease_token??'')&&task.lease_token!==original.normal.task.lease_token&&
    stamp(task.lease_until)-now()>=450000&&stamp(task.lease_until)-now()<=610000,'NEW_CLAIM_RECEIPT_INVALID');
   j.normal={status:'CLAIMED',task:structuredClone(task),responseObservedAt:observedAt};
   j.handoff={kind:'B00105_RECONCILED_INITIAL_HANDOFF',version:1,...RECONCILE_SCOPE,prior:{...RECONCILE_PRIOR},
    originalInstructionSha256:ORIGINAL_INSTRUCTION_SHA256,sourceManifestSha256:ORIGINAL_MANIFEST_SHA256,
    coordinatorConfirmation:{confirmed:true,observedAt,source:'OFFICIAL_NORMAL_CLAIM_RESPONSE',accepted:true,
     bridgeStatus:'RUNNING',normalOwner:'gpt02-dev',normalLeaseUntil:task.lease_until,normalLeaseSeconds:600,
     priorNormalLeaseExpired:true,firstProbeInvocationStillPending:true},instruction:structuredClone(instruction)};
   j.handoffSha256=evidenceHash(canonicalJson(j.handoff)+'\n');await save();
   return safeClaim(j);
  }),
  reportFailure:({workerRun,observedEvidence})=>stage(async(j,save)=>{
   require(j.normal?.status==='CLAIMED','CURRENT_NORMAL_CLAIM_REQUIRED');safeClaim(j);
   const verified=verifyInitialFailure(plan,nativeScope(),workerRun,observedEvidence);
   require(verified.workerRun.runId!==RECONCILE_PRIOR.blockedRunId,'BLOCKED_RUN_IS_NOT_FAILURE');
   const inputHash=evidenceHash({workerRun:verified.workerRun,reason:verified.reason,evidenceSha256:verified.report.evidenceFile.sha256});
   if(j.failure)require(j.failure.inputHash===inputHash,'CHANGED_FAILURE_REJECTED');
   if(!j.failure?.receiptId){
    require(!j.failure,'FAILURE_UNCERTAIN_RECONCILE');
    require(stamp(j.normal.task.lease_until)>now(),'CURRENT_NORMAL_LEASE_EXPIRED');
    j.failure={status:'FAIL_REQUESTED',inputHash,runId:verified.workerRun.runId};await save();
    const result=await request('POST','/api/bridge/jobs/'+RECONCILE_SCOPE.bridgeJobId+'/fail',{
     eventId:'b00105-worker-failed:'+verified.workerRun.runId,owner:'gpt02-dev',leaseToken:j.normal.task.lease_token,reason:verified.reason});
    require(result?.accepted===true&&result.duplicate!==true&&result.status==='FAILED'&&UUID.test(result.receiptId??''),'FAILURE_RECEIPT_RECONCILE');
    j.failure.status='FAILED';j.failure.receiptId=result.receiptId;await save();
   }
   return {stage:'RECONCILED_FAILED_RECORDED',...RECONCILE_SCOPE,runId:verified.workerRun.runId,normalLeaseUntil:j.normal.task.lease_until,
    recoveryRequiresNaturalExpiry:true,priorBlockedRunId:RECONCILE_PRIOR.blockedRunId,
    ownerCheckpointInput:{bridgeJobId:RECONCILE_SCOPE.bridgeJobId,callbackId:RECONCILE_SCOPE.callbackId,
     failureReceiptId:j.failure.receiptId,workerRun:verified.workerRun}};
  }),
 };
}
