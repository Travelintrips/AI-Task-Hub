// Source-only B001-06 contract. This module performs no I/O and grants no authority.
import {createHash} from 'node:crypto';

export const B006_BATCH = 'cca69bba-0582-474b-aec8-1c478afbf09e';
export const B006_JOB = 'B001-06';
export const B006_WORKER = 'gpt02-dev';
export const B006_PROJECT = 'xssrfshdrtdfupgqwfdw';
export const B006_SCENARIO = 'B00106_JSON_BOM_REMEDIATION_V1';
// Permanent NO_GO for the historical operation in new executable entrypoints.
// Pure historical readers and proof validation remain available.
export const B006_RETIRED_OPERATION='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
export function requireB006ExecutableOperation(operationId){
 if(typeof operationId==='string'&&operationId.toLowerCase()===B006_RETIRED_OPERATION)
  throw Error('B00106_RETIRED_OPERATION_NO_GO');
 return scopeFor(operationId);
}
export const B006_SOURCE = String.raw`C:\Users\user\AppData\Local\AI-Core\b00106-source` + '\\';
export const B006_EVIDENCE = String.raw`C:\Users\user\AppData\Local\AI-Core\b00106-evidence` + '\\';
export const B006_ACTIONS = Object.freeze(['STRIP_UTF8_BOM_TO_NEW_FILE', 'NORMALIZE_LINE_ENDINGS_TO_NEW_FILE']);
export const B006_JSON = '{"schemaVersion":1,"qaJob":"B001-06","items":[{"id":"qa-001","value":"ready"}]}\n';
export const B006_INPUT = '\uFEFF' + B006_JSON;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA = /^[a-f0-9]{64}$/, COMMIT = /^[a-f0-9]{40}$/;
const fail = code => {throw Error(code);};
const text = (value, max = 300) => typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value;
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join('|') === [...keys].sort().join('|');
export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
export const evidenceHash = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : canonicalJson(value)).digest('hex');
// PostgreSQL UUID equality is case-insensitive; mutator guards must recognize every textual alias.
export const isB006 = (batchId, jobKey) => typeof batchId === 'string' && batchId.toLowerCase() === B006_BATCH && jobKey === B006_JOB;
export function b006Admission(env) {
  const releaseId = env.AI_TASK_DEV_B00106_RELEASE_ID, sourceCommit = env.AI_TASK_DEV_B00106_SOURCE_COMMIT, model = env.AI_TASK_DEV_B00106_OPENAI_MODEL, node = env.AI_TASK_DEV_B00106_NODE_BIN;
  if (env.NODE_ENV !== 'development' || env.APP_ENV !== 'development' || env.AI_TASK_DEV_B00106_ENABLED !== 'true' ||
      env.AI_TASK_DEV_B00106_PROJECT_REF !== B006_PROJECT || !text(releaseId, 120) || !/^[a-z0-9._:-]+$/i.test(releaseId) ||
      !COMMIT.test(sourceCommit ?? '') || !text(model, 100) || !/^[a-z0-9._:-]+$/i.test(model) || /codex/i.test(model) ||
      !text(node,260) || !/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(node)) return null;
  return {releaseId, sourceCommit, provider: 'openai', model, node};
}
export function assertScope(value, scope = value) {
  if (!isB006(value?.batchId, value?.jobKey) || value.batchId !== B006_BATCH || !UUID.test(value?.bridgeJobId ?? '') ||
      value?.callbackId !== 'b00106-owner-' + value.bridgeJobId || value?.operationId !== value.bridgeJobId ||
      ['batchId','jobKey','bridgeJobId','callbackId','operationId'].some(key => value[key] !== scope?.[key])) fail('B00106_SCOPE_MISMATCH');
  return Object.fromEntries(['batchId','jobKey','bridgeJobId','callbackId','operationId'].map(key => [key, value[key]]));
}
export function scopeFor(bridgeJobId) {
  return assertScope({batchId:B006_BATCH, jobKey:B006_JOB, bridgeJobId, operationId:bridgeJobId, callbackId:'b00106-owner-' + bridgeJobId});
}
export function releaseContext({scope, phase, config, task, issuedAt, now = Date.now()}) {
  scope = assertScope(scope);
  if (!['initial','solve','execute'].includes(phase) || !config || !COMMIT.test(config.sourceCommit ?? '') ||
      !text(config.releaseId,120) || config.provider !== 'openai' || !text(config.model,100) || /codex/i.test(config.model) ||
      task?.id !== scope.bridgeJobId || task?.status !== 'RUNNING' || task?.owner !== B006_WORKER || !UUID.test(task?.lease_token ?? '') ||
      !date(task?.lease_until) || Date.parse(task.lease_until) <= now || !date(issuedAt) || Date.parse(issuedAt) > now + 5000 ||
      Date.parse(issuedAt) >= Date.parse(task.lease_until)) fail('B00106_ACTUAL_ACTIVE_LEASE_REQUIRED');
  const context = {kind:'B00106_RELEASE_CONTEXT',version:1,...scope,phase,workerId:B006_WORKER,releaseId:config.releaseId,
    sourceCommit:config.sourceCommit,provider:config.provider,model:config.model,leaseFenceHash:evidenceHash(task.lease_token),
    leaseExpiresAt:new Date(task.lease_until).toISOString(),issuedAt:new Date(issuedAt).toISOString(),authorization:'EXECUTE_SCOPED_DEV_QA_NOW'};
  return {...context,releaseHash:evidenceHash(context)};
}
export function validateRelease(value, scope, phase, config) {
  assertScope(value, scope);
  if (!exact(value,['kind','version','batchId','jobKey','bridgeJobId','callbackId','operationId','phase','workerId','releaseId','sourceCommit','provider','model','leaseFenceHash','leaseExpiresAt','issuedAt','authorization','releaseHash'])) fail('B00106_RELEASE_CONTEXT_REQUIRED');
  const {releaseHash,...unsigned} = value;
  if (value.kind !== 'B00106_RELEASE_CONTEXT' || value.version !== 1 || value.phase !== phase || value.workerId !== B006_WORKER ||
      value.releaseId !== config.releaseId || value.sourceCommit !== config.sourceCommit || value.provider !== 'openai' || value.model !== config.model ||
      value.authorization !== 'EXECUTE_SCOPED_DEV_QA_NOW' || !SHA.test(value.leaseFenceHash ?? '') || !date(value.issuedAt) || !date(value.leaseExpiresAt) ||
      Date.parse(value.issuedAt) >= Date.parse(value.leaseExpiresAt) || evidenceHash(unsigned) !== releaseHash) fail('B00106_RELEASE_CONTEXT_INVALID');
  return value;
}
export function b006Command({scope, sourceCommit, node, phase}) {
  scope = assertScope(scope);
  if (!COMMIT.test(sourceCommit ?? '') || !['initial','execute'].includes(phase) || !text(node,260) ||
      !/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(node)) fail('B00106_FIXED_COMMAND_REQUIRED');
  return {executable:node,args:['scripts/dev/b00106-qa-operation.mjs',phase,scope.operationId,sourceCommit],cwd:B006_SOURCE + sourceCommit};
}
export const artifactPath = (scope, name) => {
  assertScope(scope);
  if (!['attempt1.json','solution.json','attempt2.json','original.json','repaired.json'].includes(name)) fail('B00106_ARTIFACT_PATH_INVALID');
  return B006_EVIDENCE + scope.operationId + '\\' + name;
};
function file(value, path) {
  if (!exact(value,['path','sha256']) || value.path !== path || !SHA.test(value.sha256 ?? '')) fail('B00106_FILE_EVIDENCE_REQUIRED');
  return value;
}

