import test from 'node:test';
import assert from 'node:assert/strict';
import {createB00106SuccessorBridgeHandler,validateSuccessorRuntimeInput} from './b00106-successor-runtime.mjs';
import {inspectExistingSuccessorDevDsn,connectSuccessorRuntimeWriter} from './b00106-successor-db-client.mjs';
import {isB00106SuccessorLiveEnabled,isB00106SuccessorLifecycleEnabled,successorReleaseConfigured,successorReleaseRequested,replacementRefreshConfigured} from './b00106-successor-runtime-gate.mjs';
import {requireB00106SuccessorHostCheckpoint} from './b00106-successor-checkpoint-client.mjs';

// This file exercises an explicit test-only fixture seam; set its guard context
// rather than depending on the developer shell or a particular Node test runner.
process.env.NODE_ENV='test';
process.env.APP_ENV='development';
process.env.NODE_TEST_CONTEXT='child-v8';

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
 const refresh={...e,B00106_REPLACEMENT_RUNTIME_ENABLED:'true',B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED:'true',
  B00106_SUCCESSOR_OTP_HTTP_ENABLED:'false',B00106_SUCCESSOR_SOURCE_MERGE:'c'.repeat(40)};
 assert.equal(successorReleaseConfigured(refresh),true);
 assert.equal(successorReleaseConfigured({...refresh,B00106_SUCCESSOR_OTP_HTTP_ENABLED:'true'}),false);
 assert.equal(successorReleaseConfigured({...refresh,B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED:'false'}),false);
 assert.equal(successorReleaseRequested({...e,APP_ENV:'production'}),false);
});

test('replacement refresh checkpoint gate is separate from legacy OTP and keeps global workers OFF',()=>{
 const flags=['B00106_RECOVERY_OTP_HTTP_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_ENABLED','AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED','AI_TASK_DEV_B00106_RETRY1_ENABLED','B00106_OWNER_IDENTITY_OTP_ENABLED','B00106_REVIEW_RENEWAL_ENABLED','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'];
 const base={NODE_ENV:'development',APP_ENV:'development',PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',B00106_SUCCESSOR_RELEASE_ENABLED:'true',
  B00106_SUCCESSOR_RUNTIME_ENABLED:'true',B00106_SUCCESSOR_OTP_HTTP_ENABLED:'false',B00106_SUCCESSOR_LIFECYCLE_ENABLED:'true',AI_TASK_DEV_B00106_ENABLED:'true',
  B00106_SUCCESSOR_REVIEW_PR:'517',B00106_SUCCESSOR_REVIEW_HEAD:'a'.repeat(40),B00106_SUCCESSOR_REVIEW_MERGE:'b'.repeat(40),
  B00106_REPLACEMENT_RUNTIME_ENABLED:'true',B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED:'true',AI_TASK_DEV_B00106_EXECUTE:'true',
  B00106_SUCCESSOR_RECEIVER_EXECUTE:'true',AI_TASK_DEV_B00106_WORKER_EXECUTE:'false',AI_DISPATCHER_ENABLED:'false',
  AI_DEV_SAFE_WORKERS_ENABLED:'false',AI_PRODUCTION_WORKERS_ALLOWED:'false',AI_TASK_BRIDGE_TOKEN:'p'.repeat(40),AI_TASK_BRIDGE_ACK_TOKEN:'r'.repeat(40),
  ...Object.fromEntries(flags.map(k=>[k,'false']))};
 assert.equal(replacementRefreshConfigured(base),true);
 for(const [key,value] of [['B00106_SUCCESSOR_OTP_HTTP_ENABLED','true'],['AI_TASK_DEV_B00106_EXECUTE','false'],
  ['B00106_SUCCESSOR_RECEIVER_EXECUTE','false'],['AI_TASK_DEV_B00106_WORKER_EXECUTE','true'],
  ['AI_DISPATCHER_ENABLED','true'],['AI_DEV_SAFE_WORKERS_ENABLED','true'],['AI_PRODUCTION_WORKERS_ALLOWED','true'],
  ['B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED','false']]) assert.equal(replacementRefreshConfigured({...base,[key]:value}),false,key);
});

