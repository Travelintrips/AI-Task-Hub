import test from 'node:test';
import assert from 'node:assert/strict';
import {createB00106SuccessorBridgeHandler,validateSuccessorRuntimeInput} from './b00106-successor-runtime.mjs';
import {inspectExistingSuccessorDevDsn,connectSuccessorRuntimeWriter} from './b00106-successor-db-client.mjs';
import {isB00106SuccessorLiveEnabled,isB00106SuccessorLifecycleEnabled,successorReleaseConfigured,successorReleaseRequested} from './b00106-successor-runtime-gate.mjs';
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

test('administrative receipt binds all ten archived files, actual archive digest, retirement and exact reviewed config',async()=>{
 const {inspectAdministrativeExclusion,HISTORICAL_FILES,loadSuccessorRootPlan}=await import('../../../../scripts/dev/b00106-successor-host-checkpoint.mjs');
 const {canonicalJson,evidenceHash}=await import('./b00106-openai-solution.mjs');
 const {POSTNATIVE_SOURCE,POSTNATIVE_RUN}=await import('./b00106-postnative-recovery.mjs');
 const {B006_RECLAIM_BRIDGE}=await import('./b00106-noeffect-reclaim.mjs');
 const {HISTORICAL_ARCHIVE_FILES,RETIRED_MANAGED_SOURCE_FILES,DELL_ARCHIVE_MANIFEST_SHA256,inspectDellManagedRetirement}=await import('../../../../scripts/dev/b00106-dell-managed-retirement.mjs');
 const order=['attempt1.json','initial-first-lease-0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c.json','initial-instruction.json','initial-intent.json','initial-native.capture.json','initial-native.receipt.json','initial-native.stdout.json','initial-native-intent.json','initial-reclaim-stage-intent.json','original.json'];
 const identity={version:1,host:'DELL',parentBridgeId:B006_RECLAIM_BRIDGE,originalNativeRunId:POSTNATIVE_RUN,frozenSourceCommit:POSTNATIVE_SOURCE};
 const flags={grantsClaim:false,grantsExecution:false,grantsAck:false,releaseDecision:'NO_GO'};
 const archiveBytes=Buffer.from(JSON.stringify({kind:'B00106_HISTORICAL_ARCHIVE_READBACK_V1',...identity,
  files:Object.fromEntries(order.map(n=>[n,HISTORICAL_ARCHIVE_FILES[n]])),protectedArchiveAclVerified:true,originalPreserved:true,oldExecutionAdmissionRevoked:false,...flags})+'\n');
 assert.equal(evidenceHash(archiveBytes),DELL_ARCHIVE_MANIFEST_SHA256);
 const retired={kind:'B00106_MANAGED_SOURCE_RETIREMENT_V1',...identity,archiveManifestSha256:DELL_ARCHIVE_MANIFEST_SHA256,
  sourceFiles:RETIRED_MANAGED_SOURCE_FILES,legacyManagedPathAbsent:true,protectedSourceAclVerified:true,originalEvidencePreserved:true,
  oldProcessCount:0,oldServiceCount:0,exactEnabledTaskCount:0,scope:'MANAGED_EXECUTION_ONLY',arbitraryOsExecutionExcluded:false,...flags};
 const retirementBytes=Buffer.from(JSON.stringify(retired)+'\n');
 const evidence={archiveBytes,archiveHashes:HISTORICAL_ARCHIVE_FILES,retirementBytes};
 assert.equal(inspectDellManagedRetirement(evidence).authorityAuthenticated,false);
 for(const c of [{legacyManagedPathAbsent:false},{arbitraryOsExecutionExcluded:true},{protectedSourceAclVerified:false},{sourceFiles:{}},{exactEnabledTaskCount:1}]){
  assert.throws(()=>inspectDellManagedRetirement({...evidence,retirementBytes:Buffer.from(JSON.stringify({...retired,...c}))}),/EXACT_MANAGED_RETIREMENT_REQUIRED/);
 }
 const config={sourceCommit:'a'.repeat(40),provider:'openai',releaseId:'fixture-release',model:'fixture-model',node:'C:\\node\\node.exe'};
 const plan={kind:'B00106_SUCCESSOR_ACTIVATION_PLAN',version:1,environment:'CST-DEV',candidateSha:config.sourceCommit,mergeSha:'b'.repeat(40),
  successorId:'10000000-0000-4000-8000-000000000011',config};
 const receipt={kind:'B00106_ADMINISTRATIVE_EXCLUSION_RECEIPT',version:1,environment:'CST-DEV',host:'DELL',parentBridgeId:B006_RECLAIM_BRIDGE,
  originalNativeRunId:POSTNATIVE_RUN,frozenSourceCommit:POSTNATIVE_SOURCE,successorId:plan.successorId,candidateSha:plan.candidateSha,mergeSha:plan.mergeSha,
  configSha256:evidenceHash(config),policy:'MANAGED_LEGACY_OPERATION_PERMANENT_NO_GO_V1',historicalFiles:HISTORICAL_FILES,archiveManifestSha256:evidenceHash(HISTORICAL_FILES),
  dellArchiveManifestSha256:DELL_ARCHIVE_MANIFEST_SHA256,dellRetirementManifestSha256:evidenceHash(retirementBytes),exclusionScope:'MANAGED_EXECUTION_ONLY',arbitraryOsExecutionExcluded:false,
  adminObservationId:'synthetic-test-only',verifiedAt:new Date().toISOString(),oldProcessCount:0,oldServiceCount:0,protectedArchiveAclVerified:true,
  oldExecutionAdmissionRevoked:true,adminReadbackVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const inspect=(r,p=plan,hashes=HISTORICAL_ARCHIVE_FILES)=>inspectAdministrativeExclusion({...evidence,plan:{...p,exclusionReceiptSha256:evidenceHash(canonicalJson(r)+'\n')},receipt:r,archiveHashes:hashes});
 assert.equal(Object.keys(HISTORICAL_FILES).length,7);
 assert.equal(inspect(receipt).administrativeCustodyRequired,true);
 for(const change of [{oldProcessCount:1},{oldExecutionAdmissionRevoked:false},{protectedArchiveAclVerified:false},{adminReadbackVerified:false},{grantsAck:true}]){
  assert.throws(()=>inspect({...receipt,...change}),/ADMINISTRATIVE_EXCLUSION_RECEIPT_REQUIRED/);
 }
 assert.throws(()=>inspect(receipt,{...plan,config:{...config,model:'changed'}}),/ADMINISTRATIVE_EXCLUSION_RECEIPT_REQUIRED/);
 assert.throws(()=>inspect(receipt,plan,{...HISTORICAL_ARCHIVE_FILES,'original.json':'c'.repeat(64)}),/OWNER_ARCHIVE_MANIFEST_CHANGED/);
 assert.throws(()=>inspect({...receipt,dellRetirementManifestSha256:'c'.repeat(64)}),/ADMINISTRATIVE_EXCLUSION_RECEIPT_REQUIRED/);
 assert.throws(()=>inspectAdministrativeExclusion({plan,receipt,archiveHashes:HISTORICAL_ARCHIVE_FILES,archiveBytes}),/EXACT_BYTES_REQUIRED/);
 await assert.rejects(loadSuccessorRootPlan(),/ROOT_DEFAULT_OFF/);
});

 test('explicit successor release requires every historical flag OFF and cannot be activated by fixtures',()=>{
 const flags=['B00106_RECOVERY_OTP_HTTP_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_ENABLED','AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED','AI_TASK_DEV_B00106_RETRY1_ENABLED','B00106_OWNER_IDENTITY_OTP_ENABLED','B00106_REVIEW_RENEWAL_ENABLED','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'];
 const e={NODE_ENV:'development',APP_ENV:'development',PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',B00106_SUCCESSOR_RELEASE_ENABLED:'true',
  B00106_SUCCESSOR_RUNTIME_ENABLED:'true',B00106_SUCCESSOR_OTP_HTTP_ENABLED:'true',B00106_SUCCESSOR_LIFECYCLE_ENABLED:'true',AI_TASK_DEV_B00106_ENABLED:'true',
  B00106_SUCCESSOR_REVIEW_PR:'435',B00106_SUCCESSOR_REVIEW_HEAD:'a'.repeat(40),B00106_SUCCESSOR_REVIEW_MERGE:'b'.repeat(40),AI_TASK_BRIDGE_TOKEN:'p'.repeat(40),AI_TASK_BRIDGE_ACK_TOKEN:'r'.repeat(40),
  ...Object.fromEntries(flags.map(k=>[k,'false']))};
 assert.equal(successorReleaseConfigured(e),true);assert.equal(isB00106SuccessorLiveEnabled(e),false);
 for(const k of flags){assert.equal(successorReleaseConfigured({...e,[k]:'true'}),false);assert.equal(successorReleaseConfigured({...e,[k]:undefined}),false)}
 assert.equal(successorReleaseConfigured({...e,B00106_SUCCESSOR_RELEASE_ENABLED:'false'}),false);
 assert.equal(successorReleaseConfigured({...e,AI_TASK_BRIDGE_ACK_TOKEN:e.AI_TASK_BRIDGE_TOKEN}),false);
 assert.equal(successorReleaseRequested({...e,APP_ENV:'production'}),false);
});
