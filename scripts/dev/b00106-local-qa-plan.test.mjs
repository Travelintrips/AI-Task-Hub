import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {selectB00106LocalQaRepair as select} from '../../artifacts/api-server/src/lib/b00106-local-qa-plan.mjs';
import {B006_INPUT,B006_JSON,B006_RETIRED_OPERATION,canonicalJson,evidenceHash,validateSolutionPlan,scopeFor}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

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