test('independent observer verifies history before taking the actual final snapshot; no timestamp refresh or authority change',async()=>{
 const {collectFreshObserverFactsFixture}=await import('../../../../scripts/dev/b00106-successor-host-checkpoint.mjs');
 const {B006_BATCH,B006_JOB}=await import('./b00106-openai-solution.mjs');
 const {B006_RECLAIM_BRIDGE:parent,B006_RECLAIM_CALLBACK}=await import('./b00106-noeffect-reclaim.mjs');
 const {inspectSuccessorHostCheckpoint}=await import('./b00106-successor-checkpoint-client.mjs');
 const {PARENT_GUARD_SOURCE_SHA}=await import('./b00106-parent-database-fence.mjs');
 const h=x=>x.repeat(64),now=Date.now(),stamp=n=>new Date(now+n).toISOString();
 const parentFacts={id:parent,batchStatus:'PENDING',bridgeStatus:'BLOCKED',source:'OPENCLAW',
  externalId:'batch:'+B006_BATCH+':job:'+B006_JOB,owner:'gpt02-dev',expectedCallbackId:B006_RECLAIM_CALLBACK,
  hasCallback:false,hasResult:false,leaseExpired:true,eventCount:13,claimCount:3,terminalCount:0,activeSessions:0,
  outboxStatus:'DELIVERED',dbObservedAt:stamp(-8000),parentRowSha256:h('a'),historySha256:h('b'),oldFenceSha256:h('c')};
 const history={parentFacts,historicalReceiptSha256:h('d')};
 const snapshot={scopePolicyVerified:true,databaseFenceVerified:true,guardSourceSha256:PARENT_GUARD_SOURCE_SHA,
  parentFacts:{...parentFacts,dbObservedAt:stamp(-1000)},
  predecessor:{kind:'B00106_SUCCESSOR_ORIGINAL_PREDECESSOR_READBACK',predecessorBridgeId:'11a51a2c-05f6-4a4f-972a-6b88f19b6e7d',
   predecessorJobKey:'B001-05',originalPredecessorProofMatched:true,acceptanceSha256:h('e'),dbObservedAt:stamp(-500)},
  successor:null,reservation:null};
 const order=[];
 const run=(hist=history,current=snapshot)=>collectFreshObserverFactsFixture({
  readHistorical:async()=>{order.push('historical');return hist},
  readSnapshot:async()=>{order.push('fresh');return current}});
 const r=await run();
 assert.deepEqual(order,['historical','fresh']);
 assert.equal(r.snapshot,snapshot);
 assert.equal(r.snapshot.parentFacts.dbObservedAt,stamp(-1000));
 assert.equal(r.historicalReceiptSha256,history.historicalReceiptSha256);
 const proof={kind:'B00106_SUCCESSOR_HOST_CHECKPOINT_V1',version:1,environment:'CST-DEV',
  candidateSha:'a'.repeat(40),mergeSha:'b'.repeat(40),configSha256:h('f'),successorId:'10000000-0000-4000-8000-000000000011',
  parentFacts:r.snapshot.parentFacts,predecessor:r.snapshot.predecessor,historicalReceiptSha256:r.historicalReceiptSha256,
  exclusionSha256:h('1'),oldWorkerExclusionVerified:true,oldWorkerExclusionScope:'MANAGED_EXECUTION_ONLY',databaseFenceVerified:true,
  guardSourceSha256:PARENT_GUARD_SOURCE_SHA,scopePolicyVerified:true,independentDbAuthenticated:true,successor:null,reservation:null,
  dbObservedAt:r.snapshot.parentFacts.dbObservedAt,grantsClaim:false,grantsExecution:false,grantsAck:false};
 assert.equal(inspectSuccessorHostCheckpoint(proof,now).dbObservedAt,stamp(-1000));
 // Existing freshness still fails after five seconds; no restamping.
 assert.throws(()=>inspectSuccessorHostCheckpoint(proof,now+5000),/EXACT_FRESH_PROOF_REQUIRED/);
 assert.throws(()=>requireB00106SuccessorHostCheckpoint(proof,now),/AUTHENTICATED_CURRENT_HOST_REQUIRED/);
 for(const key of ['parentRowSha256','historySha256','oldFenceSha256']){
  await assert.rejects(run(history,{...snapshot,parentFacts:{...snapshot.parentFacts,[key]:h('2')}}),/PARENT_NOT_EXCLUDED_OR_CHANGED/);
 }
 for(const change of [{scopePolicyVerified:false},{databaseFenceVerified:false}]){
  await assert.rejects(run(history,{...snapshot,...change}),/QUARANTINED_PARENT_REQUIRED/);
 }
 await assert.rejects(run(history,{...snapshot,parentFacts:{...snapshot.parentFacts,dbObservedAt:stamp(-9000)}}),/HISTORICAL_CURRENT_BINDING_REQUIRED/);
 await assert.rejects(run({...history,historicalReceiptSha256:'invalid'}),/HISTORICAL_CURRENT_BINDING_REQUIRED/);
 let freshCalled=false;
 await assert.rejects(collectFreshObserverFactsFixture({readHistorical:async()=>{throw Error('invalid old signature')},
  readSnapshot:async()=>{freshCalled=true;return snapshot}}),/invalid old signature/);
 assert.equal(freshCalled,false);
});

