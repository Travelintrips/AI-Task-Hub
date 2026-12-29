#!/usr/bin/env node
// PROPOSED B005-only FAILED recovery. Default disabled; never sends receiver ACK.
import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {recoveryConfiguration,apiClient,workerEnvironment} from './batch-partial-recovery-consumer.mjs';
import {B005_BATCH,B005_JOB,B005_RECOVERY,B005_SOURCE,B005_EVIDENCE,b005Admission,b005Command,b005Native,readB005Proof,parseB005Recovered,buildB005Summary,canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function failedRecoveryPlan({batchId,jobKey,sourceCommit,sourceRoot,node,admissionId}={}) {
 if(batchId!==B005_BATCH||jobKey!==B005_JOB||!/^[a-z0-9][a-z0-9._:-]{2,119}$/i.test(admissionId??'')||
  !/^[a-f0-9]{40}$/.test(sourceCommit??'')||sourceRoot!==B005_SOURCE+sourceCommit)throw Error('B00105_APPROVED_PLAN_REQUIRED');
 b005Command({sourceCommit,operationId:'00000000-0000-4000-8000-000000000005',node});
 return {batchId,jobKey,admissionId,sourceCommit,sourceRoot,node,manifest:sourceRoot+'\\source-manifest.json',
  requiredFiles:['scripts/dev/b00105-controlled-recovery-probe.mjs','scripts/dev/batch-failed-recovery-consumer.mjs',
   'scripts/dev/batch-partial-recovery-consumer.mjs','artifacts/api-server/src/lib/b00105-failed-recovery.mjs',
   'artifacts/api-server/src/lib/b00104-worker-evidence.mjs']};
}
export function failedRecoveryConfiguration(env,batchId,jobKey) {
 const admissionId=b005Admission(env);
 if(!admissionId||batchId!==B005_BATCH||jobKey!==B005_JOB)throw Error('B00105_ADMISSION_DISABLED');
 const config=recoveryConfiguration(env,batchId,jobKey);
 const plan=failedRecoveryPlan({batchId,jobKey,sourceCommit:env.AI_TASK_DEV_RECOVERY_SOURCE_COMMIT,
  sourceRoot:env.AI_TASK_DEV_RECOVERY_SOURCE_ROOT,node:config.node,admissionId});
 return {...config,admissionId,plan};
}
export async function saveB005NativeReceipt(value) {
 if(process.platform!=='win32')throw Error('B00105_DELL_RECEIPT_STORAGE_REQUIRED');
 const native=b005Native(value),bytes=canonicalJson(native)+'\n',path=B005_EVIDENCE+native.runId+'.receipt.json';
 await mkdir(B005_EVIDENCE,{recursive:true});
 try{await writeFile(path,bytes,{flag:'wx',mode:0o600});}
 catch(e){if(e.code!=='EEXIST'||await readFile(path,'utf8')!==bytes)throw Error('B00105_NATIVE_RECEIPT_STORAGE_FAILED');}
 return {path,sha256:evidenceHash(bytes)};
}
export async function executeFailedRecovery({batchId,jobKey,config,request,runOpenClaw,recordNativeReceipt=saveB005NativeReceipt,now=Date.now}) {
 const plan=failedRecoveryPlan({...config.plan,batchId,jobKey,node:config.node,admissionId:config.admissionId});
 if(config.owner!==B005_RECOVERY)throw Error('B00105_WORKER_SCOPE_MISMATCH');
 const prefix='/api/bridge/dev/batches/'+B005_BATCH+'/jobs/'+B005_JOB;
 const preflight=await request('GET',prefix+'/failed-recovery-preflight');
 if(preflight?.scope!=='CST-DEV-B00105-FAILED-RECOVERY'||preflight.batchId!==B005_BATCH||preflight.jobKey!==B005_JOB||
  preflight.workerId!==B005_RECOVERY||preflight.admissionId!==plan.admissionId||preflight.recoveryEligible!==true)throw Error('B00105_RECOVERY_NOT_ELIGIBLE');
 const agents=await runOpenClaw(['agents','list','--json']);
 if(!Array.isArray(agents)||!agents.some(x=>x.id==='gpt02-dev'&&typeof x.model==='string'&&x.model.startsWith('openai/')))throw Error('GPT02_DEV_AGENT_NOT_AVAILABLE');
 // Unknown claim delivery is never retried automatically.
 const claim=await request('POST',prefix+'/failed-recovery-claim',{leaseSeconds:600}),task=claim?.task;
 if(claim?.accepted!==true||claim.scope!=='CST-DEV-B00105-FAILED-RECOVERY'||claim.admissionId!==plan.admissionId||
  !UUID.test(task?.id??'')||!UUID.test(task?.lease_token??'')||task.owner!==B005_RECOVERY||task.status!=='RUNNING'||
  task.batch_id!==B005_BATCH||task.job_key!==B005_JOB||typeof task.expected_callback_id!=='string'||!task.expected_callback_id.trim()||
  task.expected_callback_id.length>180||!Number.isFinite(Date.parse(task.lease_until))||Date.parse(task.lease_until)-now()<450000)throw Error('B00105_CLAIM_RECEIPT_INVALID');
 const scope={batchId,jobKey,bridgeJobId:task.id,callbackId:task.expected_callback_id};
 const proof=readB005Proof(task.evidence,scope,plan.admissionId);
 if(proof.report.sourceCommit!==plan.sourceCommit)throw Error('B00105_FAILURE_SOURCE_MISMATCH');
 const command=b005Command({sourceCommit:plan.sourceCommit,operationId:task.id,node:plan.node});
 if(evidenceHash(command)!==proof.report.commandHash)throw Error('B00105_SAME_COMMAND_REQUIRED');
 const prompt=JSON.stringify({proposal:'Explicitly admitted controlled B005 QA failure recovery only',scope,admissionId:plan.admissionId,
  sourcePlan:plan,checkpoint:task.checkpoint,failureProof:proof,command,
  resultContract:{kind:'B00105_FUNCTIONAL_RESULT',outcome:'PASS',scenarioId:proof.report.scenarioId,...scope,
   operationId:task.id,sourceCommit:plan.sourceCommit,commandHash:proof.report.commandHash,failureProofHash:proof.failureProofHash,
   completedStep:'actual completed recovery, <=300 characters',
   checks:{classification:'TRANSIENT',failedExitCode:75,recoveredExitCode:0,attempts:2,evidencePreserved:true,firstFailureSha256:proof.report.evidenceFile.sha256},
   evidenceFile:{path:B005_EVIDENCE+task.id+'.attempt2.json',sha256:'actual SHA256 of actual file bytes'}},
  instructions:[
   'Desktop Commander is the outer orchestrator. Use native OpenClaw read/exec for these approved local DEV paths; do not require a Desktop Commander connector.',
   'Read the persisted failure proof and original attempt1 file. Verify its actual SHA256, operationId, source commit, command hash, TRANSIENT classification, actual exit75 record and immutable history before proceeding.',
   'Read sourcePlan.manifest. Verify exact source commit and all required file hashes. Never fetch or substitute source.',
   'Run exactly command using executable, args and cwd, under this already acquired lease. The probe reconciles its immutable operation record: an existing valid attempt2 returns cached outcome with no repeated effect.',
   'Do not delete/reset evidence, operation state or locks. Busy, corrupt, missing or mismatched state must return BLOCKED for reconciliation.',
   'Invoke the bounded command once in this turn; never retry an unknown or nonzero outcome automatically. Actual next exit must be0 and attempt2 must preserve the original attempt1 hash before reporting PASS.',
   'Re-read and hash both actual files after the command. Report only measured facts in resultContract; the template is not proof. For any unmet condition return one JSON with outcome BLOCKED/FAILED, summary and evidence.',
   'Do not change credentials, permissions, infrastructure, PROD, application job status or send an ACK. Independent receiver must verify the files and native receipt.'
  ]});
 const raw=await runOpenClaw(['agent','--agent','gpt02-dev','--session-key','batch-'+B005_BATCH+'-'+B005_JOB+'-failed-recovery','--message',prompt,'--timeout','420','--json']);
 const native=b005Native(raw),outcome=JSON.parse(native.result.payloads[0].text)?.outcome;
 if(outcome!=='PASS')return {jobKey,bridgeJobId:task.id,runId:native.runId,workerOutcome:outcome??'UNKNOWN',recorded:false,status:'FAILED_EVIDENCE_ONLY',receiverAckRequired:true};
 const parsed=parseB005Recovered(native,scope,proof);
 if(parsed.result.sourceCommit!==plan.sourceCommit)throw Error('B00105_FAILURE_SOURCE_MISMATCH');
 const nativeReceiptFile=await recordNativeReceipt(parsed.workerRun);
 const summary=buildB005Summary({...parsed,proof,nativeReceiptFile});
 if(Date.parse(task.lease_until)<=now())throw Error('B00105_LEASE_EXPIRED_BEFORE_RESULT');
 const result=await request('POST',prefix+'/failed-recovery-result',{eventId:'b00105-recovery-result:'+native.runId,
  leaseToken:task.lease_token,callbackId:task.expected_callback_id,resultSummary:summary},{retryResult:true});
 if(result?.accepted!==true||!['WAITING_FOR_ACK','COMPLETED'].includes(result.status)||result.callbackId!==task.expected_callback_id||
  !UUID.test(result.receiptId??''))throw Error('B00105_RESULT_RECEIPT_INVALID');
 return {jobKey,bridgeJobId:task.id,runId:native.runId,recorded:true,status:result.status,receiptId:result.receiptId,receiverAckRequired:result.status!=='COMPLETED'};
}
function runner(config) {
 return args=>new Promise((resolve,reject)=>{
  const child=spawn(config.node,[config.cli,...args],{env:workerEnvironment(process.env),shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='',settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
  const timer=setTimeout(()=>{child.kill();finish(Error('OPENCLAW_TIMEOUT'));},args[0]==='agent'?445000:30000);
  child.stdout.on('data',b=>{output+=b;if(output.length>1024*1024){child.kill();finish(Error('OPENCLAW_OUTPUT_LIMIT'));}});
  child.stderr.resume();child.on('error',()=>finish(Error('OPENCLAW_PROCESS_FAILED')));
  child.on('close',code=>{if(code!==0)return finish(Error('OPENCLAW_EXIT_'+code));try{finish(null,JSON.parse(output));}catch{finish(Error('OPENCLAW_RESULT_NOT_JSON'));}});
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [batchId,jobKey]=process.argv.slice(2),config=failedRecoveryConfiguration(process.env,batchId,jobKey);
  const result=await executeFailedRecovery({batchId,jobKey,config,request:apiClient(config),runOpenClaw:runner(config)});
  console.log(JSON.stringify(result));if(!result.recorded)process.exitCode=2;
 }catch(e){console.error(JSON.stringify({status:'B00105_RECOVERY_BLOCKED',error:/^[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00105_EXECUTION_OR_DELIVERY_UNCERTAIN'}));process.exitCode=1;}
}
