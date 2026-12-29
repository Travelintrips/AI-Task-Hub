// CST-DEV B001-06 — pure independent post-native receiver cross-review.
// Source-only: does NOT authenticate the observer, database, credential,
// tool-session or result signature. Cannot issue an ACK, result or Owner PASS.
import {B006_BATCH,B006_JOB,B006_WORKER,B006_INPUT,B006_JSON,
 scopeFor,evidenceHash,findProof,parseSolver,parseExecution,functionalSummary}
 from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN} from './b00106-postnative-recovery.mjs';
import {readB00106PostnativeFailureContext,
 verifyB00106PostnativeFailureHistory} from './b00106-postnative-failure-adapter.mjs';

const deny=x=>{throw Error('B00106_POSTNATIVE_RECEIVER_'+x)};
const uuid=v=>typeof v==='string'&&
 /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
// node-postgres returns Date objects for TIMESTAMPTZ. Accept those as well
// as canonical JSON round-tripped ISO strings, but reject invalid clocks.
const iso=v=>(v instanceof Date&&Number.isFinite(v.getTime()))||
 (typeof v==='string'&&Number.isFinite(Date.parse(v)));
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);

export function enabledB00106PostnativeIndependentReceiver(env=process.env){
 return env?.NODE_ENV==='development'&&env?.APP_ENV==='development'&&
   env.AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED==='true'&&
   (env===process.env||process.env.NODE_ENV==='test');
}

/**
 * A distinct RECEIVER (not the producer) must independently obtain the
 * stored server preflight, DB event lineage, actual solver/execute OpenClaw
 * terminal receipts and observed file bytes. The pure validator can match
 * their fields, but CANNOT authenticate the origin of supplied observations.
 *
 * Until a server-owned receiver principal and fresh independent readback
 * attest this origin, this can only return a NO_GO cross-review.
 */
