import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {verifyB00106SingleOpenClawGatewayReview as verify,
 admitB00106SingleOpenClawReviewOnce as admit} from './b00106-single-openclaw-review.mjs';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const key=Buffer.alloc(32,71).toString('base64url');
const reviewSecret=Buffer.alloc(32,83).toString('base64url');
const domain='CST_DEV_B00106_AI_CORE_OPENCLAW_TRANSPORT_V1\n';
const fields=['kind','version','environment','jobId','agentId','gatewayProvider',
 'gatewayModel','scope','authorization','sourceSha256','cliSha256',
 'reviewRunId','nonceSha256','issuedAtMs','expiresAtMs'];
const runId='4b311293-aef8-432e-827a-a74813b2f18b';
const now=1_800_000_000_000;
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'true',
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false'};
function fixture(){
 const sourceBytes=Buffer.from('reviewed B001-06 source bytes: SHA-pinned version one');
 const sourceSha256=hash(sourceBytes);
 const message=['B00106_REVIEW_SOURCE_SHA256='+sourceSha256,
  'B00106_REVIEW_AGENT=cst-engineering-reviewer',
  'B00106_REVIEW_SCOPE=SOURCE_ONLY',
  'OPENCLAW_TECHNICAL_VERDICT=PASS_SCOPED_SOURCE_ONLY',
  'FORMAL_GITHUB_APPROVAL=false',
  'IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=false'].join('\n');
 const raw={runId,status:'ok',summary:'completed',result:{
  payloads:[{text:message}],meta:{aborted:false,replayInvalid:false,
  toolSummary:{calls:1,failures:0,tools:['read']},
  agentMeta:{agentHarnessId:'openclaw',provider:'ai-core',
   model:'ai-core-agent',terminalReceipt:{runId,terminalDisposition:'visible',
    successfulToolNames:['read']}}}}};
 const cliStdoutBytes=Buffer.from(JSON.stringify(raw));
 const claims={kind:'B00106_SINGLE_OPENCLAW_GATEWAY_REVIEW_V1',version:1,
  environment:'CST-DEV',jobId:B006_RECLAIM_BRIDGE,
  agentId:'cst-engineering-reviewer',gatewayProvider:'ai-core',
  gatewayModel:'ai-core-agent',scope:'SOURCE_ONLY',authorization:'NONE',
  sourceSha256,cliSha256:hash(cliStdoutBytes),reviewRunId:runId,
  nonceSha256:hash(Buffer.from('server-issued nonce for synthetic QA')),
  issuedAtMs:now-1500,expiresAtMs:now-1500+90_000};
 const signed=()=>createHmac('sha256',Buffer.from(key,'base64url'))
  .update(domain+JSON.stringify(Object.fromEntries(fields.map(k=>[k,claims[k]]))))
  .digest('base64url');
 const envelope={claims,gatewayMacBase64url:signed()};
 return {envelope,cliStdoutBytes,sourceBytes,
  expectedNonceSha256:claims.nonceSha256,expectedSourceSha256:sourceSha256,
  gatewayKeyBase64url:key,serverReviewSecretBase64url:reviewSecret,env:{...env},
  nowMs:now};
}
function resign(a){
 a.envelope.gatewayMacBase64url=createHmac('sha256',Buffer.from(key,'base64url'))
  .update(domain+JSON.stringify(Object.fromEntries(fields.map(k=>[k,a.envelope.claims[k]]))))
  .digest('base64url');
 return a;
}
test('one trusted AI Core reviewer source-only review does not grant any release',()=>{
 const r=verify(fixture());
 assert.equal(r.gatewayMacVerified,true);
 assert.equal(r.windowsHostWitnessRequired,false);
 for(const key of ['ownerApprovalRecorded','grantsClaim','grantsWorker','grantsAck'])
  assert.equal(r[key],false);
 assert.equal(r.releaseDecision,'NO_GO');
});
test('CLI deliveryStatus projection must be exact and MAC-bound on verifier',()=>{
 const a=fixture();
 const raw=JSON.parse(a.cliStdoutBytes.toString('utf8'));
 raw.result.deliveryStatus={status:'skipped',reason:'not_delivered'};
 raw.deliveryStatus={status:'skipped',reason:'not_delivered'};
 a.cliStdoutBytes=Buffer.from(JSON.stringify(raw));
 a.envelope.claims.cliSha256=hash(a.cliStdoutBytes);resign(a);
 assert.equal(verify(a).gatewayMacVerified,true);
 raw.deliveryStatus.status='delivered';
 a.cliStdoutBytes=Buffer.from(JSON.stringify(raw));
 a.envelope.claims.cliSha256=hash(a.cliStdoutBytes);resign(a);
 assert.throws(()=>verify(a),/AUTHENTICATED_READ_ONLY_GATEWAY_RUN_REQUIRED/);
});
test('successful OpenClaw input-processing flag is MAC-bound, not Owner consent',()=>{
 const a=fixture();
 const raw=JSON.parse(a.cliStdoutBytes.toString('utf8'));
 raw.inputProcessingCompleted=true;
 a.cliStdoutBytes=Buffer.from(JSON.stringify(raw));
 a.envelope.claims.cliSha256=hash(a.cliStdoutBytes);resign(a);
 const observed=verify(a);
 assert.equal(observed.gatewayMacVerified,true);
 assert.equal(observed.ownerApprovalRecorded,false);
 assert.equal(observed.grantsWorker,false);
 assert.equal(observed.grantsAck,false);
 raw.inputProcessingCompleted=false;
 a.cliStdoutBytes=Buffer.from(JSON.stringify(raw));
 a.envelope.claims.cliSha256=hash(a.cliStdoutBytes);resign(a);
 assert.throws(()=>verify(a),/AUTHENTICATED_READ_ONLY_GATEWAY_RUN_REQUIRED/);
});
test('disabled by default or PROD; no gateway proof accepted',()=>{
 for(const bad of [{...env,B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'false'},
  {...env,APP_ENV:'production'},{...env,NODE_ENV:'production'},
  {...env,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'}]){
  assert.throws(()=>verify({...fixture(),env:bad}),/DEV_SOURCE_REVIEW_DISABLED/);
 }
 assert.throws(()=>verify({...fixture(),env:{}}),/DEV_SOURCE_REVIEW_DISABLED/);
});
test('server source digest, nonce and MAC must be exact and pinned',()=>{
 for(const mutate of [
  a=>{a.expectedSourceSha256='f'.repeat(64)},
  a=>{a.sourceBytes=Buffer.from('attacker-supplied source bytes')},
  a=>{a.expectedNonceSha256='f'.repeat(64)},
  a=>{a.envelope.gatewayMacBase64url='A'.repeat(43)},
  a=>{a.envelope.claims.agentId='wrong';resign(a)},
  a=>{a.envelope.claims.jobId='11111111-1111-4111-8111-111111111111';resign(a)},
  a=>{a.envelope.claims.environment='PROD';resign(a)},
  a=>{a.envelope.claims.scope='COMMAND';resign(a)},
  a=>{a.envelope.claims.authorization='CLAIM';resign(a)},
  a=>{a.envelope.claims.gatewayModel='other-model';resign(a)},
  a=>{a.envelope.claims.issuedAtMs=now-900_001;resign(a)},
  a=>{a.envelope.claims.expiresAtMs=now+3_000;resign(a)}
 ]){
  const a=fixture();mutate(a);
  assert.throws(()=>verify(a),/B00106_SINGLE_OPENCLAW_REVIEW_/);
 }
});
test('cannot replay altered signed bytes or accept self-certified output',()=>{
 for(const update of [
  raw=>{raw.result.meta.agentMeta.provider='openai'},
  raw=>{raw.result.meta.agentMeta.model='untrusted'},
  raw=>{raw.result.meta.agentMeta.agentHarnessId='self-claimed'},
  raw=>{raw.result.meta.aborted=true},
  raw=>{raw.result.meta.replayInvalid=true},
  raw=>{raw.result.meta.toolSummary.failures=1},
  raw=>{raw.result.meta.toolSummary.tools=['write']},
  raw=>{raw.result.meta.agentMeta.terminalReceipt.successfulToolNames=['read','write']},
  raw=>{raw.result.meta.agentMeta.terminalReceipt.runId='another-run'},
  raw=>{raw.result.payloads[0].text='APPROVED'}
 ]){
  const a=fixture();
  const raw=JSON.parse(a.cliStdoutBytes.toString('utf8'));update(raw);
  a.cliStdoutBytes=Buffer.from(JSON.stringify(raw));
  a.envelope.claims.cliSha256=hash(a.cliStdoutBytes);resign(a);
  assert.throws(()=>verify(a),/B00106_SINGLE_OPENCLAW_REVIEW_|B00106_OPENCLAW_REVIEW_ORIGIN_/);
 }
});
test('must consume server-origin Supabase nonce once before emitting HMAC',async()=>{
 const consumed=new Set();
 const a=fixture();
 const use=async record=>{
  assert.equal(record.jobId,B006_RECLAIM_BRIDGE);
  assert.equal(record.sourceSha256,a.expectedSourceSha256);
  assert.equal(record.reviewRunId,runId);
  assert.equal(record.nonceSha256,a.expectedNonceSha256);
  if(consumed.has(record.nonceSha256))return false;
  consumed.add(record.nonceSha256);return true;
 };
 const r=await admit({...a,consumeReviewNonceOnce:use});
 assert.equal(r.atomicSupabaseNonceConsumed,true);
 assert.equal(r.windowsHostWitnessRequired,false);
 assert.equal(r.ownerApprovalRecorded,false);
 assert.equal(r.grantsClaim,false);
 assert.equal(r.grantsWorker,false);
 assert.equal(r.grantsAck,false);
 assert.equal(verifyB00106OpenClawReviewReceipt({
  review:r.review,receipt:r.reviewReceipt,nowMs:now,
  serverReviewSecretBase64url:reviewSecret
 }).cryptographicReceiptMacMatched,true);
 await assert.rejects(admit({...fixture(),consumeReviewNonceOnce:use}),
  /REVIEW_NONCE_NOT_ATOMICALLY_CONSUMED/);
});
test('reject missing port, forged insert result, or same signer/review HMAC key',async()=>{
 const a=fixture();
 await assert.rejects(admit(a),/ATOMIC_SUPABASE_CONSUMER_REQUIRED/);
 await assert.rejects(admit({...a,consumeReviewNonceOnce:async()=>false}),
  /REVIEW_NONCE_NOT_ATOMICALLY_CONSUMED/);
 await assert.rejects(admit({...a,consumeReviewNonceOnce:async()=>({inserted:true})}),
  /REVIEW_NONCE_NOT_ATOMICALLY_CONSUMED/);
 await assert.rejects(admit({...a,serverReviewSecretBase64url:key,
  consumeReviewNonceOnce:async()=>true}),/TRANSPORT_AND_REVIEW_KEYS_MUST_BE_DISTINCT/);
});
test('invalid gateway cannot burn the one-shot nonce',async()=>{
 let consumed=0;
 const a=fixture();a.envelope.claims.sourceSha256='0'.repeat(64);
 await assert.rejects(admit({...a,consumeReviewNonceOnce:async()=>{consumed++;return true}}),
  /UNBOUND_OR_EXPIRED_GATEWAY_REVIEW/);
 assert.equal(consumed,0);
});

test('P1: full Gateway response status, run ID, and result envelope are MAC-bound',()=>{
 for(const change of [
  raw=>{raw.status='error'},
  raw=>{raw.status='accepted'},
  raw=>{raw.runId='another-run'},
  raw=>{delete raw.runId},
  raw=>{raw.followUpPayloads=[{text:'not a synchronous review'}]},
  raw=>{raw.result.meta.agentMeta.terminalReceipt.runId='another-run'},
  raw=>{raw.result.meta.agentMeta.model='other-model'},
  raw=>{raw.result.meta.toolSummary.tools=['write']},
  raw=>{raw.result.extra='untrusted'}
 ]){
  const a=fixture();
  const raw=JSON.parse(a.cliStdoutBytes.toString('utf8'));
  change(raw);
  a.cliStdoutBytes=Buffer.from(JSON.stringify(raw));
  a.envelope.claims.cliSha256=hash(a.cliStdoutBytes);
  resign(a);
  assert.throws(()=>verify(a),/B00106_SINGLE_OPENCLAW_REVIEW_/);
 }
 const a=fixture();
 const raw=JSON.parse(a.cliStdoutBytes.toString('utf8'));
 a.cliStdoutBytes=Buffer.from(JSON.stringify(raw.result));
 a.envelope.claims.cliSha256=hash(a.cliStdoutBytes);
 resign(a);
 assert.throws(()=>verify(a),/B00106_SINGLE_OPENCLAW_REVIEW_/);
});
