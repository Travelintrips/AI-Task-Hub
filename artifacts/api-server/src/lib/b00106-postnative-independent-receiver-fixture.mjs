// Synthetic B001-06 ACK review fixture. Never accesses live worker or DB.
import {randomUUID,createHash} from 'node:crypto';
import {B006_WORKER,B006_INPUT,scopeFor,sealProof,evidenceHash,
 parseSolver,parseExecution,functionalSummary} from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN} from './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {CONFIG,solverFixture,executionFixture} from
 '../../../../scripts/dev/b00106-evidence-fixture.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
export function makeSyntheticB00106AckFixture({renewed=false}={}){
 const now=Date.now()-12000,at=i=>new Date(now+i*1000).toISOString();
 const scope=scopeFor(B006_RECLAIM_BRIDGE);
 const config={...CONFIG,sourceCommit:POSTNATIVE_SOURCE};
 const claimReceiptId=randomUUID(),custodianReceiptId=randomUUID(),
  ownerReceiptId=randomUUID(),nonceReceiptId=randomUUID(),
  failureReceiptId=randomUUID(),solveReceiptId=randomUUID(),resultReceiptId=randomUUID();
 const activeCustodianId=renewed?randomUUID():custodianReceiptId;
 const activeOwnerId=renewed?randomUUID():ownerReceiptId;
 const fourthToken=randomUUID(),solveToken=randomUUID(),initialRun=randomUUID();
 const nonceSha256=sha('synthetic-postnative-nonce'),leaseFenceSha256=sha(fourthToken);
 const anchor={
  kind:'B00106_POSTNATIVE_SIGNED_FAILURE_ANCHOR',version:1,
  ...scope,sourceCommit:POSTNATIVE_SOURCE,generationId:randomUUID(),
  nativeRunId:initialRun,originalNativeRunId:POSTNATIVE_RUN,
  claimReceiptId,custodianReceiptId:activeCustodianId,
  ownerReceiptId:activeOwnerId,leaseFenceSha256,
  rootReleaseSha256:sha('synthetic-root-release'),
  originalInputSha256:evidenceHash(B006_INPUT),
  observationSha256:sha('synthetic-observation'),
  trajectorySha256:sha('synthetic-trajectory'),
  witnessSha256:sha('synthetic-os-witness'),nonceSha256,
  nativeSignatureSha256:sha('synthetic-native-signature'),
  custodianSignatureSha256:sha('synthetic-custodian-signature')
 };
 const anchorSha256=evidenceHash(anchor);
 const failure=sealProof('B00106_POSTNATIVE_FAILURE_PROOF',{
  ...scope,...config,recordedAt:at(0),generationId:anchor.generationId,
  originalNativeRunId:POSTNATIVE_RUN,
  native:{kind:'B00106_SIGNED_NATIVE_RUN_REFERENCE',runId:initialRun},
  report:{kind:'B00106_POSTNATIVE_VERIFIED_FAILURE_REPORT',
    inputSha256:evidenceHash(B006_INPUT),exitCode:65,failureCode:'JSON_PARSE_ERROR',
    sourceCommit:POSTNATIVE_SOURCE,anchorSha256},
  claimReceiptId,nonceReceiptId,failureReceiptId,nonceSha256,
  leaseFenceHash:leaseFenceSha256,rootReleaseSha256:anchor.rootReleaseSha256,
  anchor,anchorSha256
 });
 const task={id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,
  lease_token:solveToken,lease_until:at(900)};
 const solver=solverFixture(failure,{config,task,issuedAt:at(4)});
 const parsedSolve=parseSolver({workerRun:solver.workerRun,observation:solver.observation},
  scope,config,failure);
 const solution=sealProof('B00106_SOLUTION_PROOF',{
  ...scope,...config,recordedAt:at(5),
  native:parsedSolve.native,report:parsedSolve.report,
  solution:parsedSolve.solution,solutionBytes:parsedSolve.solutionBytes,
  solutionHash:parsedSolve.solutionHash,failureProofHash:failure.proofHash,
  claimReceiptId:solveReceiptId,leaseFenceHash:evidenceHash(solveToken),
  inputHash:sha('synthetic-solution-input')
 });
 const executor=executionFixture(failure,solution,{config,task,issuedAt:at(7)});
 const parsedExecute=parseExecution({workerRun:executor.workerRun,
  observation:executor.observation},scope,config,failure,solution);
 const summary=functionalSummary(parsedExecute,failure,solution);
 const execution=sealProof('B00106_EXECUTION_PROOF',{
  ...scope,...config,recordedAt:at(8),
  native:parsedExecute.native,report:parsedExecute.report,
  observation:parsedExecute.observation,failureProofHash:failure.proofHash,
  solutionProofHash:solution.proofHash,claimReceiptId:solveReceiptId,
  resultReceiptId,inputHash:sha('synthetic-execution-input'),summary
 });
 const rows=Array.from({length:15},(_,i)=>({
  id:randomUUID(),event_id:'historic-'+i,kind:'OTHER',
  sender:'historic-synthetic',payload:{},received_at:at(i+1)
 }));
 rows[0]={...rows[0],kind:'JOB_CREATED',sender:'OPENCLAW',
  event_id:'created:'+scope.bridgeJobId};
 for(const i of [1,4,7])rows[i]={...rows[i],kind:'JOB_CLAIMED',
   sender:B006_WORKER,event_id:'claimed:'+randomUUID()};
 for(const [i,kind,sender] of [
  [2,'B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier'],
  [3,'B00106_NO_EFFECT_OWNER_APPROVED','OWNER'],
  [5,'B00106_NO_EFFECT_RETRY1_VERIFIED','cst-dev-independent-source-verifier'],
  [6,'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED','OWNER']
 ])rows[i]={...rows[i],kind,sender};
 rows[8]={...rows[8],id:custodianReceiptId,
  kind:'B00106_POSTNATIVE_BLOCKED_VERIFIED',
  sender:'cst-dev-independent-source-verifier'};
 rows[9]={...rows[9],id:ownerReceiptId,kind:'B00106_POSTNATIVE_OWNER_APPROVED',
  sender:'OWNER',payload:{custodianReceiptId}};
 rows[10]={...rows[10],id:claimReceiptId,kind:'JOB_CLAIMED',
  sender:B006_WORKER,event_id:'claimed:'+fourthToken,
  payload:{b006PostNativeBlockedRecovery:true,originalNativeRunId:POSTNATIVE_RUN,
   custodianReceiptId:activeCustodianId,ownerReceiptId:activeOwnerId}};
 rows[11]={...rows[11],id:nonceReceiptId,kind:'B00106_POSTNATIVE_NONCE_USED',
  event_id:'b00106-pn-nonce:'+nonceSha256,sender:'cst-dev-postnative-writer',
  payload:{anchorSha256,nonceSha256,originalInputSha256:failure.report.inputSha256,
   noAck:true,noOwnerAcceptance:true}};
 rows[12]={...rows[12],id:failureReceiptId,kind:'WORKER_FAILED',
  event_id:'b00106-pn-failed:'+initialRun,sender:B006_WORKER,
  payload:{anchorSha256,nonceReceiptId,
   originalInputSha256:failure.report.inputSha256,nativeRunId:initialRun,
   failureCode:'JSON_PARSE_ERROR',exitCode:65}};
 rows[13]={...rows[13],id:solveReceiptId,kind:'JOB_CLAIMED',
  sender:B006_WORKER,event_id:'b00106-solution-claimed:'+solveToken,
  payload:{b006OpenaiSolution:true,failureProofHash:failure.proofHash,
   releaseId:config.releaseId,sourceCommit:config.sourceCommit}};
 rows[14]={...rows[14],id:resultReceiptId,kind:'RESULT_RECORDED',
  sender:B006_WORKER,event_id:'b00106-result:'+parsedExecute.native.runId,
  payload:{b006OpenaiSolution:true,callbackId:scope.callbackId,
   executionProofHash:execution.proofHash,failureProofHash:failure.proofHash,
   solutionProofHash:solution.proofHash,summaryHash:evidenceHash(summary)}};
 if(renewed){
  rows.splice(10,0,
   {id:activeCustodianId,kind:'B00106_POSTNATIVE_CUSTODIAN_REFRESHED',
    event_id:'b00106-postnative-custodian-refreshed-once:'+scope.bridgeJobId,
    sender:'cst-dev-independent-source-verifier',payload:{
      previousCustodianReceiptId:custodianReceiptId,
      previousOwnerReceiptId:ownerReceiptId},received_at:at(10.2)},
   {id:activeOwnerId,kind:'B00106_POSTNATIVE_OWNER_REAPPROVED',
    event_id:'b00106-postnative-owner-reapproved-once:'+scope.bridgeJobId,
    sender:'OWNER',payload:{custodianReceiptId:activeCustodianId,
      previousOwnerReceiptId:ownerReceiptId},received_at:at(10.6)}
  );
 }
 const args={
  preflight:{scope:'CST-DEV-B00106-OPENAI-SOLUTION',...scope,
   config,workerId:B006_WORKER,batchStatus:'FAILED',
   bridgeStatus:'WAITING_FOR_ACK',callbackRecorded:true,receiverVerified:false,
   proofs:{failure,solution,execution}},
  observed:{
   solve:{workerRun:solver.workerRun,observation:solver.observation},
   execute:{workerRun:executor.workerRun,observation:executor.observation}
  },
  eventRows:rows,
  receiver:'cst-independent-receiver'
 };
 return {args,scope,config,at,nonceSha256};
}