export function reviewB00106PostnativeIndependentReceiver({
 preflight,eventRows,observed,receiver
}={}){
 if(preflight?.scope!=='CST-DEV-B00106-OPENAI-SOLUTION'||
    preflight.batchId!==B006_BATCH||preflight.jobKey!==B006_JOB||
    preflight.bridgeJobId!==B006_RECLAIM_BRIDGE||
    preflight.bridgeStatus!=='WAITING_FOR_ACK'||
    preflight.batchStatus!=='FAILED'||
    preflight.callbackRecorded!==true||
    preflight.receiverVerified!==false||
    !preflight.proofs||!preflight.config||
    preflight.config.sourceCommit!==POSTNATIVE_SOURCE||
    preflight.config.provider!=='openai'||
    typeof receiver!=='string'||!/^[a-z0-9_.:-]{3,120}$/i.test(receiver)||
    [B006_WORKER,'gpt02-dev-recovery','OWNER','postgres','supabase_admin'].includes(receiver))
   deny('INDEPENDENT_RECEIVER_SCOPE_REQUIRED');
 const scope=scopeFor(B006_RECLAIM_BRIDGE),config=preflight.config;
 const failure=readB00106PostnativeFailureContext({
  evidence:[JSON.stringify(preflight.proofs.failure)],scope,config
 });
 const history=verifyB00106PostnativeFailureHistory(eventRows,failure);
 if(history?.mode!=='GENUINE_POSTNATIVE_FAILURE'||
    history.releaseDecision!=='NO_GO'||
    failure.originalNativeRunId!==POSTNATIVE_RUN||
    failure.report.inputSha256!==evidenceHash(B006_INPUT))
   deny('POSTNATIVE_FAILURE_NOT_ATTESTED');
 const solution=findProof([JSON.stringify(preflight.proofs.solution)],
  'B00106_SOLUTION_PROOF',scope,config);
 const execution=findProof([JSON.stringify(preflight.proofs.execution)],
  'B00106_EXECUTION_PROOF',scope,config);
 if(solution.failureProofHash!==failure.proofHash||
    execution.failureProofHash!==failure.proofHash||
    execution.solutionProofHash!==solution.proofHash||
    !uuid(solution.claimReceiptId)||!uuid(execution.resultReceiptId)||
    solution.claimReceiptId!==execution.claimReceiptId||
    !hash(solution.leaseFenceHash)||
    !iso(solution.recordedAt)||!iso(execution.recordedAt)||
    Date.parse(execution.recordedAt)<Date.parse(solution.recordedAt)||
    !observed||!observed.solve||!observed.execute||
    observed.initial!==undefined)
   deny('EXACT_SOLVE_EXECUTION_HISTORY_REQUIRED');
 // The original initial attempt is NOT re-run and cannot be represented
 // as legacy B00106_FAILED_ATTEMPT with a fabricated native workerRun.
 const solver=parseSolver(observed.solve,scope,config,failure);
 const executor=parseExecution(observed.execute,scope,config,failure,solution);
 if(!uuid(solver.native.runId)||!uuid(executor.native.runId)||
    new Set([failure.native.runId,solver.native.runId,executor.native.runId]).size!==3||
    evidenceHash(solver.native)!==evidenceHash(solution.native)||
    evidenceHash(executor.native)!==evidenceHash(execution.native)||
    solver.solutionHash!==solution.solutionHash||
    solver.solutionBytes!==solution.solutionBytes||
    executor.report.artifact.sha256!==execution.report.artifact.sha256||
    executor.report.outputSha256!==evidenceHash(B006_JSON)||
    executor.report.inputSha256!==evidenceHash(B006_INPUT))
   deny('NATIVE_SOLVE_AND_EXECUTE_NOT_REOBSERVED');
 const functional=functionalSummary(executor,failure,solution);
 if(functional!==execution.summary||
    execution.report.failureProofHash!==failure.proofHash||
    execution.report.solutionProofHash!==solution.proofHash)
   deny('EXECUTION_SUMMARY_CHANGED');
 if(!Array.isArray(eventRows)||eventRows.length>20||
    eventRows.some(e=>!uuid(e?.id)||!iso(e?.received_at))||
    eventRows.filter(e=>e.kind==='JOB_CLAIMED').length!==5||
    eventRows.filter(e=>e.kind==='B00106_POSTNATIVE_NONCE_USED').length!==1||
    eventRows.filter(e=>e.kind==='WORKER_FAILED').length!==1||
    eventRows.filter(e=>e.kind==='RESULT_RECORDED').length!==1||
    eventRows.filter(e=>e.kind==='CALLBACK_ACK').length!==0)
   deny('EXACT_INDEPENDENT_EVENT_LINEAGE_REQUIRED');
 const solveClaim=eventRows.find(e=>e.id===solution.claimReceiptId);
 const result=eventRows.find(e=>e.id===execution.resultReceiptId);
 const failureReceipt=eventRows.find(e=>e.id===failure.failureReceiptId);
 const solutionToken=solveClaim?.event_id?.startsWith('b00106-solution-claimed:')?
  solveClaim.event_id.slice('b00106-solution-claimed:'.length):null;
 if(!solveClaim||!result||!failureReceipt||!uuid(solutionToken)||
    evidenceHash(solutionToken)!==solution.leaseFenceHash||
    solution.leaseFenceHash!==execution.report.release.leaseFenceHash||
    solveClaim.kind!=='JOB_CLAIMED'||solveClaim.sender!==B006_WORKER||
    solveClaim.payload?.b006OpenaiSolution!==true||
    solveClaim.payload?.failureProofHash!==failure.proofHash||
    solveClaim.payload?.releaseId!==config.releaseId||
    solveClaim.payload?.sourceCommit!==config.sourceCommit||
    result.kind!=='RESULT_RECORDED'||result.sender!==B006_WORKER||
    result.event_id!=='b00106-result:'+executor.native.runId||
    result.payload?.b006OpenaiSolution!==true||
    result.payload?.failureProofHash!==failure.proofHash||
    result.payload?.solutionProofHash!==solution.proofHash||
    result.payload?.executionProofHash!==execution.proofHash||
    result.payload?.summaryHash!==evidenceHash(functional)||
    result.payload?.callbackId!==scope.callbackId||
    Date.parse(solveClaim.received_at)<Date.parse(failureReceipt.received_at)||
    Date.parse(result.received_at)<Date.parse(solveClaim.received_at)||
    Date.parse(result.received_at)<Date.parse(solution.recordedAt))
   deny('FENCED_RESULT_AND_CALLBACK_PROOF_MISMATCH');
 return Object.freeze({
  kind:'B00106_POSTNATIVE_INDEPENDENT_RECEIVER_CROSS_REVIEW',
  bridgeJobId:B006_RECLAIM_BRIDGE,
  generationId:failure.generationId,
  genuineFailureProofHash:failure.proofHash,
  solverProofHash:solution.proofHash,
  executionProofHash:execution.proofHash,
  resultReceiptId:execution.resultReceiptId,
  callbackId:scope.callbackId,
  evidenceAndExecutionCrossMatched:true,
  originalNativeRunPreserved:true,
  receiverClaimedDistinctFromProducer:true,
  receiverCredentialAuthenticated:false,
  nativeObservationOriginAuthenticated:false,
  databaseReadbackAuthenticated:false,
  receiverSignatureVerified:false,
  ackIssued:false,ownerAccepted:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
