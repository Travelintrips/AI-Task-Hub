// Synthetic receipts exclusively for isolated tests. These are never live B006 evidence.
import {randomUUID} from 'node:crypto';
import {B006_SCENARIO,B006_INPUT,B006_JSON,B006_ACTIONS,B006_WORKER,scopeFor,releaseContext,b006Command,artifactPath,canonicalJson,evidenceHash,sealProof} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
export const CONFIG={releaseId:'b00106-isolated-fixture',sourceCommit:'6'.repeat(40),provider:'openai',model:'gpt-6-astra',node:String.raw`C:\Users\user\AppData\Local\OpenClaw\deps\node24-compatible\node-v24.22.1-win-x64\node.exe`};
export const fixtureTask=(scope)=>({id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,lease_token:randomUUID(),lease_until:new Date(Date.now()+900000).toISOString()});
export function fixtureNative(report,phase,{runId=randomUUID(),sessionId=randomUUID(),config=CONFIG}={}) {
  return {status:'ok',runId,result:{payloads:[{text:JSON.stringify(report)}],meta:{agentMeta:{provider:'openai',model:config.model,
    terminalReceipt:{runId,turnId:runId,sessionId,terminalDisposition:'visible',rerouted:false,successfulToolNames:phase==='solve'?[]:['exec'],
      requested:{provider:'openai',model:config.model},effective:{provider:'openai',model:config.model,responseModel:config.model}}
  }}}};
}
export function initialFixture({scope=scopeFor(randomUUID()),config=CONFIG,task=fixtureTask(scope),issuedAt=new Date().toISOString()}={}) {
  const release=releaseContext({scope,config,phase:'initial',task,issuedAt}),command=b006Command({scope,sourceCommit:config.sourceCommit,node:config.node,phase:'initial'});
  const artifact={kind:'B00106_QA_FAILURE',operationId:scope.operationId,sourceCommit:config.sourceCommit,inputSha256:evidenceHash(B006_INPUT),exitCode:65,failureCode:'JSON_PARSE_ERROR',diagnostic:'Synthetic fixture: unexpected UTF-8 BOM before JSON.',recordedAt:issuedAt};
  const artifactBytes=canonicalJson(artifact)+'\n';
  const report={kind:'B00106_FAILED_ATTEMPT',outcome:'FAILED',scenarioId:B006_SCENARIO,...scope,sourceCommit:config.sourceCommit,release,command,commandHash:evidenceHash(command),exitCode:65,failureCode:'JSON_PARSE_ERROR',inputSha256:evidenceHash(B006_INPUT),artifact:{path:artifactPath(scope,'attempt1.json'),sha256:evidenceHash(artifactBytes)}};
  return {scope,config,task,report,workerRun:fixtureNative(report,'initial',{config}),observation:{exitCode:65,artifactBytes,originalSha256:evidenceHash(B006_INPUT),outputAbsent:true}};
}
export function fixtureFailureProof(initial) {
  return sealProof('B00106_FAILURE_PROOF',{...initial.scope,...initial.config,recordedAt:new Date().toISOString(),native:initial.workerRun,report:initial.report,observation:initial.observation,
    normalClaimReceiptId:randomUUID(),failureReceiptId:randomUUID(),leaseFenceHash:initial.report.release.leaseFenceHash,inputHash:'a'.repeat(64),previousCheckpoint:'Synthetic prior checkpoint'});
}
export function solverFixture(failure,{config=CONFIG,task=fixtureTask(scopeFor(failure.bridgeJobId)),issuedAt=new Date().toISOString(),action=B006_ACTIONS[0]}={}) {
  const scope=scopeFor(failure.bridgeJobId),release=releaseContext({scope,config,phase:'solve',task,issuedAt});
  const solution={kind:'B00106_OPENAI_SOLUTION',...scope,sourceCommit:config.sourceCommit,failureProofHash:failure.proofHash,inputSha256:evidenceHash(B006_INPUT),action,rationale:'Synthetic fixture solver selects the repair matching the BOM diagnosis.',expectedValidatorExitCode:0};
  const report={kind:'B00106_SOLUTION_REPORT',outcome:'SOLUTION_READY',scenarioId:B006_SCENARIO,...scope,sourceCommit:config.sourceCommit,release,solution};
  return {scope,config,task,report,workerRun:fixtureNative(report,'solve',{config}),observation:{solutionBytes:canonicalJson(solution)+'\n'}};
}
export function fixtureSolutionProof(solver,failure) {
  return sealProof('B00106_SOLUTION_PROOF',{...solver.scope,...solver.config,recordedAt:new Date().toISOString(),native:solver.workerRun,report:solver.report,solution:solver.report.solution,
    solutionBytes:solver.observation.solutionBytes,solutionHash:evidenceHash(solver.observation.solutionBytes),failureProofHash:failure.proofHash,claimReceiptId:randomUUID(),leaseFenceHash:solver.report.release.leaseFenceHash,inputHash:'b'.repeat(64)});
}
export function executionFixture(failure,solution,{config=CONFIG,task,issuedAt=new Date().toISOString()}={}) {
  const scope=scopeFor(failure.bridgeJobId);task??=fixtureTask(scope);
  const release=releaseContext({scope,config,phase:'execute',task,issuedAt}),command=b006Command({scope,sourceCommit:config.sourceCommit,node:config.node,phase:'execute'});
  const artifact={kind:'B00106_QA_SUCCESS',operationId:scope.operationId,sourceCommit:config.sourceCommit,inputSha256:evidenceHash(B006_INPUT),outputSha256:evidenceHash(B006_JSON),solutionHash:solution.solutionHash,action:solution.solution.action,exitCode:0,effectCount:1,recordedAt:issuedAt};
  const artifactBytes=canonicalJson(artifact)+'\n';
  const report={kind:'B00106_EXECUTION_REPORT',outcome:'PASS',scenarioId:B006_SCENARIO,...scope,sourceCommit:config.sourceCommit,release,command,commandHash:evidenceHash(command),failureProofHash:failure.proofHash,solutionProofHash:solution.proofHash,solutionHash:solution.solutionHash,exitCode:0,inputSha256:evidenceHash(B006_INPUT),outputSha256:evidenceHash(B006_JSON),artifact:{path:artifactPath(scope,'attempt2.json'),sha256:evidenceHash(artifactBytes)}};
  return {scope,config,task,report,workerRun:fixtureNative(report,'execute',{config}),observation:{exitCode:0,artifactBytes,originalSha256:evidenceHash(B006_INPUT),outputSha256:evidenceHash(B006_JSON),solutionBytes:solution.solutionBytes}};
}
