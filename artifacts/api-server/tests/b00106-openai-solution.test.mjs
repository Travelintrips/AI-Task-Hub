import test from 'node:test';
import assert from 'node:assert/strict';
import {B006_PROJECT,b006Admission,releaseContext,projectB006Native,parseInitialFailure,parseSolver,parseExecution,findProof,functionalSummary,evidenceHash,canonicalJson,phaseChronology,isB006,B006_BATCH} from '../src/lib/b00106-openai-solution.mjs';
import {CONFIG,initialFixture,fixtureFailureProof,solverFixture,fixtureSolutionProof,executionFixture} from '../../../scripts/dev/b00106-evidence-fixture.mjs';

const changePayload=(native,change)=>{const value=structuredClone(native),p=JSON.parse(value.result.payloads[0].text);change(p);value.result.payloads[0].text=JSON.stringify(p);return value;};
const chain=()=>{const initial=initialFixture(),failure=fixtureFailureProof(initial),solver=solverFixture(failure),solution=fixtureSolutionProof(solver,failure),execution=executionFixture(failure,solution,{task:solver.task});return {initial,failure,solver,solution,execution};};
test('disabled admission requires explicit exact DEV project, source, existing model and executable',()=>{
  const env={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_B00106_ENABLED:'true',AI_TASK_DEV_B00106_PROJECT_REF:B006_PROJECT,AI_TASK_DEV_B00106_RELEASE_ID:CONFIG.releaseId,AI_TASK_DEV_B00106_SOURCE_COMMIT:CONFIG.sourceCommit,AI_TASK_DEV_B00106_OPENAI_MODEL:CONFIG.model,AI_TASK_DEV_B00106_NODE_BIN:CONFIG.node};
  assert.deepEqual(b006Admission(env),CONFIG);
  for(const patch of [{APP_ENV:'production'},{NODE_ENV:'production'},{AI_TASK_DEV_B00106_PROJECT_REF:'wrong'},{AI_TASK_DEV_B00106_ENABLED:'false'},{AI_TASK_DEV_B00106_OPENAI_MODEL:'openai-codex'},{AI_TASK_DEV_B00106_NODE_BIN:'node; echo unexpected'}])assert.equal(b006Admission({...env,...patch}),null);
});
test('release context comes from an actual active claim and never exposes its private token',()=>{
  const i=initialFixture();assert.ok(!JSON.stringify(i.report.release).includes(i.task.lease_token));assert.equal(i.report.release.leaseFenceHash,evidenceHash(i.task.lease_token));
  for(const task of [undefined,{...i.task,status:'QUEUED'},{...i.task,owner:'other'},{...i.task,lease_until:'2020-01-01T00:00:00Z'},{...i.task,id:'invalid'}])assert.throws(()=>releaseContext({scope:i.scope,config:CONFIG,phase:'initial',task,issuedAt:new Date().toISOString()}),/ACTIVE_LEASE/);
});
test('solver can be tool-free, executor must carry actual exec provenance, all model routing is retained',()=>{
  const c=chain(),projected=projectB006Native(c.solver.workerRun,'solve',CONFIG);
  assert.deepEqual(projected.result.meta.agentMeta.terminalReceipt.requested,{provider:'openai',model:CONFIG.model});
  assert.equal(projected.result.meta.agentMeta.terminalReceipt.effective.responseModel,CONFIG.model);
  assert.deepEqual(projected.result.meta.agentMeta.terminalReceipt.successfulToolNames,[]);
  const noExec=structuredClone(c.execution.workerRun);noExec.result.meta.agentMeta.terminalReceipt.successfulToolNames=['read'];
  assert.throws(()=>projectB006Native(noExec,'execute',CONFIG),/NATIVE_EXECUTION/);
  const noInitialExec=structuredClone(c.initial.workerRun);noInitialExec.result.meta.agentMeta.terminalReceipt.successfulToolNames=[];
  assert.throws(()=>projectB006Native(noInitialExec,'initial',CONFIG),/NATIVE_EXECUTION/);
  for(const change of [v=>{v.status='blocked';},v=>{delete v.result.meta.agentMeta.terminalReceipt;},v=>{v.result.meta.agentMeta.terminalReceipt.effective.model='other';},v=>{v.result.meta.agentMeta.provider='other';},v=>{v.result.meta.agentMeta.terminalReceipt.rerouted=true;}]) {
    const bad=structuredClone(c.solver.workerRun);change(bad);assert.throws(()=>projectB006Native(bad,'solve',CONFIG));
  }
});
test('real observed failure bytes and scoped release are required, not narrative FAILED',()=>{
  const {initial:i}=chain();assert.equal(parseInitialFailure(i,i.scope,CONFIG).report.exitCode,65);
  assert.throws(()=>parseInitialFailure({...i,observation:{...i.observation,exitCode:0}},i.scope,CONFIG),/OBSERVED_FAILURE/);
  assert.throws(()=>parseInitialFailure({...i,workerRun:changePayload(i.workerRun,p=>{p.release.authorization='WAIT_FOR_CONFIRMATION';})},i.scope,CONFIG),/RELEASE_CONTEXT/);
  assert.throws(()=>parseInitialFailure({...i,observation:{...i.observation,artifactBytes:i.observation.artifactBytes+' '}},i.scope,CONFIG),/OBSERVED_FAILURE/);
});
test('solution is model-derived, one allowlisted action, and bound to exact failed input',()=>{
  const c=chain();assert.equal(parseSolver(c.solver,c.initial.scope,CONFIG,c.failure).solution.action,'STRIP_UTF8_BOM_TO_NEW_FILE');
  for(const change of [p=>{p.solution.action='RUN_SHELL';},p=>{p.solution.command='arbitrary';},p=>{p.solution.failureProofHash='f'.repeat(64);},p=>{p.solution.inputSha256='e'.repeat(64);},p=>{p.solution.jobKey='B001-05';}])assert.throws(()=>parseSolver({...c.solver,workerRun:changePayload(c.solver.workerRun,change)},c.initial.scope,CONFIG,c.failure));
  assert.throws(()=>parseSolver({...c.solver,observation:{solutionBytes:'{}'}},c.initial.scope,CONFIG,c.failure),/OBSERVED_SOLUTION/);
});
test('completion binds three distinct native phases, original bytes, solution bytes and measured effect',()=>{
  const c=chain(),parsed=parseExecution(c.execution,c.initial.scope,CONFIG,c.failure,c.solution),summary=functionalSummary(parsed,c.failure,c.solution);
  assert.ok(summary.length<2000);assert.equal(JSON.parse(summary).checks.effectCount,1);
  for(const change of [p=>{p.solutionHash='f'.repeat(64);},p=>{p.outputSha256='d'.repeat(64);},p=>{p.exitCode=1;},p=>{p.command.executable=String.raw`C:\other\node.exe`;}])assert.throws(()=>parseExecution({...c.execution,workerRun:changePayload(c.execution.workerRun,change)},c.initial.scope,CONFIG,c.failure,c.solution));
  assert.throws(()=>parseExecution({...c.execution,observation:{...c.execution.observation,originalSha256:'d'.repeat(64)}},c.initial.scope,CONFIG,c.failure,c.solution),/OBSERVED_EXECUTION/);
  const reused=structuredClone(c.execution.workerRun);reused.runId=c.solver.workerRun.runId;reused.result.meta.agentMeta.terminalReceipt.runId=reused.runId;reused.result.meta.agentMeta.terminalReceipt.turnId=reused.runId;
  assert.throws(()=>parseExecution({...c.execution,workerRun:reused},c.initial.scope,CONFIG,c.failure,c.solution),/FUNCTIONAL_EXECUTION/);
});
test('checkpoint integrity requires exactly one intact proof from this release',()=>{
  const c=chain(),evidence=[JSON.stringify(c.failure)];assert.equal(findProof(evidence,'B00106_FAILURE_PROOF',c.initial.scope,CONFIG).proofHash,c.failure.proofHash);
  assert.throws(()=>findProof([...evidence,...evidence],'B00106_FAILURE_PROOF',c.initial.scope,CONFIG),/EXACT_PROOF/);
  const tampered={...c.failure,previousCheckpoint:'overwritten'};
  assert.throws(()=>findProof([JSON.stringify(tampered)],'B00106_FAILURE_PROOF',c.initial.scope,CONFIG),/PROOF_INTEGRITY/);
});
test('phase artifacts cannot predate their released attempt, outlive its lease, or claim a future server observation',()=>{
  const c=chain();
  for(const [value,parse] of [[c.initial,v=>parseInitialFailure(v,c.initial.scope,CONFIG)],
      [c.execution,v=>parseExecution(v,c.initial.scope,CONFIG,c.failure,c.solution)]]){
    for(const stamp of [new Date(Date.parse(value.report.release.issuedAt)-5001).toISOString(),value.report.release.leaseExpiresAt]){
      const changed=structuredClone(value),artifact=JSON.parse(changed.observation.artifactBytes);artifact.recordedAt=stamp;
      changed.observation.artifactBytes=canonicalJson(artifact)+'\n';
      changed.workerRun=changePayload(changed.workerRun,p=>{p.artifact.sha256=evidenceHash(changed.observation.artifactBytes);});
      assert.throws(()=>parse(changed),/PHASE_CHRONOLOGY/);
    }
    const release=value.report.release,serverAt=Date.parse(release.issuedAt);
    phaseChronology(new Date(serverAt+5000).toISOString(),release,serverAt);
    assert.throws(()=>phaseChronology(new Date(serverAt+5001).toISOString(),release,serverAt),/PHASE_CHRONOLOGY/);
  }
});
test('all PostgreSQL UUID case aliases hit the B6 mutator guard',()=>{
  for(const id of [B006_BATCH,B006_BATCH.toUpperCase(),'CcA69BbA-0582-474b-aec8-1c478afbf09e'])assert.equal(isB006(id,'B001-06'),true);
  assert.equal(isB006(B006_BATCH,'B001-05'),false);assert.equal(isB006(null,'B001-06'),false);
});