test('BLOCKED reservation checkpoint has a distinct shape and cannot authorize lifecycle or OTP',async()=>{
 const {inspectReplacementBlockedReservationCheckpoint,inspectReplacementOtpHostCheckpoint,inspectReplacementStateHostCheckpoint,
  requireCurrentBlockedReservationAuthorization,requireCurrentReplacementStateAuthorization,requireCurrentReplacementOtpAuthorization,
  readB00106ReplacementBlockedReservationCheckpoint}=await import('./b00106-successor-checkpoint-client.mjs');
 const {replacementIdentity,REPLACEMENT_ID,REPLACEMENT_ACTION,REPLACEMENT_SCOPE_SHA256}=await import('./b00106-replacement-generation.mjs');
 const {evidenceHash}=await import('./b00106-openai-solution.mjs');
 const identity=replacementIdentity(),h=x=>x.repeat(64),candidateSha='a'.repeat(40),mergeSha='b'.repeat(40);
 const now=Date.now(),dbObservedAt=new Date(now).toISOString(),archivedDispositionAt=new Date(now-1000).toISOString();
 const manifest={kind:'B00106_REPLACEMENT_AUTHORIZATION_MANIFEST',version:1,...identity,action:REPLACEMENT_ACTION,
  archivedReceiptId:'fa93ffdf-55dd-4739-b733-2f8924ecec02',candidateSha,archiveScopeSha256:REPLACEMENT_SCOPE_SHA256,
  archivedReceiptSha256:h('1'),archivedJobSha256:h('2'),archivedHistorySha256:h('3'),originalEventsSha256:h('4'),
  parentRowSha256:h('5'),parentHistorySha256:h('6'),parentFenceSha256:h('7'),predecessorAcceptanceSha256:h('8'),
  reviewEvidenceSha256:h('9'),exclusionSha256:h('a')};
 const manifestSha256=evidenceHash(manifest);
 const absent={kind:'B00106_REPLACEMENT_BLOCKED_RESERVATION_CHECKPOINT_V1',version:1,environment:'CST-DEV',successorId:REPLACEMENT_ID,
  candidateSha,mergeSha,configSha256:h('b'),manifest,manifestSha256,dbObservedAt,archivedDispositionAt,rootCustodyVerified:true,
  historicalExclusionVerified:true,reviewVerified:true,independentDbAuthenticated:true,scopePolicyVerified:true,databaseFenceVerified:true,
  replacementAbsenceVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const a=inspectReplacementBlockedReservationCheckpoint(absent,now);
 assert.equal(a.replacementAbsenceVerified,true);
 const payload={...manifest,...identity,kind:'B00106_SUCCESSOR_RESERVED',version:1,scope:'CST-DEV-B00106-REPLACEMENT',
  authorizationManifestSha256:manifestSha256,confirmationRecordSha256:h('c'),consentSha256:h('d'),issueNonceSha256:h('e'),
  issuedAt:new Date(now-5000).toISOString(),confirmedAt:new Date(now-4000).toISOString(),expiresAt:new Date(now+1000).toISOString(),
  historySha256:manifest.parentHistorySha256,oldFenceSha256:manifest.parentFenceSha256,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const reservation={identity,payload,reservationSha256:evidenceHash(payload),receiptId:'fa93ffdf-55dd-4739-b733-2f8924ecec03',
  grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const present={...absent,replacementAbsenceVerified:false,replacementStatus:'BLOCKED',reservation};
 const b=inspectReplacementBlockedReservationCheckpoint(present,now);
 assert.equal(b.replacementStatus,'BLOCKED');
 for(const status of ['RUNNING','FAILED','WAITING_FOR_ACK','COMPLETED'])
  assert.throws(()=>inspectReplacementBlockedReservationCheckpoint({...present,replacementStatus:status},now),/EXACT_REPLACEMENT_RESERVATION_REQUIRED/);
 for(const change of [{environment:'CST-PROD'},{grantsClaim:true},{grantsAck:true},{historicalExclusionVerified:false},{databaseFenceVerified:false}])
  assert.throws(()=>inspectReplacementBlockedReservationCheckpoint({...absent,...change},now),/EXACT_REPLACEMENT_OTP_CHECKPOINT_REQUIRED/);
 assert.throws(()=>inspectReplacementBlockedReservationCheckpoint(absent,now+5001),/EXACT_REPLACEMENT_OTP_CHECKPOINT_REQUIRED/);
 assert.throws(()=>inspectReplacementOtpHostCheckpoint(a,now),/EXACT_REPLACEMENT_OTP_CHECKPOINT_REQUIRED/);
 assert.throws(()=>inspectReplacementStateHostCheckpoint(b,now),/EXACT_REPLACEMENT_OTP_CHECKPOINT_REQUIRED/);
 assert.throws(()=>requireCurrentBlockedReservationAuthorization({checkpoint:a,now}),/AUTHENTICATED_BLOCKED_RESERVATION_REQUIRED/);
 assert.throws(()=>requireCurrentReplacementStateAuthorization({checkpoint:b,now}),/AUTHENTICATED_CURRENT_REPLACEMENT_STATE_REQUIRED/);
 assert.throws(()=>requireCurrentReplacementOtpAuthorization({checkpoint:a,now}),/AUTHENTICATED_CURRENT_REPLACEMENT_OTP_REQUIRED/);
 await assert.rejects(readB00106ReplacementBlockedReservationCheckpoint(),/BLOCKED_RESERVATION_DEFAULT_OFF/);
});

test('replacement refresh after locked read preserves the exact reservation, rejects changed scope',async()=>{
 const {assertReplacementLockedRefresh}=await import('./b00106-successor-lifecycle.mjs');
 const base={checkpoint:{replacementStatus:'BLOCKED',dbObservedAt:'2026-12-22T11:40:00.000Z'},
  manifestSha256:'a'.repeat(64),reservation:{receiptId:'receipt',reservationSha256:'b'.repeat(64),refreshConsumption:{proofSha256:'c'.repeat(64)}}};
 const after={...base,checkpoint:{...base.checkpoint,dbObservedAt:'2026-12-22T11:40:06.000Z'}};
 const locked={lockedStatus:'BLOCKED',lockedReceiptId:'receipt',lockedReservationHash:'b'.repeat(64)};
 assert.equal(assertReplacementLockedRefresh({before:base,after,...locked}),after);
 for(const bad of [{...after,manifestSha256:'d'.repeat(64)},{...after,checkpoint:{...after.checkpoint,replacementStatus:'RUNNING'}},
  {...after,reservation:{...after.reservation,receiptId:'other'}},{...after,reservation:{...after.reservation,refreshConsumption:{proofSha256:'e'.repeat(64)}}}]){
  assert.throws(()=>assertReplacementLockedRefresh({before:base,after:bad,...locked}),/LIVE_REPLACEMENT_HOST_STATE_CHANGED/);
 }
 assert.throws(()=>assertReplacementLockedRefresh({before:base,after,...locked,lockedReceiptId:'other'}),/LIVE_REPLACEMENT_HOST_STATE_CHANGED/);
 const {readFileSync}=await import('node:fs');
 const lifecycle=readFileSync(new URL('./b00106-successor-lifecycle.mjs',import.meta.url),'utf8');
 const checkpoint=readFileSync(new URL('./b00106-successor-checkpoint-client.mjs',import.meta.url),'utf8');
 assert.ok(lifecycle.indexOf('const refreshed=await refreshAuthority()')>lifecycle.indexOf('const s=await load(c,config,{lock:true'));
 assert.match(checkpoint,/Math\.abs\(now-Date\.parse\(checkpoint\.dbObservedAt\)\)>5000\)deny\('AUTHENTICATED_CURRENT_REPLACEMENT_STATE_REQUIRED'\)/);
});
