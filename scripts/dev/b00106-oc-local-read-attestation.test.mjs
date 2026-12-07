import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectLocalSourceRead,decodeCapturedCli} from './b00106-oc-local-read-attestation.mjs';
const sourceBytes=Buffer.from('safe source contents');
const expectedSha256=createHash('sha256').update(sourceBytes).digest('hex');
const events=()=>[
 {id:1,stage:'received_openclaw',tools:['dispatch_action','read'],afterRead:false,toolSha256:null},
 {id:1,stage:'ollama_response',calls:[{name:'read',arguments:'{"path":"review-source.mjs"}'}],done:true},
 {id:2,stage:'received_openclaw',tools:['read'],afterRead:true,toolSha256:expectedSha256},
 {id:2,stage:'ollama_response',calls:[],done:true}
];
const cli=()=>({ok:true,status:'ok',sessionId:'c4f7daef-2c8f-4495-a5ed-821942cc8ce3',codeModeEngaged:false,toolSummary:{calls:1,tools:['read'],failures:0}});
const data=()=>({sourceBytes,bridgeEvents:events(),cli:cli(),expectedSha256});
test('real local source QA remains expressly NO_GO, cannot mint receipt',()=>{
 const out=inspectLocalSourceRead(data());
 assert.equal(out.readToolObserved,true);
 assert.equal(out.releaseDecision,'NO_GO');
 for(const k of ['actualModelIdentityHostAuthenticated','cliSourceAuthenticityProven',
   'reviewerIndependentlyAuthenticated','trustedHostReceiptMinted','ownerConsentRecorded',
   'grantsClaim','grantsLease','grantsWorker','grantsAck'])
   assert.equal(out[k],false,k);
});
test('source substitution or wrong expected hash denied',()=>{
 assert.throws(()=>inspectLocalSourceRead({...data(),sourceBytes:Buffer.from('changed')}),/SOURCE_DIGEST_MISMATCH/);
 assert.throws(()=>inspectLocalSourceRead({...data(),expectedSha256:'f'.repeat(64)}),/SOURCE_DIGEST_MISMATCH/);
});
test('missing, duplicate or fabricated model read denied',()=>{
 for(const edit of [e=>e.splice(1,1),e=>e[1].calls.push(e[1].calls[0]),e=>e[1].calls[0].name='write']){
  const x=data();edit(x.bridgeEvents);
  assert.throws(()=>inspectLocalSourceRead(x),/BRIDGE_SHAPE_INVALID|MODEL_READ_NOT_PROVEN/);
 }
});
test('path traversal, unrelated source and malformed arguments denied',()=>{
 for(const bad of ['{"path":"../owner-secret"}','{"path":"source-marker.txt"}','{"path":"review-source.mjs","extra":"yes"}','{']){
  const x=data();x.bridgeEvents[1].calls[0].arguments=bad;
  assert.throws(()=>inspectLocalSourceRead(x),/MODEL_PATH_NOT_PINNED|MODEL_ARGUMENTS_INVALID/);
 }
});
test('tool response digest mismatch and no read response denied',()=>{
 for(const edit of [e=>e[2].toolSha256='b'.repeat(64),e=>e[2].afterRead=false]){
  const x=data();edit(x.bridgeEvents);
  assert.throws(()=>inspectLocalSourceRead(x),/TOOL_READ_NOT_PROVEN/);
 }
});
test('broken turn linkage and missing final model turn denied',()=>{
 for(const edit of [e=>e[2].id=1,e=>e[3].id=3,e=>e[3].calls=[{name:'read'}]]){
  const x=data();edit(x.bridgeEvents);
  assert.throws(()=>inspectLocalSourceRead(x),/TURN_LINKAGE_INVALID|MODEL_FINISH_NOT_PROVEN|TOOL_READ_NOT_PROVEN/);
 }
});
test('CLI failing, extra calls or spoofed tools denied',()=>{
 for(const edit of [c=>c.ok=false,c=>c.toolSummary.calls=2,
 c=>c.toolSummary.failures=1,c=>c.toolSummary.tools=['write'],c=>c.codeModeEngaged=true]){
  const x=data();edit(x.cli);
  assert.throws(()=>inspectLocalSourceRead(x),/CLI_TOOL_SUMMARY_INVALID/);
 }
});
test('decode UTF-16LE PowerShell output and UTF-8 CLI',()=>{
 const data=JSON.stringify(cli());
 assert.deepEqual(decodeCapturedCli(Buffer.concat([Buffer.from([255,254]),Buffer.from(data,'utf16le')])),cli());
 assert.deepEqual(decodeCapturedCli(Buffer.from(data,'utf8')),cli());
 assert.throws(()=>decodeCapturedCli(Buffer.from('not json')),/CLI_ENCODING_OR_JSON_INVALID/);
});
test('untrusted captured events cannot claim model or host identity',()=>{
 const result=inspectLocalSourceRead(data());
 assert.equal(result.sourceReadCapturedByUntrustedLocalBridge,true);
 assert.equal(result.exactSixLineAdvisoryReviewProven,false);
 assert.equal(result.actualModelIdentityHostAuthenticated,false);
});
