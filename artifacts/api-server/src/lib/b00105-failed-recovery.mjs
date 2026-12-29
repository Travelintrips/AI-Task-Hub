import { canonicalJson,evidenceHash,projectNativeWorkerRun } from './b00104-worker-evidence.mjs';
export { canonicalJson,evidenceHash };
export const B005_BATCH='cca69bba-0582-474b-aec8-1c478afbf09e',B005_JOB='B001-05';
export const B005_NORMAL='gpt02-dev',B005_RECOVERY='gpt02-dev-recovery';
export const B005_SCENARIO='B00105_TRANSIENT_EXIT75_V1';
export const B005_EVIDENCE='C:\\Users\\user\\AppData\\Local\\AI-Core\\b00105-evidence\\';
export const B005_SOURCE='C:\\Users\\user\\AppData\\Local\\AI-Core\\b00105-source\\';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA=/^[a-f0-9]{64}$/,COMMIT=/^[a-f0-9]{40}$/;
const text=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&v.trim()===v;
const fail=code=>{throw Error(code);};
export const isB005=(batchId,jobKey)=>batchId===B005_BATCH&&jobKey===B005_JOB;
export function b005Admission(env) {
 const id=env.AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID;
 return env.NODE_ENV==='development'&&env.APP_ENV!=='production'&&
  env.AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED==='true'&&env.AI_TASK_DEV_BATCH_RECOVERY_ENABLED==='true'&&
  env.AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID===B005_BATCH&&env.AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID===B005_RECOVERY&&
  typeof id==='string'&&/^[a-z0-9][a-z0-9._:-]{2,119}$/i.test(id)?id:null;
}
function scopeOf(value,scope) {
 if(!isB005(value?.batchId,value?.jobKey)||value.batchId!==scope.batchId||value.jobKey!==scope.jobKey||
  !UUID.test(value.bridgeJobId??'')||value.bridgeJobId!==scope.bridgeJobId||
  !text(value.callbackId,180)||value.callbackId!==scope.callbackId)fail('B00105_CORRELATION_MISMATCH');
}
export function b005Native(value) {
 try{return projectNativeWorkerRun(value);}catch{fail('B00105_NATIVE_RECEIPT_REQUIRED');}
}
function payloadOf(run){try{return JSON.parse(run.result.payloads[0].text);}catch{fail('B00105_STRUCTURED_OUTCOME_REQUIRED');}}
function file(value,path) {
 if(value?.path!==path||!SHA.test(value?.sha256??'')||Object.keys(value).some(k=>!['path','sha256'].includes(k)))fail('B00105_FILE_EVIDENCE_REQUIRED');
 return {path:value.path,sha256:value.sha256};
}
export function b005Command({sourceCommit,operationId,node}) {
 if(!COMMIT.test(sourceCommit??'')||!UUID.test(operationId??'')||!text(node,260)||!/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(node))fail('B00105_APPROVED_COMMAND_REQUIRED');
 return {executable:node,args:['scripts/dev/b00105-controlled-recovery-probe.mjs',operationId,sourceCommit],cwd:B005_SOURCE+sourceCommit};
}
export function parseB005Failure(value,scope) {
 const workerRun=b005Native(value),report=payloadOf(workerRun);scopeOf(report,scope);
 if(report.kind!=='B00105_FAILED_CHECKPOINT'||report.outcome!=='FAILED'||report.scenarioId!==B005_SCENARIO||
  report.operationId!==scope.bridgeJobId||!COMMIT.test(report.sourceCommit??'')||
  !text(report.completedStep,500)||!text(report.remainingStep,500)||report.failure?.classification!=='TRANSIENT'||
  report.failure?.code!=='CONTROLLED_TRANSIENT_EXIT75'||report.failure?.exitCode!==75||
  !Array.isArray(report.evidence)||report.evidence.length<1||report.evidence.length>5||report.evidence.some(x=>!text(x,240)))fail('B00105_REAL_TRANSIENT_FAILURE_REQUIRED');
 const command=b005Command({sourceCommit:report.sourceCommit,operationId:report.operationId,node:report.command?.executable});
 if(canonicalJson(report.command)!==canonicalJson(command)||report.commandHash!==evidenceHash(command))fail('B00105_SAME_COMMAND_REQUIRED');
 file(report.evidenceFile,B005_EVIDENCE+scope.bridgeJobId+'.attempt1.json');
 const allowed=['kind','outcome','scenarioId','batchId','jobKey','bridgeJobId','callbackId','operationId','sourceCommit','completedStep','remainingStep','command','commandHash','failure','evidenceFile','evidence'];
 if(Object.keys(report).some(k=>!allowed.includes(k))||Object.keys(report.failure).some(k=>!['classification','code','exitCode'].includes(k)))fail('B00105_UNEXPECTED_FAILURE_FIELDS');
 return {workerRun,report};
}
export function b005FailureReason(value,scope) {
 const {workerRun,report}=parseB005Failure(value,scope);
 return JSON.stringify({kind:'B00105_WORKER_FAILURE',runId:workerRun.runId,scenarioId:B005_SCENARIO,operationId:report.operationId,
  sourceCommit:report.sourceCommit,commandHash:report.commandHash,nativeReceiptHash:evidenceHash(workerRun),
  evidenceSha256:report.evidenceFile.sha256,classification:'TRANSIENT',exitCode:75});
}
export const b005InputHash=(workerRun,scope,failureReceiptId)=>evidenceHash({workerRun,scope,failureReceiptId});
export function makeB005Proof({workerRun,scope,admissionId,normalClaim,failureReceipt,previousCheckpoint,recordedAt}) {
 const parsed=parseB005Failure(workerRun,scope);
 if(!text(admissionId,120)||!UUID.test(normalClaim?.id??'')||normalClaim?.owner!==B005_NORMAL||
  !UUID.test(failureReceipt?.id??'')||failureReceipt?.owner!==B005_NORMAL||
  failureReceipt?.eventId!=='b00105-worker-failed:'+parsed.workerRun.runId||
  ![recordedAt,normalClaim?.receivedAt,failureReceipt?.receivedAt].every(x=>Number.isFinite(Date.parse(x))))fail('B00105_FAILURE_RECEIPT_REQUIRED');
 const proof={kind:'B00105_FAILURE_PROOF',version:1,...scope,admissionId,workerRun:parsed.workerRun,normalClaim,failureReceipt,
  previousCheckpoint:typeof previousCheckpoint==='string'?previousCheckpoint:null,recordedAt,
  inputHash:b005InputHash(parsed.workerRun,scope,failureReceipt.id)};
 return {...proof,failureProofHash:evidenceHash(proof)};
}
export function readB005Proof(evidence,scope,admissionId) {
 if(!Array.isArray(evidence))fail('B00105_FAILURE_PROOF_REQUIRED');
 const found=evidence.flatMap(x=>{try{const p=JSON.parse(x);return p?.kind==='B00105_FAILURE_PROOF'?[p]:[];}catch{return [];}});
 if(found.length!==1)fail('B00105_FAILURE_PROOF_REQUIRED');
 const p=found[0],{failureProofHash,...unsigned}=p;scopeOf(p,scope);
 if(p.version!==1||p.admissionId!==admissionId||!SHA.test(failureProofHash??'')||evidenceHash(unsigned)!==failureProofHash)fail('B00105_FAILURE_PROOF_INVALID');
 const rebuilt=makeB005Proof({...p,scope});
 if(rebuilt.failureProofHash!==failureProofHash)fail('B00105_FAILURE_PROOF_INVALID');
 return {...p,report:parseB005Failure(p.workerRun,scope).report};
}
function functionalFields(result,proof) {
 if(result?.kind!=='B00105_FUNCTIONAL_RESULT'||result.outcome!=='PASS'||result.scenarioId!==B005_SCENARIO||
  result.failureProofHash!==proof.failureProofHash||result.operationId!==proof.bridgeJobId||
  result.sourceCommit!==proof.report.sourceCommit||result.commandHash!==proof.report.commandHash||
  !text(result.completedStep,300)||result.checks?.classification!=='TRANSIENT'||result.checks?.failedExitCode!==75||
  result.checks?.recoveredExitCode!==0||result.checks?.attempts!==2||result.checks?.evidencePreserved!==true||
  result.checks?.firstFailureSha256!==proof.report.evidenceFile.sha256)fail('B00105_FUNCTIONAL_EVIDENCE_REQUIRED');
 file(result.evidenceFile,B005_EVIDENCE+proof.bridgeJobId+'.attempt2.json');
}
export function parseB005Recovered(value,scope,proof) {
 const workerRun=b005Native(value),result=payloadOf(workerRun);scopeOf(result,scope);functionalFields(result,proof);
 if(workerRun.runId===proof.workerRun.runId)fail('B00105_DISTINCT_RECOVERY_RUN_REQUIRED');
 return {workerRun,result};
}
export function buildB005Summary({workerRun,result,proof,nativeReceiptFile}) {
 const r=workerRun.result.meta.agentMeta.terminalReceipt;
 const summary=JSON.stringify({kind:'B00105_FUNCTIONAL_RESULT',outcome:'PASS',scenarioId:B005_SCENARIO,workerId:B005_RECOVERY,
  runId:workerRun.runId,sessionId:r.sessionId,terminalReceiptHash:evidenceHash(r),failureProofHash:proof.failureProofHash,
  operationId:result.operationId,sourceCommit:result.sourceCommit,commandHash:result.commandHash,completedStep:result.completedStep,
  checks:result.checks,evidenceFile:result.evidenceFile,nativeReceiptFile});
 validateB005Summary(summary,proof);return summary;
}
export function validateB005Summary(summary,proof) {
 let r;try{r=JSON.parse(summary);}catch{fail('B00105_FUNCTIONAL_EVIDENCE_REQUIRED');}
 functionalFields(r,proof);
 if(typeof summary!=='string'||summary.length>2000||r.workerId!==B005_RECOVERY||!UUID.test(r.runId??'')||
  !UUID.test(r.sessionId??'')||r.runId===proof.workerRun.runId||!SHA.test(r.terminalReceiptHash??''))fail('B00105_NATIVE_RECOVERY_PROOF_REQUIRED');
 file(r.nativeReceiptFile,B005_EVIDENCE+r.runId+'.receipt.json');return r;
}
