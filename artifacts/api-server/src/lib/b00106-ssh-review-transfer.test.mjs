import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import './b00106-owner-review-host-manifest.test.mjs';
import {packB00106SignedReviewForSsh as pack,
 admitB00106SignedReviewFromSsh as accept} from './b00106-ssh-review-transfer.mjs';
process.env.NODE_ENV='test';
const keyA=Buffer.alloc(32,9).toString('base64url');
const keyB=Buffer.alloc(32,8).toString('base64url');
const sourceBytes=Buffer.from('VERIFIED B00106 SOURCE TEXT '.repeat(9));
const sourceSha256=createHash('sha256').update(sourceBytes).digest('hex');
const stdout=Buffer.from(JSON.stringify({payloads:[{text:'read only result'}],
 meta:{aborted:false}}));
const nonceSha256='a'.repeat(64);
const envelope={claims:{sourceSha256,nonceSha256,
 reviewRunId:'4b311293-aef8-432e-827a-a74813b2f18b'},
 gatewayMacBase64url:keyA};
const capture={kind:'B00106_ONE_OPENCLAW_GATEWAY_CAPTURED_SOURCE_ONLY',
 envelope,cliStdoutBytes:stdout,sourceBytes,
 expectedSourceSha256:sourceSha256,expectedNonceSha256:nonceSha256,
 ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,
 grantsAck:false,releaseDecision:'NO_GO',
 processExitObservedByGateway:true,executableHashesPinned:true,
 windowsWitnessRequired:false};
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'true',
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false'};
const ok={kind:'B00106_ONE_OPENCLAW_REVIEW_HMAC_SOURCE_CANDIDATE',
 atomicSupabaseNonceConsumed:true,ownerApprovalRecorded:false,
 grantsClaim:false,grantsWorker:false,grantsAck:false,
 releaseDecision:'NO_GO_OWNER_GOOGLE_OTP_AND_EXECUTION_SEPARATE',
 review:{reviewer:'cst-engineering-reviewer',scope:'SOURCE_ONLY'},
 reviewReceipt:{test:'source-only'}};
const payload=pack(capture);
const opts={payload,sourceBytes,gatewayKeyBase64url:keyA,
 serverReviewSecretBase64url:keyB,env,nonceConsumer:async()=>true,
 admit:async()=>ok};
test('transport contains no source bytes, secrets, keys or user claims',()=>{
 assert.deepEqual(Object.keys(payload).sort(),[
  'cliStdoutBase64url','envelope','kind','nonceSha256','sourceSha256']);
 assert.equal(payload.kind,'B00106_SIGNED_SOURCE_REVIEW_SSH_TRANSFER_V1');
 assert.equal(Object.hasOwn(payload,'gatewayKeyBase64url'),false);
 assert.equal(Object.hasOwn(payload,'sourceBytes'),false);
 assert.equal(Buffer.from(payload.cliStdoutBase64url,'base64url').toString(),stdout.toString());
});
test('disabled/PROD never calls injected transport or database',async()=>{
 for(const bad of [{...env,NODE_ENV:'production'}, {...env,APP_ENV:'production'},
  {...env,B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'false'},
  {...env,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'}]){
  let called=0;
  await assert.rejects(accept({...opts,env:bad,admit:async()=>{called++;return ok}}),
   /DEFAULT_OFF_OR_PROD/);
  assert.equal(called,0);
 }
});
test('server refuses wrong source, changed digest, extra fields or malformed bytes',async()=>{
 const variants=[{sourceBytes:Buffer.from('other source')},
  {payload:{...payload,sourceSha256:'b'.repeat(64)}},
  {payload:{...payload,nonceSha256:'c'.repeat(64)}},
  {payload:{...payload,extra:'forbidden'}},
  {payload:{...payload,cliStdoutBase64url:'!!!!'}}];
 for(const changes of variants){
  let calls=0;
  await assert.rejects(accept({...opts,...changes,admit:async()=>{
   calls++;return ok}}),/SERVER_PINNED_SOURCE_AND_PAYLOAD_REQUIRED/);
  assert.equal(calls,0);
 }
});
test('server refuses identical, missing, malformed root-held secrets',async()=>{
 for(const changes of [{serverReviewSecretBase64url:keyA},
  {gatewayKeyBase64url:'bad'},
  {serverReviewSecretBase64url:'x'}]){
  await assert.rejects(accept({...opts,...changes}),
   /DISTINCT_ROOT_HELD_SIGNING_KEYS_REQUIRED/);
 }
});
test('source-only review is passed to admission and cannot authorize worker',async()=>{
 let calls=0;
 const admitted=await accept({...opts,admit:async args=>{
  calls++;assert.equal(args.envelope,envelope);
  assert.deepEqual(args.sourceBytes,sourceBytes);
  assert.deepEqual(args.cliStdoutBytes,stdout);
  assert.equal(args.gatewayKeyBase64url,keyA);
  assert.equal(args.serverReviewSecretBase64url,keyB);
  assert.equal(args.expectedNonceSha256,nonceSha256);
  assert.equal(args.expectedSourceSha256,sourceSha256);
  return ok;
 }});
 assert.equal(calls,1);
 assert.equal(admitted.kind,'B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY');
 assert.deepEqual(admitted.review,ok.review);
 assert.equal(admitted.releaseDecision,'NO_GO');
 assert.equal(admitted.ownerApprovalRecorded,false);
 assert.equal(admitted.grantsClaim,false);
 assert.equal(admitted.grantsWorker,false);
 assert.equal(admitted.grantsAck,false);
});
test('forged success without atomic nonce, or false Owner/worker flags fail closed',async()=>{
 for(const bad of [{...ok,atomicSupabaseNonceConsumed:false},
  {...ok,grantsWorker:true},{...ok,ownerApprovalRecorded:true},
  {...ok,releaseDecision:'GO'},{...ok,grantsAck:true}]){
  await assert.rejects(accept({...opts,admit:async()=>bad}),
   /SOURCE_ONLY_DURABLE_ADMISSION_REQUIRED/);
 }
});
test('capture cannot be packed when role or authorization asserts success',()=>{
 for(const bad of [{...capture,grantsWorker:true},
  {...capture,ownerApprovalRecorded:true},{...capture,releaseDecision:'GO'},
  {...capture,processExitObservedByGateway:false},
  {...capture,executableHashesPinned:false},
  {...capture,windowsWitnessRequired:true},
  {...capture,sourceBytes:Buffer.from('modified source')},
  {...capture,cliStdoutBytes:'invalid'}]){
  assert.throws(()=>pack(bad),/AUTHENTICATED_GATEWAY_CAPTURE_REQUIRED/);
 }
});
test('failure to admit propagates and is never a source-only PASS',async()=>{
 await assert.rejects(accept({...opts,admit:async()=>{
  throw Error('NONCE_ALREADY_CONSUMED');
 }}),/NONCE_ALREADY_CONSUMED/);
});
