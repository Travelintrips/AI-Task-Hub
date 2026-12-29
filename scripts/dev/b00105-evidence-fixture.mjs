// Synthetic evidence only, for disposable tests. Never a live DELL receipt.
import {randomUUID} from 'node:crypto';
import {B005_BATCH,B005_JOB,B005_EVIDENCE,B005_SCENARIO,b005Command,evidenceHash,makeB005Proof} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';
export const SOURCE='a'.repeat(40),NODE='C:\\Program Files\\nodejs\\node.exe',ADMISSION='fixture-only-proposed-b005';
export const fixtureScope=()=>({batchId:B005_BATCH,jobKey:B005_JOB,bridgeJobId:randomUUID(),callbackId:'fixture-b005-callback'});
export function nativeFixture(report,runId=randomUUID()){
 return {status:'ok',runId,result:{payloads:[{text:JSON.stringify(report)}],meta:{agentMeta:{terminalReceipt:{
  runId,turnId:runId,sessionId:randomUUID(),terminalDisposition:'visible',rerouted:false,successfulToolNames:['exec','read']
 }}}}};
}
export function failedFixture(scope=fixtureScope()){
 const command=b005Command({sourceCommit:SOURCE,operationId:scope.bridgeJobId,node:NODE});
 const report={kind:'B00105_FAILED_CHECKPOINT',outcome:'FAILED',scenarioId:B005_SCENARIO,...scope,operationId:scope.bridgeJobId,
  sourceCommit:SOURCE,completedStep:'Synthetic disposable command exited75 and persisted its failure.',
  remainingStep:'Recover the same bounded operation under a new fenced lease.',command,commandHash:evidenceHash(command),
  failure:{classification:'TRANSIENT',code:'CONTROLLED_TRANSIENT_EXIT75',exitCode:75},
  evidenceFile:{path:B005_EVIDENCE+scope.bridgeJobId+'.attempt1.json',sha256:'b'.repeat(64)},evidence:['Synthetic disposable failure artifact.']};
 return {scope,report,workerRun:nativeFixture(report)};
}
export function proofFixture(initial=failedFixture()){
 return makeB005Proof({workerRun:initial.workerRun,scope:initial.scope,admissionId:ADMISSION,
  normalClaim:{id:randomUUID(),owner:'gpt02-dev',receivedAt:'2026-12-01T01:00:00.000Z'},
  failureReceipt:{id:randomUUID(),eventId:'b00105-worker-failed:'+initial.workerRun.runId,owner:'gpt02-dev',receivedAt:'2026-12-01T01:01:00.000Z'},
  previousCheckpoint:'Synthetic historical checkpoint.',recordedAt:'2026-12-01T01:02:00.000Z'});
}
export function recoveredFixture(proof){
 return nativeFixture({kind:'B00105_FUNCTIONAL_RESULT',outcome:'PASS',scenarioId:B005_SCENARIO,
  batchId:proof.batchId,jobKey:proof.jobKey,bridgeJobId:proof.bridgeJobId,callbackId:proof.callbackId,operationId:proof.bridgeJobId,
  failureProofHash:proof.failureProofHash,sourceCommit:proof.report.sourceCommit,commandHash:proof.report.commandHash,
  completedStep:'Synthetic isolated attempt2 completed once.',
  checks:{classification:'TRANSIENT',failedExitCode:75,recoveredExitCode:0,attempts:2,evidencePreserved:true,firstFailureSha256:proof.report.evidenceFile.sha256},
  evidenceFile:{path:B005_EVIDENCE+proof.bridgeJobId+'.attempt2.json',sha256:'c'.repeat(64)}});
}
export const nativeFileFixture=native=>({path:B005_EVIDENCE+native.runId+'.receipt.json',sha256:evidenceHash(native)});
