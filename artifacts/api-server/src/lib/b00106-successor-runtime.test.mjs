import test from 'node:test';
import assert from 'node:assert/strict';
import {createB00106SuccessorBridgeHandler,validateSuccessorRuntimeInput} from './b00106-successor-runtime.mjs';
import {inspectExistingSuccessorDevDsn,connectSuccessorRuntimeWriter} from './b00106-successor-db-client.mjs';
import {isB00106SuccessorLiveEnabled,isB00106SuccessorLifecycleEnabled} from './b00106-successor-runtime-gate.mjs';
import {requireB00106SuccessorHostCheckpoint} from './b00106-successor-checkpoint-client.mjs';

test('release hold blocks all live successor operations including OTP',async()=>{
 assert.equal(isB00106SuccessorLiveEnabled(),false);
 assert.equal(isB00106SuccessorLifecycleEnabled(),false);
 await assert.rejects(connectSuccessorRuntimeWriter(),/WRITER_DEFAULT_OFF/);
 for(const action of ['reserve','claim-initial','preflight','failure','claim-remedial','plan','result','complete','final-readback']){
  const response={set(){return this},status(value){this.code=value;return this},json(value){this.body=value;return this}};
  await createB00106SuccessorBridgeHandler(action)({get body(){throw Error('must deny before reading input')}},response);
  assert.equal(response.code,404);
  assert.equal(response.body.error,'B00106_SUCCESSOR_RUNTIME_DEFAULT_OFF');
 }
 assert.throws(()=>createB00106SuccessorBridgeHandler('ack'),/OPERATION_NOT_MOUNTED/);
 assert.throws(()=>createB00106SuccessorBridgeHandler('accept'),/OPERATION_NOT_MOUNTED/);
});
test('producer accepts no caller authority, or arbitrary job or command fields',()=>{
 for(const phase of ['reserve','claim-initial','claim-remedial','preflight','complete','final-readback']){
  assert.equal(validateSuccessorRuntimeInput(phase,{}),undefined);
  assert.throws(()=>validateSuccessorRuntimeInput(phase,{consent:true}),/CALLER_AUTHORITY_FORBIDDEN/);
 }
 const native={workerRun:{receipt:'fixture'},observation:{},leaseToken:'10000000-0000-4000-8000-000000000011'};
 for(const phase of ['failure','plan','result']){
  assert.equal(validateSuccessorRuntimeInput(phase,native),native);
  assert.throws(()=>validateSuccessorRuntimeInput(phase,{...native,jobId:'foreign'}),/NATIVE_EVIDENCE_REQUIRED/);
  assert.throws(()=>validateSuccessorRuntimeInput(phase,{...native,leaseToken:'unbound'}),/NATIVE_EVIDENCE_REQUIRED/);
 }
 assert.throws(()=>requireB00106SuccessorHostCheckpoint({oldWorkerExclusionVerified:true,dbObservedAt:new Date().toISOString()}),/AUTHENTICATED_CURRENT_HOST_REQUIRED/);
});
test('writer DSN is exact existing DEV scope and never returns password',()=>{
 const expected={host:'db.xssrfshdrtdfupgqwfdw.supabase.co',port:5432,database:'postgres',user:'postgres'};
 for(const url of ['postgresql://postgres:synthetic@db.xssrfshdrtdfupgqwfdw.supabase.co:5432/postgres','postgres://postgres.xssrfshdrtdfupgqwfdw:synthetic@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=verify-full']){
  assert.deepEqual(inspectExistingSuccessorDevDsn(url),expected);
 }
 for(const url of ['postgres://postgres:synthetic@db.production.supabase.co:5432/postgres','postgres://postgres.other:synthetic@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres','postgres://postgres:synthetic@db.xssrfshdrtdfupgqwfdw.supabase.co:5432/postgres?sslmode=disable','postgres://postgres:synthetic@db.xssrfshdrtdfupgqwfdw.supabase.co:5432/other']){
  assert.throws(()=>inspectExistingSuccessorDevDsn(url),/EXACT_EXISTING_CST_DEV_ENDPOINT_REQUIRED/);
 }
});

test('administrative receipt binds all seven archived files, exact candidate and runtime configuration',async()=>{
 const {inspectAdministrativeExclusion,HISTORICAL_FILES,loadSuccessorRootPlan}=await import('../../../../scripts/dev/b00106-successor-host-checkpoint.mjs');
 const {canonicalJson,evidenceHash}=await import('./b00106-openai-solution.mjs');
 const {POSTNATIVE_SOURCE,POSTNATIVE_RUN}=await import('./b00106-postnative-recovery.mjs');
 const {B006_RECLAIM_BRIDGE}=await import('./b00106-noeffect-reclaim.mjs');
 const config={sourceCommit:'a'.repeat(40),provider:'openai',releaseId:'fixture-release',model:'fixture-model',node:'C:\\node\\node.exe'};
 const plan={kind:'B00106_SUCCESSOR_ACTIVATION_PLAN',version:1,environment:'CST-DEV',candidateSha:config.sourceCommit,mergeSha:'b'.repeat(40),
  successorId:'10000000-0000-4000-8000-000000000011',config};
 const receipt={kind:'B00106_ADMINISTRATIVE_EXCLUSION_RECEIPT',version:1,environment:'CST-DEV',host:'DELL',parentBridgeId:B006_RECLAIM_BRIDGE,
  originalNativeRunId:POSTNATIVE_RUN,frozenSourceCommit:POSTNATIVE_SOURCE,successorId:plan.successorId,candidateSha:plan.candidateSha,mergeSha:plan.mergeSha,
  configSha256:evidenceHash(config),policy:'PERMANENT_OLD_OPERATION_NO_GO_V1',historicalFiles:HISTORICAL_FILES,archiveManifestSha256:evidenceHash(HISTORICAL_FILES),
  adminObservationId:'synthetic-test-only',verifiedAt:new Date().toISOString(),oldProcessCount:0,oldServiceCount:0,protectedArchiveAclVerified:true,
  oldExecutionAdmissionRevoked:true,adminReadbackVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const inspect=(r,p=plan,hashes=HISTORICAL_FILES)=>inspectAdministrativeExclusion({plan:{...p,exclusionReceiptSha256:evidenceHash(canonicalJson(r)+'\n')},receipt:r,archiveHashes:hashes});
 assert.equal(Object.keys(HISTORICAL_FILES).length,7);
 assert.equal(inspect(receipt).administrativeCustodyRequired,true);
 for(const change of [{oldProcessCount:1},{oldExecutionAdmissionRevoked:false},{protectedArchiveAclVerified:false},{adminReadbackVerified:false},{grantsAck:true}]){
  assert.throws(()=>inspect({...receipt,...change}),/ADMINISTRATIVE_EXCLUSION_RECEIPT_REQUIRED/);
 }
 assert.throws(()=>inspect(receipt,{...plan,config:{...config,model:'changed'}}),/ADMINISTRATIVE_EXCLUSION_RECEIPT_REQUIRED/);
 assert.throws(()=>inspect(receipt,plan,{...HISTORICAL_FILES,'original.json':'c'.repeat(64)}),/ADMINISTRATIVE_EXCLUSION_RECEIPT_REQUIRED/);
 await assert.rejects(loadSuccessorRootPlan(),/ROOT_DEFAULT_OFF/);
});
