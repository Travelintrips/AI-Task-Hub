import test from 'node:test';
import assert from 'node:assert/strict';

test('refresh ledger checkpoint reconstructs exact reservation SHA pins without runtime grants',async()=>{
 const {inspectReplacementBlockedReservationCheckpoint,requireReplacementRefreshRuntimePins,
  requireCurrentBlockedReservationAuthorization}=await import('./b00106-successor-checkpoint-client.mjs');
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

 const scope={authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
  maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false};
 const payload={...manifest,...identity,kind:'B00106_SUCCESSOR_RESERVED',version:2,scope:'CST-DEV-B00106-REPLACEMENT-REFRESH',
  authorizationManifestSha256:manifestSha256,priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',
  refreshProofDomain:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1',refreshProofSha256:h('f'),
  refreshReviewedAt:new Date(now-60000).toISOString(),refreshDeadline:new Date(now+600000).toISOString(),
  refreshDeployedSha:'c'.repeat(40),refreshConsentBaseSha:'d'.repeat(40),
  refreshApprovalHead:'e'.repeat(40),refreshApprovalPr:900,refreshReviewId:1234,refreshOwnerId:343134351,mergeSha,
  ...scope,parentRowSha256:manifest.parentRowSha256,historySha256:manifest.parentHistorySha256,
  oldFenceSha256:manifest.parentFenceSha256,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const receiptId='fa93ffdf-55dd-4739-b733-2f8924ecec03';
 const refreshConsumption={replacementId:identity.bridgeJobId,receiptId,proofSha256:payload.refreshProofSha256,manifestSha256,
  priorConfirmationRecordSha256:payload.priorConfirmationRecordSha256,candidateSha,mergeSha,
  approvalHead:payload.refreshApprovalHead,approvalPr:payload.refreshApprovalPr,reviewId:String(payload.refreshReviewId),
  ownerId:payload.refreshOwnerId,reviewedAt:payload.refreshReviewedAt,deadline:payload.refreshDeadline,consumedAt:dbObservedAt,
  ...scope,independentReadback:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const reservation={identity,payload,reservationSha256:evidenceHash(payload),receiptId,refreshConsumption,
  grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const present={...absent,replacementAbsenceVerified:false,replacementStatus:'BLOCKED',reservation};
 const checkpoint=inspectReplacementBlockedReservationCheckpoint(present,now);
 assert.equal(checkpoint.reservation.payload.refreshDeployedSha,payload.refreshDeployedSha);
 assert.equal(checkpoint.reservation.payload.refreshConsentBaseSha,payload.refreshConsentBaseSha);
 const env={B00106_REPLACEMENT_REFRESH_DEPLOYED_SHA:payload.refreshDeployedSha,
  B00106_REPLACEMENT_REFRESH_CONSENT_BASE_SHA:payload.refreshConsentBaseSha,
  B00106_REPLACEMENT_REFRESH_CONSENT_HEAD:payload.refreshApprovalHead,B00106_REPLACEMENT_REFRESH_CONSENT_PR:String(payload.refreshApprovalPr),
  B00106_REPLACEMENT_REFRESH_DEADLINE:payload.refreshDeadline};
 assert.doesNotThrow(()=>requireReplacementRefreshRuntimePins(checkpoint,env));
 for(const key of Object.keys(env))assert.throws(()=>requireReplacementRefreshRuntimePins(checkpoint,{...env,[key]:'wrong'}),/RUNTIME_PINS_CHANGED/);
 for(const key of ['refreshDeployedSha','refreshConsentBaseSha']){
  const tampered={...payload,[key]:'invalid'};
  assert.throws(()=>inspectReplacementBlockedReservationCheckpoint({...present,reservation:{...reservation,payload:tampered,reservationSha256:evidenceHash(tampered)}},now),/EXACT_REPLACEMENT_REFRESH_LEDGER_REQUIRED/);
  const altered={...payload,[key]:'9'.repeat(40)};
  const observed=inspectReplacementBlockedReservationCheckpoint({...present,reservation:{...reservation,payload:altered,reservationSha256:evidenceHash(altered)}},now);
  assert.throws(()=>requireReplacementRefreshRuntimePins(observed,env),/RUNTIME_PINS_CHANGED/);
 }
 const extra={...payload,extra:true};
 assert.throws(()=>inspectReplacementBlockedReservationCheckpoint({...present,reservation:{...reservation,payload:extra,reservationSha256:evidenceHash(extra)}},now),/REPLACEMENT_REFRESH_MANIFEST_CHANGED/);
 assert.throws(()=>requireCurrentBlockedReservationAuthorization({checkpoint,now}),/AUTHENTICATED_BLOCKED_RESERVATION_REQUIRED/);
});

test('NEW V2 checkpoint binds exact explicit ledger domain and runtime click flag',async()=>{
 const {inspectReplacementBlockedReservationCheckpoint,requireReplacementRefreshRuntimePins,
  requireCurrentBlockedReservationAuthorization}=await import('./b00106-successor-checkpoint-client.mjs');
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

 const scope={authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
  maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false};
 const payload={...manifest,...identity,kind:'B00106_SUCCESSOR_RESERVED',version:2,scope:'CST-DEV-B00106-REPLACEMENT-REFRESH',
  authorizationManifestSha256:manifestSha256,priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',
  refreshProofDomain:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',refreshProofSha256:h('f'),
  refreshReviewedAt:new Date(now-3*3600000).toISOString(),refreshDeadline:new Date(now+30*60000).toISOString(),
  refreshDeployedSha:'c'.repeat(40),refreshConsentBaseSha:'d'.repeat(40),
  refreshApprovalHead:'e'.repeat(40),refreshApprovalPr:900,refreshReviewId:1234,refreshOwnerId:343134351,mergeSha,
  ...scope,parentRowSha256:manifest.parentRowSha256,historySha256:manifest.parentHistorySha256,
  oldFenceSha256:manifest.parentFenceSha256,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const receiptId='fa93ffdf-55dd-4739-b733-2f8924ecec03';
 const refreshConsumption={proofDomain:payload.refreshProofDomain,replacementId:identity.bridgeJobId,receiptId,proofSha256:payload.refreshProofSha256,manifestSha256,
  priorConfirmationRecordSha256:payload.priorConfirmationRecordSha256,candidateSha,mergeSha,
  approvalHead:payload.refreshApprovalHead,approvalPr:payload.refreshApprovalPr,reviewId:String(payload.refreshReviewId),
  ownerId:payload.refreshOwnerId,reviewedAt:payload.refreshReviewedAt,deadline:payload.refreshDeadline,consumedAt:dbObservedAt,
  ...scope,independentReadback:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const reservation={identity,payload,reservationSha256:evidenceHash(payload),receiptId,refreshConsumption,
  grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const present={...absent,replacementAbsenceVerified:false,replacementStatus:'BLOCKED',reservation};

 const cp=inspectReplacementBlockedReservationCheckpoint(present,now);
 const env={B00106_REPLACEMENT_CLICK_REVIEW_ENABLED:'true',
 B00106_REPLACEMENT_REFRESH_DEPLOYED_SHA:payload.refreshDeployedSha,
 B00106_REPLACEMENT_REFRESH_CONSENT_BASE_SHA:payload.refreshConsentBaseSha,
 B00106_REPLACEMENT_REFRESH_CONSENT_HEAD:payload.refreshApprovalHead,
 B00106_REPLACEMENT_REFRESH_CONSENT_PR:String(payload.refreshApprovalPr),
 B00106_REPLACEMENT_REFRESH_DEADLINE:payload.refreshDeadline};
 assert.doesNotThrow(()=>requireReplacementRefreshRuntimePins(cp,env));
 assert.throws(()=>requireReplacementRefreshRuntimePins(cp,{...env,B00106_REPLACEMENT_CLICK_REVIEW_ENABLED:'false'}),/RUNTIME_PINS_CHANGED/);
 for(const proofDomain of [undefined,'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1','invalid']){
  assert.throws(()=>inspectReplacementBlockedReservationCheckpoint({...present,reservation:{...reservation,refreshConsumption:{...refreshConsumption,proofDomain}}},now),/EXACT_REPLACEMENT_REFRESH_LEDGER_REQUIRED/);
 }
 assert.throws(()=>requireCurrentBlockedReservationAuthorization({checkpoint:cp,now}),/AUTHENTICATED_BLOCKED_RESERVATION_REQUIRED/);
});
