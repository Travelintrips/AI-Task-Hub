import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {selectB00106LocalQaRepair as select} from '../../artifacts/api-server/src/lib/b00106-local-qa-plan.mjs';
import {B006_INPUT,B006_JSON,B006_RETIRED_OPERATION,canonicalJson,evidenceHash,validateSolutionPlan,scopeFor}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {stageB006Solution} from './b00106-qa-operation.mjs';

const sourceCommit='6'.repeat(40);
const bytes=x=>Buffer.from(canonicalJson(x)+'\n');
function fixture(){
 const operationId=randomUUID(),inputBytes=Buffer.from(B006_INPUT);
 const artifact={kind:'B00106_QA_FAILURE',operationId,sourceCommit,
  inputSha256:evidenceHash(inputBytes),exitCode:65,failureCode:'JSON_PARSE_ERROR',
  diagnostic:'Synthetic fixture diagnostic',recordedAt:'2026-12-14T00:00:00.000Z'};
 return {operationId,sourceCommit,inputBytes,failureBytes:bytes(artifact)};
}
function noAuthority(p){
 assert.equal(p.modelInvocationRequired,false);
 assert.equal(p.processExitAuthenticated,false);
 assert.equal(p.sourceOnly,true);
 assert.equal(p.grantsClaim,false);
 assert.equal(p.grantsExecution,false);
 assert.equal(p.grantsAck,false);
}
test('fixed local diagnosis selects an action from actual BOM bytes, not a provider name',()=>{
 const f=fixture(),p=select(f);
 assert.equal(p.action,'STRIP_UTF8_BOM_TO_NEW_FILE');
 assert.equal(p.failureArtifactSha256,evidenceHash(f.failureBytes));
 assert.equal(p.expectedValidatorExitCode,0);noAuthority(p);
 assert.throws(()=>validateSolutionPlan(p,scopeFor(f.operationId),{sourceCommit},{proofHash:'a'.repeat(64)}),/ALLOWLISTED_SOLUTION_REQUIRED/);
});
test('wrong input, mismatched evidence, foreign operation and retired operation fail closed',()=>{
 const f=fixture(),a=JSON.parse(f.failureBytes);
 for(const x of [
  {...f,inputBytes:Buffer.from(B006_JSON)},
  {...f,inputBytes:Buffer.from('unrelated')},
  {...f,sourceCommit:'7'.repeat(40)},
  {...f,operationId:randomUUID()},
  {...f,failureBytes:bytes({...a,exitCode:0})},
  {...f,failureBytes:bytes({...a,failureCode:'OTHER'})},
  {...f,failureBytes:bytes({...a,inputSha256:'0'.repeat(64)})},
  {...f,failureBytes:bytes({...a,unexpected:true})},
  {...f,failureBytes:Buffer.from(JSON.stringify(a))},
 ])assert.throws(()=>select(x),/B00106_LOCAL_QA_/);
 assert.throws(()=>select({...f,operationId:B006_RETIRED_OPERATION}),/RETIRED_OPERATION_NO_GO/);
});
test('Linux: real child exit 65 -> local byte diagnosis -> real child exit 0; replay has no second effect',async t=>{
 if(process.platform!=='linux')return t.skip('Linux VPS candidate');
 const root=await mkdtemp(join(tmpdir(),'b00106-full-local-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const operationId=randomUUID();
 const child=fileURLToPath(new URL('./b00106-successor-qa-child.fixture.mjs',import.meta.url));
 function run(phase){
  const r=spawnSync(process.execPath,[child,root,operationId,sourceCommit,phase,new Date().toISOString()],{
   shell:false,timeout:10000,maxBuffer:65536,
   env:{NODE_ENV:'test',B00106_QA_CHILD_FIXTURE:'true',
    B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true',TMPDIR:tmpdir()}
  });
  assert.ifError(r.error);assert.equal(r.signal,null,r.stderr?.toString());
  return {status:r.status,result:JSON.parse(r.stdout.toString())};
 }
 const initial=run('initial');assert.equal(initial.status,65);
 assert.equal(initial.result.cached,false);
 const inputBytes=await readFile(join(root,'original.json'));
 const failureBytes=await readFile(join(root,'attempt1.json'));
 assert.equal(initial.result.artifactSha256,evidenceHash(failureBytes));
 const p=select({operationId,sourceCommit,inputBytes,failureBytes});noAuthority(p);
 // Test-only bridge to the existing QA fixture's historical plan format.
 // No native model receipt, real consent, or lifecycle submission is created.
 const syntheticLegacyFixturePlan=canonicalJson({kind:'B00106_OPENAI_SOLUTION',
  ...scopeFor(operationId),sourceCommit,failureProofHash:p.failureArtifactSha256,
  inputSha256:p.inputSha256,action:p.action,rationale:'Disposable local QA fixture; no AI inference or provenance.',
  expectedValidatorExitCode:0})+'\n';
 await stageB006Solution({root,operationId,sourceCommit,solutionBytes:syntheticLegacyFixturePlan});
 const repaired=run('execute');assert.equal(repaired.status,0);
 assert.equal(repaired.result.effectPerformed,true);
 const output=await readFile(join(root,'repaired.json')),result=await readFile(join(root,'attempt2.json'));
 assert.deepEqual(output,Buffer.from(B006_JSON));
 assert.equal(repaired.result.artifactSha256,evidenceHash(result));
 assert.equal(JSON.parse(result).effectCount,1);
 const before=await stat(join(root,'repaired.json')),replay=run('execute');
 assert.equal(replay.status,0);assert.equal(replay.result.cached,true);
 assert.equal(replay.result.effectPerformed,false);
 assert.equal((await stat(join(root,'repaired.json'))).mtimeMs,before.mtimeMs);
 assert.deepEqual(await readFile(join(root,'original.json')),inputBytes);
 assert.deepEqual(await readFile(join(root,'attempt1.json')),failureBytes);
 assert.deepEqual(await readFile(join(root,'attempt2.json')),result);
});