// Native metadata mapping is deliberately narrow; no model names or run IDs are supplied by worker text.
export function projectB006Native(value, phase, config) {
  const meta = value?.result?.meta?.agentMeta, receipt = meta?.terminalReceipt;
  if (value?.status !== 'ok' || !UUID.test(value?.runId ?? '') || receipt?.runId !== value.runId || receipt?.turnId !== value.runId ||
      !UUID.test(receipt?.sessionId ?? '') || receipt?.terminalDisposition !== 'visible' || receipt?.rerouted !== false ||
      !Array.isArray(receipt?.successfulToolNames) || receipt.successfulToolNames.length > 20 ||
      receipt.successfulToolNames.some(name => !text(name,100) || !/^[a-z0-9_.:/-]+$/i.test(name)) ||
      !Array.isArray(value?.result?.payloads) || value.result.payloads.length !== 1 || typeof value.result.payloads[0]?.text!=='string' ||
      value.result.payloads[0].text.length>16000 || !value.result.payloads[0].text.trim()) fail('B00106_NATIVE_COMPLETION_REQUIRED');
  if (meta?.provider !== 'openai' || meta?.model !== config.model || receipt?.requested?.provider !== 'openai' || receipt?.effective?.provider !== 'openai' ||
      receipt?.requested?.model !== config.model || receipt?.effective?.model !== config.model || receipt?.effective?.responseModel !== config.model ||
      /codex/i.test(config.model)) fail('B00106_EXISTING_OPENAI_PROVENANCE_REQUIRED');
  if (phase !== 'solve' && !receipt.successfulToolNames.some(name => /(^|[.:/])exec$/.test(name))) fail('B00106_NATIVE_EXECUTION_REQUIRED');
  if (!['initial','solve','execute'].includes(phase)) fail('B00106_PHASE_INVALID');
  return {status:'ok',runId:value.runId,result:{payloads:[{text:value.result.payloads[0].text}],meta:{agentMeta:{
    provider:meta.provider,model:meta.model,
    terminalReceipt:{runId:receipt.runId,turnId:receipt.turnId,sessionId:receipt.sessionId,terminalDisposition:'visible',rerouted:false,successfulToolNames:[...receipt.successfulToolNames],
      requested:{provider:receipt.requested.provider,model:receipt.requested.model},effective:{provider:receipt.effective.provider,model:receipt.effective.model,responseModel:receipt.effective.responseModel}}
  }}}};
}
function payload(native) {
  try {const value=JSON.parse(native.result.payloads[0].text);if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();return value;}
  catch {fail('B00106_STRUCTURED_NATIVE_OUTCOME_REQUIRED');}
}
function reportBase(report, scope, phase, config) {
  assertScope(report,scope);
  if (report.sourceCommit !== config.sourceCommit || report.scenarioId !== B006_SCENARIO) fail('B00106_SOURCE_SCENARIO_MISMATCH');
  validateRelease(report.release,scope,phase,config);
}
function parseArtifact(bytes) {
  if (typeof bytes !== 'string' || bytes.length > 32768) fail('B00106_OBSERVED_ARTIFACT_REQUIRED');
  try {return JSON.parse(bytes);} catch {fail('B00106_OBSERVED_ARTIFACT_REQUIRED');}
}
export function phaseChronology(recordedAt,release,serverAt) {
  if(!date(recordedAt)||Date.parse(recordedAt)<Date.parse(release.issuedAt)-5000||Date.parse(recordedAt)>=Date.parse(release.leaseExpiresAt)||
      (serverAt!==undefined&&Date.parse(recordedAt)>new Date(serverAt).getTime()+5000))fail('B00106_PHASE_CHRONOLOGY_INVALID');
}
export function parseInitialFailure({workerRun, observation}, scope, config) {
  const native=projectB006Native(workerRun,'initial',config), report=payload(native);
  reportBase(report,scope,'initial',config);
  if (!exact(report,['kind','outcome','scenarioId','batchId','jobKey','bridgeJobId','callbackId','operationId','sourceCommit','release','command','commandHash','exitCode','failureCode','inputSha256','artifact'])) fail('B00106_FAILURE_REPORT_INVALID');
  const command=b006Command({scope,sourceCommit:config.sourceCommit,node:config.node,phase:'initial'});
  if (report.kind !== 'B00106_FAILED_ATTEMPT' || report.outcome !== 'FAILED' || report.exitCode !== 65 || report.failureCode !== 'JSON_PARSE_ERROR' ||
      report.inputSha256 !== evidenceHash(B006_INPUT) || canonicalJson(command) !== canonicalJson(report.command) || report.commandHash !== evidenceHash(command)) fail('B00106_REAL_PARSE_FAILURE_REQUIRED');
  file(report.artifact,artifactPath(scope,'attempt1.json'));
  const artifact=parseArtifact(observation?.artifactBytes);
  if (observation?.exitCode !== 65 || observation?.outputAbsent !== true || observation?.originalSha256 !== report.inputSha256 ||
      evidenceHash(observation.artifactBytes) !== report.artifact.sha256 || artifact.kind !== 'B00106_QA_FAILURE' ||
      artifact.operationId !== scope.operationId || artifact.sourceCommit !== config.sourceCommit || artifact.inputSha256 !== report.inputSha256 ||
      artifact.exitCode !== 65 || artifact.failureCode !== 'JSON_PARSE_ERROR' || !text(artifact.diagnostic,1000) || !date(artifact.recordedAt)) fail('B00106_OBSERVED_FAILURE_MISMATCH');
  phaseChronology(artifact.recordedAt,report.release);
  return {native,report,artifact,observation:{exitCode:65,artifactBytes:observation.artifactBytes,originalSha256:observation.originalSha256,outputAbsent:true}};
}
export function sealProof(kind, data) {const proof={kind,version:1,...data};return {...proof,proofHash:evidenceHash(proof)};}
export function findProof(evidence, kind, scope, config) {
  if (!Array.isArray(evidence) || evidence.some(value => typeof value !== 'string')) fail('B00106_EVIDENCE_REQUIRED');
  const matches=evidence.flatMap(value=>{try{const p=JSON.parse(value);return p?.kind===kind?[p]:[];}catch{return [];}});
  if (matches.length !== 1) fail('B00106_EXACT_PROOF_REQUIRED');
  const p=matches[0],{proofHash,...unsigned}=p;assertScope(p,scope);
  if (p.version !== 1 || p.releaseId !== config.releaseId || p.sourceCommit !== config.sourceCommit || !date(p.recordedAt) ||
      !SHA.test(proofHash??'') || evidenceHash(unsigned) !== proofHash) fail('B00106_PROOF_INTEGRITY_MISMATCH');
  return p;
}
export function validateSolutionPlan(plan, scope, config, failureProof) {
  assertScope(plan,scope);
  if (!exact(plan,['kind','batchId','jobKey','bridgeJobId','callbackId','operationId','sourceCommit','failureProofHash','inputSha256','action','rationale','expectedValidatorExitCode']) ||
      plan.kind !== 'B00106_OPENAI_SOLUTION' || plan.sourceCommit !== config.sourceCommit || plan.failureProofHash !== failureProof.proofHash ||
      plan.inputSha256 !== evidenceHash(B006_INPUT) || !B006_ACTIONS.includes(plan.action) || !text(plan.rationale,500) || plan.expectedValidatorExitCode !== 0) fail('B00106_ALLOWLISTED_SOLUTION_REQUIRED');
  return plan;
}
export function parseSolver({workerRun, observation}, scope, config, failureProof) {
  const native=projectB006Native(workerRun,'solve',config), report=payload(native);reportBase(report,scope,'solve',config);
  if (!exact(report,['kind','outcome','scenarioId','batchId','jobKey','bridgeJobId','callbackId','operationId','sourceCommit','release','solution']) ||
      report.kind !== 'B00106_SOLUTION_REPORT' || report.outcome !== 'SOLUTION_READY' || native.runId === failureProof.native.runId) fail('B00106_NATIVE_SOLUTION_REQUIRED');
  const solution=validateSolutionPlan(report.solution,scope,config,failureProof), bytes=canonicalJson(solution)+'\n';
  if (observation?.solutionBytes !== bytes) fail('B00106_OBSERVED_SOLUTION_MISMATCH');
  return {native,report,solution,solutionBytes:bytes,solutionHash:evidenceHash(bytes)};
}
export function parseExecution({workerRun, observation}, scope, config, failureProof, solutionProof) {
  const native=projectB006Native(workerRun,'execute',config), report=payload(native);reportBase(report,scope,'execute',config);
  if (!exact(report,['kind','outcome','scenarioId','batchId','jobKey','bridgeJobId','callbackId','operationId','sourceCommit','release','command','commandHash','failureProofHash','solutionProofHash','solutionHash','exitCode','inputSha256','outputSha256','artifact']) ||
      report.kind !== 'B00106_EXECUTION_REPORT' || report.outcome !== 'PASS' || [failureProof.native.runId,solutionProof.native.runId].includes(native.runId) ||
      report.failureProofHash !== failureProof.proofHash || report.solutionProofHash !== solutionProof.proofHash || report.solutionHash !== solutionProof.solutionHash ||
      report.exitCode !== 0 || report.inputSha256 !== evidenceHash(B006_INPUT) || report.outputSha256 !== evidenceHash(B006_JSON)) fail('B00106_FUNCTIONAL_EXECUTION_REQUIRED');
  const command=b006Command({scope,sourceCommit:config.sourceCommit,node:config.node,phase:'execute'});
  if (canonicalJson(command) !== canonicalJson(report.command) || report.commandHash !== evidenceHash(command)) fail('B00106_FIXED_COMMAND_REQUIRED');
  file(report.artifact,artifactPath(scope,'attempt2.json'));
  const artifact=parseArtifact(observation?.artifactBytes);
  if (observation?.exitCode !== 0 || observation?.originalSha256 !== report.inputSha256 || observation?.outputSha256 !== report.outputSha256 ||
      observation?.solutionBytes !== solutionProof.solutionBytes || evidenceHash(observation.artifactBytes) !== report.artifact.sha256 ||
      artifact.kind !== 'B00106_QA_SUCCESS' || artifact.operationId !== scope.operationId || artifact.sourceCommit !== config.sourceCommit ||
      artifact.inputSha256 !== report.inputSha256 || artifact.outputSha256 !== report.outputSha256 || artifact.solutionHash !== report.solutionHash ||
      artifact.action !== solutionProof.solution.action || artifact.exitCode !== 0 || artifact.effectCount !== 1 || !date(artifact.recordedAt)) fail('B00106_OBSERVED_EXECUTION_MISMATCH');
  phaseChronology(artifact.recordedAt,report.release);
  return {native,report,artifact,observation:{exitCode:0,artifactBytes:observation.artifactBytes,originalSha256:observation.originalSha256,outputSha256:observation.outputSha256,solutionBytes:observation.solutionBytes}};
}
export function functionalSummary(parsed, failureProof, solutionProof) {
  const {native,report}=parsed;
  const summary=JSON.stringify({kind:'B00106_FUNCTIONAL_RESULT',outcome:'PASS',scenarioId:B006_SCENARIO,workerId:B006_WORKER,
    runId:native.runId,sessionId:native.result.meta.agentMeta.terminalReceipt.sessionId,sourceCommit:report.sourceCommit,
    failureProofHash:failureProof.proofHash,solutionProofHash:solutionProof.proofHash,solutionHash:solutionProof.solutionHash,
    nativeHash:evidenceHash(native),inputSha256:report.inputSha256,outputSha256:report.outputSha256,artifact:report.artifact,
    checks:{failedExitCode:65,recoveredExitCode:0,effectCount:1,originalPreserved:true}});
  if (summary.length > 2000) fail('B00106_RESULT_TOO_LARGE');return summary;
}
