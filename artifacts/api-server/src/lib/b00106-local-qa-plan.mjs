// Deterministic QA planning only. No IO, credentials, provider call, receipt
// generation or authority. Existing exact-model V4 contracts are untouched.
import {B006_INPUT,B006_JSON,canonicalJson,evidenceHash,requireB006ExecutableOperation}
 from './b00106-openai-solution.mjs';
const deny=code=>{throw Error('B00106_LOCAL_QA_'+code)};
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===ks.slice().sort().join('|');

// This deliberately supports the existing fixed JSON/BOM QA scenario only,
// not arbitrary source edits. Inspect real bytes, not a model's assertion.
// A caller's artifact is not authenticated OS/process or database evidence.
export function selectB00106LocalQaRepair({operationId,sourceCommit,inputBytes,failureBytes}={}){
 const scope=requireB006ExecutableOperation(operationId);
 if(typeof sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(sourceCommit))deny('SOURCE_REQUIRED');
 if(!Buffer.isBuffer(inputBytes)||!inputBytes.equals(Buffer.from(B006_INPUT))||
    !Buffer.isBuffer(failureBytes)||failureBytes.length<1||failureBytes.length>32768)
  deny('EXACT_QA_BYTES_REQUIRED');
 let failed=false;
 try{JSON.parse(inputBytes.toString('utf8'))}catch(e){failed=e instanceof SyntaxError}
 if(!failed||!inputBytes.subarray(0,3).equals(Buffer.from([0xef,0xbb,0xbf]))||
    !inputBytes.subarray(3).equals(Buffer.from(B006_JSON)))
  deny('ACTUAL_BOM_DIAGNOSIS_REQUIRED');
 let a;
 try{a=JSON.parse(failureBytes.toString('utf8'))}catch{deny('ARTIFACT_INVALID')}
 if(!exact(a,['kind','operationId','sourceCommit','inputSha256','exitCode','failureCode','diagnostic','recordedAt'])||
    !failureBytes.equals(Buffer.from(canonicalJson(a)+'\n'))||
    a.kind!=='B00106_QA_FAILURE'||a.operationId!==scope.operationId||
    a.sourceCommit!==sourceCommit||a.inputSha256!==evidenceHash(inputBytes)||
    a.exitCode!==65||a.failureCode!=='JSON_PARSE_ERROR'||
    typeof a.diagnostic!=='string'||!a.diagnostic.trim()||a.diagnostic.length>1000||
    typeof a.recordedAt!=='string'||!Number.isFinite(Date.parse(a.recordedAt)))
  deny('ARTIFACT_BINDING_REQUIRED');
 return Object.freeze({kind:'B00106_LOCAL_QA_PLAN',...scope,sourceCommit,
  inputSha256:evidenceHash(inputBytes),failureArtifactSha256:evidenceHash(failureBytes),
  action:'STRIP_UTF8_BOM_TO_NEW_FILE',expectedValidatorExitCode:0,
  modelInvocationRequired:false,processExitAuthenticated:false,
  sourceOnly:true,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
