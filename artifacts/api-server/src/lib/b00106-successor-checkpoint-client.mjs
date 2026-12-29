import {inspectGeneration3ReservationCheckpoint} from './b00106-generation3-reservation-checkpoint.mjs';
import {inspectGeneration3ReceiverCheckpoint,assertGeneration3ReceiverBindsCurrentState} from './b00106-generation3-receiver-checkpoint.mjs';
import {generation3ContinuationReviewSettings,readGeneration3ContinuationReview} from './b00106-generation3-continuation-review.mjs';
import {inspectGeneration3ContinuationAdmission,continuationRenewalBinding} from './b00106-generation3-continuation-admission.mjs';
import {inspectGeneration3OperationalCheckpoint} from './b00106-generation3-operational-checkpoint.mjs';
import {isGeneration3RuntimeEnabled,generation3RuntimeSettings,generation3NativeConfig} from './b00106-generation3-runtime-gate.mjs';
import {inspectGeneration3ObserverCheckpoint} from './b00106-generation3-observer-checkpoint.mjs';
import {generation3ObserverReviewSettings,isB00106Generation3ObserverEnabled} from './b00106-successor-runtime-gate.mjs';
import {readIndependentDevHoldReview} from './b00106-recovery-github-review.mjs';
import {validRefreshDomain,matchesRefreshLedgerDomain,validRefreshConsumptionWindow,runtimeRefreshDomain,maxReservationDeadlineMs} from './b00106-refresh-domain.mjs';
// Read-only, fixed root-owned local IPC. Never accept a host exclusion,
// candidate, successor ID, DB evidence or clocks from the HTTP browser.
import {request} from 'node:http';
import {lstat,realpath} from 'node:fs/promises';
import {dirname} from 'node:path';
import {B006_RECLAIM_BRIDGE as PARENT} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN} from './b00106-postnative-recovery.mjs';
import {SUCCESSOR_ACTION,successorAuthorizationManifest,inspectSuccessorParentFacts,successorIdentity}
 from './b00106-successor-reservation.mjs';
import {PARENT_GUARD_SOURCE_SHA} from './b00106-parent-database-fence.mjs';
import {evidenceHash,b006Admission} from './b00106-openai-solution.mjs';
import {successorReviewSettings,isB00106SuccessorLiveEnabled,isB00106ReplacementOtpLiveEnabled,isB00106ReplacementLiveEnabled,isB00106ReplacementRefreshLiveEnabled} from './b00106-successor-runtime-gate.mjs';
import {requireB00106RecoveryGithubReview,refreshExactB00106RecoveryGithubReview} from './b00106-recovery-github-review.mjs';
import {REPLACEMENT_ID,REPLACEMENT_ACTION,REPLACEMENT_SCOPE_SHA256,replacementIdentity} from './b00106-replacement-generation.mjs';
const SOCKET='/run/cst-b00106-recovery/read.sock';
const deny=x=>{throw Error('B00106_SUCCESSOR_CHECKPOINT_'+x)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===ks.slice().sort().join('|');
const admitted=new WeakSet();
const deepFreeze=o=>{if(o&&typeof o==='object'){for(const x of Object.values(o))deepFreeze(x);Object.freeze(o)}return o};
export function inspectSuccessorHostCheckpoint(p,now=Date.now()){
 if(!exact(p,['kind','version','environment','candidateSha','mergeSha','configSha256','successorId','parentFacts','predecessor',
  'historicalReceiptSha256','exclusionSha256','oldWorkerExclusionVerified','oldWorkerExclusionScope','databaseFenceVerified','guardSourceSha256',
  'scopePolicyVerified','independentDbAuthenticated','successor','reservation','dbObservedAt','grantsClaim','grantsExecution','grantsAck'])||
  p.kind!=='B00106_SUCCESSOR_HOST_CHECKPOINT_V1'||p.version!==1||p.environment!=='CST-DEV'||
  !commit(p.candidateSha)||!commit(p.mergeSha)||!hex(p.configSha256)||!hex(p.historicalReceiptSha256)||!hex(p.exclusionSha256)||
  p.oldWorkerExclusionVerified!==true||p.oldWorkerExclusionScope!=='MANAGED_EXECUTION_ONLY'||p.databaseFenceVerified!==true||p.guardSourceSha256!==PARENT_GUARD_SOURCE_SHA||
  p.scopePolicyVerified!==true||p.independentDbAuthenticated!==true||
  p.grantsClaim!==false||p.grantsExecution!==false||p.grantsAck!==false||
  !Number.isFinite(Date.parse(p.dbObservedAt))||new Date(p.dbObservedAt).toISOString()!==p.dbObservedAt||
  Math.abs(now-Date.parse(p.dbObservedAt))>5000||p.parentFacts?.dbObservedAt!==p.dbObservedAt)
  deny('EXACT_FRESH_PROOF_REQUIRED');
 successorIdentity(p.successorId);
 inspectSuccessorParentFacts(p.parentFacts,{payload:p.parentFacts});
 const b=p.predecessor;
 if(b?.kind!=='B00106_SUCCESSOR_ORIGINAL_PREDECESSOR_READBACK'||b.predecessorBridgeId!=='11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'||
  b.predecessorJobKey!=='B001-05'||b.originalPredecessorProofMatched!==true||!hex(b.acceptanceSha256)||
  !Number.isFinite(Date.parse(b.dbObservedAt))||Math.abs(now-Date.parse(b.dbObservedAt))>5000)
  deny('PREDECESSOR_PROOF_REQUIRED');
 if(p.successor!==null&&(!exact(p.successor,['id','status','hasLease','hasResult','hasCallback'])||
  p.successor.id!==p.successorId||!['BLOCKED','RUNNING','FAILED','WAITING_FOR_ACK','COMPLETED'].includes(p.successor.status)))
  deny('SUCCESSOR_STATE_MISMATCH');
 if(p.successor?.status==='BLOCKED'){
  if(!exact(p.reservation,['receiptId','reservationSha256'])||!/^[a-f0-9-]{36}$/.test(p.reservation.receiptId??'')||!hex(p.reservation.reservationSha256)||p.successor.hasLease!==false||p.successor.hasResult!==false||p.successor.hasCallback!==false)deny('INDEPENDENT_RESERVATION_REQUIRED');
 }else if(p.reservation!==null)deny('UNEXPECTED_RESERVATION');
 return deepFreeze(structuredClone(p));
}
async function secureSocket(){
 for(let p=dirname(SOCKET);;p=dirname(p)){
  const s=await lstat(p);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0||await realpath(p)!==p)deny('UNTRUSTED_ANCESTOR');
  if(p==='/')break;
 }
 const s=await lstat(SOCKET);
 if(!s.isSocket()||s.uid!==0||(s.mode&0o002)!==0||await realpath(SOCKET)!==SOCKET)deny('UNTRUSTED_SOCKET');
}
// V2 reserves a larger, strictly validated proof. Bound only these two
// fixed endpoints, retain the previous bounds for every other proof.
const pairPath='/v1/generation3-continuation-pair';
export function checkpointBodyLimit(path){
 if(path===pairPath)return 32768;
 return ['/v1/replacement-blocked-reservation','/v1/replacement-state-checkpoint','/v1/generation3-operational-checkpoint','/v1/generation3-continuation-admission','/v1/generation3-reservation-checkpoint'].includes(path)?16384:8192;
}
export function readCheckpointBody(res,path){
 return new Promise((resolve,reject)=>{
  let size=0,finished=false;const parts=[];
  const fail=e=>{if(!finished){finished=true;reject(e)}};
  res.on('data',b=>{if(finished)return;size+=b.length;if(size>checkpointBodyLimit(path)){
   fail(Error('B00106_SUCCESSOR_CHECKPOINT_TOO_LARGE'));res.destroy();return}parts.push(b)});
  res.on('error',fail);res.on('aborted',()=>fail(Error('B00106_SUCCESSOR_CHECKPOINT_INCOMPLETE')));
  res.on('end',()=>{if(finished)return;if(!res.complete)return fail(Error('B00106_SUCCESSOR_CHECKPOINT_INCOMPLETE'));
   try{const value=JSON.parse(Buffer.concat(parts).toString('utf8'));finished=true;resolve(value)}
   catch{fail(Error('B00106_SUCCESSOR_CHECKPOINT_INVALID_JSON'))}});
 });
}
function read(path='/v1/successor-checkpoint'){
 if(![pairPath,'/v1/successor-checkpoint','/v1/successor-receiver','/v1/successor-final-readback','/v1/replacement-otp-checkpoint','/v1/replacement-state-checkpoint','/v1/replacement-blocked-reservation','/v1/replacement-receiver','/v1/replacement-final-readback','/v1/generation3-disposition','/v1/generation3-operational-checkpoint','/v1/generation3-continuation-admission','/v1/generation3-reservation-checkpoint','/v1/generation3-receiver','/v1/generation3-final-readback'].includes(path))deny('FIXED_SOCKET_PATH_REQUIRED');
 return new Promise((resolve,reject)=>{
  const req=request({socketPath:SOCKET,path,method:'GET',
   headers:{Accept:'application/json',Connection:'close'},signal:AbortSignal.timeout([pairPath,'/v1/generation3-continuation-admission','/v1/generation3-operational-checkpoint','/v1/generation3-receiver','/v1/generation3-final-readback'].includes(path)&&generation3ContinuationReviewSettings(process.env)?45000:10000)},res=>{
   if(res.statusCode!==200){res.resume();reject(Error('B00106_SUCCESSOR_CHECKPOINT_UNAVAILABLE'));return}
   readCheckpointBody(res,path).then(resolve,reject);
  });
  req.on('error',reject);req.end();
 });
}
export async function readB00106SuccessorHostCheckpoint(){
 if(!isB00106SuccessorLiveEnabled()||process.env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true')deny('DEFAULT_OFF');
 await secureSocket();const p=inspectSuccessorHostCheckpoint(await read());
 const r=successorReviewSettings();
 if(p.candidateSha!==r.candidateSha||p.mergeSha!==r.expectedMergeSha)deny('REVIEWED_IMAGE_MISMATCH');
 admitted.add(p);return p;
}
export function requireB00106SuccessorHostCheckpoint(p,now=Date.now()){
 if(!admitted.has(p)||Math.abs(Date.parse(p.dbObservedAt)-now)>5000)deny('AUTHENTICATED_CURRENT_HOST_REQUIRED');
 return p;
}
export function deriveSuccessorManifest(p,review){
 return Object.freeze({successorId:p.successorId,candidateSha:p.candidateSha,reviewEvidenceSha256:evidenceHash(review),
  parentRowSha256:p.parentFacts.parentRowSha256,historySha256:p.parentFacts.historySha256,
  oldFenceSha256:p.parentFacts.oldFenceSha256,predecessorAcceptanceSha256:p.predecessor.acceptanceSha256,
  exclusionSha256:p.exclusionSha256,action:SUCCESSOR_ACTION});
}
export function requireCurrentSuccessorAuthorization({checkpoint,reviewEvidence,authorizationManifest,now=Date.now(),requireUnreserved=false}={}){
 const p=requireB00106SuccessorHostCheckpoint(checkpoint,now);
 const review=requireB00106RecoveryGithubReview(reviewEvidence,{...successorReviewSettings(),now});
 const config=b006Admission(process.env);
 if(!config||config.sourceCommit!==p.candidateSha||evidenceHash(config)!==p.configSha256)deny('REVIEWED_RUNTIME_CONFIGURATION_CHANGED');
 const expected=deriveSuccessorManifest(p,review);
 if(!authorizationManifest||successorAuthorizationManifest(authorizationManifest).manifestSha256!==
  successorAuthorizationManifest(expected).manifestSha256)deny('MANIFEST_CHANGED');
 if(requireUnreserved&&p.successor!==null)deny('ALREADY_RESERVED');
 return Object.freeze({checkpoint:p,reviewEvidence:review,manifest:expected});
}

// This module is the only ingress for live receiver proof. An object with
// correct shape, including one produced by a test, is not an admitted proof.
const receiverAdmitted=new WeakSet();
const receiverFields=['kind','version','environment','successorId','parentBridgeId','candidateSha','mergeSha',
 'configSha256','exclusionSha256','reservationSha256','archiveManifestSha256','adminReceiptSha256',
 'failureProofHash','solutionProofHash','executionProofHash','resultReceiptId','callbackId','summaryHash',
 'observedAt','independentDbAuthenticated','rootCustodyVerified','nativeAndQaCrossMatched','syntheticNativeAllowed',
 'grantsClaim','grantsExecution','grantsAck'];
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
export function inspectSuccessorReceiverSocketProof(p,{terminal=false,now=Date.now(),replacement=false}={}){
 const fields=terminal?[...receiverFields,'ackReceiptId','acceptanceReceiptId','acceptanceProofHash','bridgeStatus','logicalStatus','eventCount']:receiverFields;
 if(!exact(p,fields)||p.kind!==(terminal?'B00106_SUCCESSOR_FINAL_READBACK_V1':'B00106_SUCCESSOR_RECEIVER_READBACK_V1')||
  p.version!==1||p.environment!=='CST-DEV'||!commit(p.candidateSha)||!commit(p.mergeSha)||p.parentBridgeId!==PARENT||
  !uuid(p.resultReceiptId)||!Number.isFinite(Date.parse(p.observedAt))||new Date(p.observedAt).toISOString()!==p.observedAt||
  Math.abs(now-Date.parse(p.observedAt))>120000||
  fields.filter(k=>k.endsWith('Sha256')||k.endsWith('ProofHash')||k==='summaryHash').some(k=>!hex(p[k]))||
  p.independentDbAuthenticated!==true||p.rootCustodyVerified!==true||p.nativeAndQaCrossMatched!==true||
  p.syntheticNativeAllowed!==false||p.grantsClaim!==false||p.grantsExecution!==false||p.grantsAck!==false)
  deny('INDEPENDENT_RECEIVER_PROOF_REQUIRED');
 const s=replacement?replacementIdentity():successorIdentity(p.successorId);
 if(p.successorId!==s.bridgeJobId||p.callbackId!==s.callbackId||new Set([p.failureProofHash,p.solutionProofHash,p.executionProofHash]).size!==3)deny('RECEIVER_IDENTITY_CHANGED');
 if(terminal&&(!uuid(p.ackReceiptId)||!uuid(p.acceptanceReceiptId)||new Set([p.resultReceiptId,p.ackReceiptId,p.acceptanceReceiptId]).size!==3||
  p.bridgeStatus!=='COMPLETED'||p.logicalStatus!=='PASS'||p.eventCount!==8))deny('FINAL_READBACK_REQUIRED');
 return deepFreeze(structuredClone(p));
}
export async function readB00106SuccessorReceiverProof({terminal=false}={}){
 if(!isB00106SuccessorLiveEnabled()||process.env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true')deny('DEFAULT_OFF');
 await secureSocket();
 const p=inspectSuccessorReceiverSocketProof(await read(terminal?'/v1/successor-final-readback':'/v1/successor-receiver'),{terminal});
 const r=successorReviewSettings(),config=b006Admission(process.env);
 if(p.candidateSha!==r.candidateSha||p.mergeSha!==r.expectedMergeSha||!config||evidenceHash(config)!==p.configSha256)
  deny('RECEIVER_REVIEWED_IMAGE_CHANGED');
 receiverAdmitted.add(p);return p;
}
export function requireB00106SuccessorReceiverProof(p,authority,now=Date.now()){
 if(!receiverAdmitted.has(p)||p.kind!=='B00106_SUCCESSOR_RECEIVER_READBACK_V1'||
    Math.abs(now-Date.parse(p.observedAt))>120000)deny('AUTHENTICATED_RECEIVER_REQUIRED');
 const a=requireCurrentSuccessorAuthorization({...authority,now});
 if(a.checkpoint.successor?.status!=='WAITING_FOR_ACK'||p.successorId!==a.checkpoint.successor.id||
  p.candidateSha!==a.checkpoint.candidateSha||p.mergeSha!==a.checkpoint.mergeSha||
  p.configSha256!==a.checkpoint.configSha256||p.exclusionSha256!==a.checkpoint.exclusionSha256)
  deny('RECEIVER_CHECKPOINT_CHANGED');
 return p;
}

// The existing root-owned socket is the only admission point. The pure
// validator never populates this WeakSet, including in disposable test code.
const replacementOtpAdmitted=new WeakSet(),replacementStateAdmitted=new WeakSet(),replacementReservationAdmitted=new WeakSet();
function inspectReplacementCheckpoint(p,now,reserved,reservationOnly=false){
 const fields=['kind','version','environment','successorId','candidateSha','mergeSha','configSha256',
  'manifest','manifestSha256','dbObservedAt','archivedDispositionAt','rootCustodyVerified',reservationOnly?'historicalExclusionVerified':'managedExclusionVerified','reviewVerified',
  'independentDbAuthenticated','scopePolicyVerified','databaseFenceVerified','replacementAbsenceVerified',
  'grantsClaim','grantsExecution','grantsAck'];
 if(reserved)fields.push('replacementStatus','reservation');
 const id=replacementIdentity(),m=p?.manifest;
 const digestFields=['archiveScopeSha256','archivedReceiptSha256','archivedJobSha256','archivedHistorySha256',
  'originalEventsSha256','parentRowSha256','parentHistorySha256','parentFenceSha256','predecessorAcceptanceSha256',
  'reviewEvidenceSha256','exclusionSha256'];
 if(!exact(p,fields)||p.kind!==(reservationOnly?'B00106_REPLACEMENT_BLOCKED_RESERVATION_CHECKPOINT_V1':reserved?'B00106_REPLACEMENT_STATE_HOST_CHECKPOINT_V1':'B00106_REPLACEMENT_OTP_HOST_CHECKPOINT_V1')||p.version!==1||
  p.environment!=='CST-DEV'||p.successorId!==REPLACEMENT_ID||!commit(p.candidateSha)||!commit(p.mergeSha)||
  !hex(p.configSha256)||!hex(p.manifestSha256)||!Number.isFinite(Date.parse(p.dbObservedAt))||
  new Date(p.dbObservedAt).toISOString()!==p.dbObservedAt||Math.abs(now-Date.parse(p.dbObservedAt))>5000||
  !Number.isFinite(Date.parse(p.archivedDispositionAt))||new Date(p.archivedDispositionAt).toISOString()!==p.archivedDispositionAt||
  Date.parse(p.archivedDispositionAt)>Date.parse(p.dbObservedAt)||
  fields.slice(11,17).some(k=>p[k]!==true)||p.replacementAbsenceVerified!==!reserved||fields.slice(18,21).some(k=>p[k]!==false)||
  !exact(m,['kind','version',...Object.keys(id),'action','archivedReceiptId','candidateSha',...digestFields])||
  m.kind!=='B00106_REPLACEMENT_AUTHORIZATION_MANIFEST'||m.version!==1||m.action!==REPLACEMENT_ACTION||
  m.archiveScopeSha256!==REPLACEMENT_SCOPE_SHA256||
  Object.entries(id).some(([k,v])=>m[k]!==v)||m.candidateSha!==p.candidateSha||
  !uuid(m.archivedReceiptId)||digestFields.some(k=>!hex(m[k]))||
  evidenceHash(m)!==p.manifestSha256)deny('EXACT_REPLACEMENT_OTP_CHECKPOINT_REQUIRED');
 if(reserved){
  const r=p.reservation,body=r?.payload,v2=body?.version===2;
  const baseKeys=['identity','payload','reservationSha256','receiptId','grantsReservation','grantsClaim','grantsExecution','grantsAck'];
  if((reservationOnly&&p.replacementStatus!=='BLOCKED')||!['BLOCKED','RUNNING','FAILED','WAITING_FOR_ACK','COMPLETED'].includes(p.replacementStatus)||
   !exact(r,v2?[...baseKeys,'refreshConsumption']:baseKeys)||
   evidenceHash(r.identity)!==evidenceHash(id)||!uuid(r.receiptId)||!body||
   body.action!==REPLACEMENT_ACTION||body.authorizationManifestSha256!==p.manifestSha256||
   body.kind!=='B00106_SUCCESSOR_RESERVED'||
   ['grantsReservation','grantsClaim','grantsExecution','grantsAck'].some(k=>r[k]!==false)||
   evidenceHash(body)!==r.reservationSha256)deny('EXACT_REPLACEMENT_RESERVATION_REQUIRED');
  if(v2){
   const scope={authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
    maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,
    maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false};
   if(body.scope!=='CST-DEV-B00106-REPLACEMENT-REFRESH'||!validRefreshDomain(body.refreshProofDomain)||
    !hex(body.refreshProofSha256)||!hex(body.priorConfirmationRecordSha256)||
    !commit(body.mergeSha)||body.mergeSha!==p.mergeSha||!commit(body.refreshDeployedSha)||!commit(body.refreshConsentBaseSha)||
    !commit(body.refreshApprovalHead)||body.refreshApprovalHead===body.candidateSha||body.refreshApprovalHead===body.mergeSha||
    !Number.isSafeInteger(body.refreshApprovalPr)||body.refreshApprovalPr<1||!Number.isSafeInteger(body.refreshReviewId)||body.refreshReviewId<1||
    body.refreshOwnerId!==343134351||!Number.isFinite(Date.parse(body.refreshReviewedAt))||!Number.isFinite(Date.parse(body.refreshDeadline))||
    Object.entries(scope).some(([k,v])=>body[k]!==v)||!r.refreshConsumption||
    !matchesRefreshLedgerDomain(body.refreshProofDomain,r.refreshConsumption.proofDomain)||
    !validRefreshConsumptionWindow(body.refreshProofDomain,body.refreshReviewedAt,body.refreshDeadline,r.refreshConsumption.consumedAt)||
    Date.parse(body.refreshDeadline)>Date.parse(body.refreshReviewedAt)+maxReservationDeadlineMs(body.refreshProofDomain)||
    r.refreshConsumption.replacementId!==id.bridgeJobId||r.refreshConsumption.independentReadback!==true||r.refreshConsumption.receiptId!==r.receiptId||
    r.refreshConsumption.proofSha256!==body.refreshProofSha256||r.refreshConsumption.manifestSha256!==p.manifestSha256||
    r.refreshConsumption.priorConfirmationRecordSha256!==body.priorConfirmationRecordSha256||
    r.refreshConsumption.candidateSha!==body.candidateSha||r.refreshConsumption.mergeSha!==body.mergeSha||
    r.refreshConsumption.approvalHead!==body.refreshApprovalHead||r.refreshConsumption.approvalPr!==body.refreshApprovalPr||
    String(r.refreshConsumption.reviewId)!==String(body.refreshReviewId)||r.refreshConsumption.ownerId!==body.refreshOwnerId||
    new Date(r.refreshConsumption.reviewedAt).toISOString()!==body.refreshReviewedAt||
    new Date(r.refreshConsumption.deadline).toISOString()!==body.refreshDeadline||
    Object.entries(scope).some(([k,v])=>r.refreshConsumption[k]!==v)||
    r.refreshConsumption.grantsClaim!==false||r.refreshConsumption.grantsExecution!==false||r.refreshConsumption.grantsAck!==false)
    deny('EXACT_REPLACEMENT_REFRESH_LEDGER_REQUIRED');
   const expected={...m,...id,kind:'B00106_SUCCESSOR_RESERVED',version:2,scope:'CST-DEV-B00106-REPLACEMENT-REFRESH',
    authorizationManifestSha256:p.manifestSha256,priorConfirmationRecordSha256:body.priorConfirmationRecordSha256,
    refreshProofDomain:body.refreshProofDomain,refreshProofSha256:body.refreshProofSha256,
    refreshReviewedAt:body.refreshReviewedAt,refreshDeadline:body.refreshDeadline,
    refreshDeployedSha:body.refreshDeployedSha,refreshConsentBaseSha:body.refreshConsentBaseSha,
    refreshApprovalHead:body.refreshApprovalHead,refreshApprovalPr:body.refreshApprovalPr,
    refreshReviewId:body.refreshReviewId,refreshOwnerId:body.refreshOwnerId,mergeSha:body.mergeSha,
    ...scope,parentRowSha256:m.parentRowSha256,historySha256:m.parentHistorySha256,
    oldFenceSha256:m.parentFenceSha256,grantsClaim:false,grantsExecution:false,grantsAck:false};
   if(evidenceHash(expected)!==evidenceHash(body))deny('REPLACEMENT_REFRESH_MANIFEST_CHANGED');
  }else{
   if(body.scope!=='CST-DEV-B00106-REPLACEMENT'||!hex(body.confirmationRecordSha256)||!hex(body.consentSha256)||!hex(body.issueNonceSha256))
    deny('EXACT_REPLACEMENT_RESERVATION_REQUIRED');
   const expected={...m,...id,kind:'B00106_SUCCESSOR_RESERVED',version:1,scope:'CST-DEV-B00106-REPLACEMENT',
    authorizationManifestSha256:p.manifestSha256,confirmationRecordSha256:body.confirmationRecordSha256,
    consentSha256:body.consentSha256,issueNonceSha256:body.issueNonceSha256,issuedAt:body.issuedAt,
    confirmedAt:body.confirmedAt,expiresAt:body.expiresAt,historySha256:m.parentHistorySha256,
    oldFenceSha256:m.parentFenceSha256,grantsClaim:false,grantsExecution:false,grantsAck:false};
   if(evidenceHash(expected)!==r.reservationSha256)deny('REPLACEMENT_RESERVATION_MANIFEST_CHANGED');
  }
 }
 return deepFreeze(structuredClone(p));
}
export function inspectReplacementOtpHostCheckpoint(p,now=Date.now()){return inspectReplacementCheckpoint(p,now,false)}
export function inspectReplacementStateHostCheckpoint(p,now=Date.now()){return inspectReplacementCheckpoint(p,now,true)}
export async function readB00106ReplacementOtpHostCheckpoint(){
 if(arguments.length!==0||!isB00106ReplacementOtpLiveEnabled())deny('REPLACEMENT_OTP_DEFAULT_OFF');
 await secureSocket();
 const p=inspectReplacementOtpHostCheckpoint(await read('/v1/replacement-otp-checkpoint'));
 const settings=successorReviewSettings(),config=b006Admission(process.env);
 if(p.candidateSha!==settings.candidateSha||p.mergeSha!==settings.expectedMergeSha||
  config?.sourceCommit!==p.candidateSha||evidenceHash(config)!==p.configSha256)deny('REPLACEMENT_OTP_REVIEWED_IMAGE_MISMATCH');
 replacementOtpAdmitted.add(p);
 return p;
}
export function requireCurrentReplacementOtpAuthorization({checkpoint,reviewEvidence,now=Date.now()}={}){
 if(!isB00106ReplacementOtpLiveEnabled()||!replacementOtpAdmitted.has(checkpoint)||
  Math.abs(now-Date.parse(checkpoint.dbObservedAt))>5000)deny('AUTHENTICATED_CURRENT_REPLACEMENT_OTP_REQUIRED');
 const settings=successorReviewSettings(),review=requireB00106RecoveryGithubReview(reviewEvidence,{...settings,now});
 const config=b006Admission(process.env);
 if(checkpoint.candidateSha!==settings.candidateSha||checkpoint.mergeSha!==settings.expectedMergeSha||
  config?.sourceCommit!==checkpoint.candidateSha||evidenceHash(config)!==checkpoint.configSha256||
  evidenceHash(review)!==checkpoint.manifest.reviewEvidenceSha256)deny('REPLACEMENT_OTP_REVIEW_CHANGED');
 return Object.freeze({checkpoint,reviewEvidence:review,manifest:checkpoint.manifest,manifestSha256:checkpoint.manifestSha256});
}

// Pure binding only; the authenticated callers below also require the socket
// and the corresponding admitted WeakSet. Legacy reservation payloads unchanged.
export function requireReplacementRefreshRuntimePins(checkpoint,env=process.env){
 const body=checkpoint?.reservation?.payload;
 if(body?.version!==2)return;
 if(body.refreshProofDomain!==runtimeRefreshDomain(env)||!commit(body.refreshDeployedSha)||!commit(body.refreshConsentBaseSha)||
  body.refreshDeployedSha!==env.B00106_REPLACEMENT_REFRESH_DEPLOYED_SHA||
  body.refreshConsentBaseSha!==env.B00106_REPLACEMENT_REFRESH_CONSENT_BASE_SHA||
  body.refreshApprovalHead!==env.B00106_REPLACEMENT_REFRESH_CONSENT_HEAD||
  String(body.refreshApprovalPr)!==env.B00106_REPLACEMENT_REFRESH_CONSENT_PR||
  body.refreshDeadline!==env.B00106_REPLACEMENT_REFRESH_DEADLINE)
  deny('REPLACEMENT_REFRESH_RUNTIME_PINS_CHANGED');
}

// This proof is deliberately not admitted to the OTP or execution WeakSets.
export function inspectReplacementBlockedReservationCheckpoint(p,now=Date.now()){
 return inspectReplacementCheckpoint(p,now,p?.replacementAbsenceVerified===false,true);
}
export async function readB00106ReplacementBlockedReservationCheckpoint(){
 if(arguments.length!==0||!isB00106ReplacementRefreshLiveEnabled())deny('BLOCKED_RESERVATION_DEFAULT_OFF');
 await secureSocket();
 const p=inspectReplacementBlockedReservationCheckpoint(await read('/v1/replacement-blocked-reservation'));
 const settings=successorReviewSettings(),config=b006Admission(process.env);
 if(p.candidateSha!==settings.candidateSha||p.mergeSha!==settings.expectedMergeSha||
  config?.sourceCommit!==p.candidateSha||evidenceHash(config)!==p.configSha256)deny('BLOCKED_RESERVATION_REVIEWED_IMAGE_MISMATCH');
 requireReplacementRefreshRuntimePins(p);
 replacementReservationAdmitted.add(p);return p;
}
export function requireCurrentBlockedReservationAuthorization({checkpoint,reviewEvidence,now=Date.now()}={}){
 if(!isB00106ReplacementRefreshLiveEnabled()||!replacementReservationAdmitted.has(checkpoint)||
  Math.abs(now-Date.parse(checkpoint.dbObservedAt))>5000)deny('AUTHENTICATED_BLOCKED_RESERVATION_REQUIRED');
 const settings=successorReviewSettings(),review=requireB00106RecoveryGithubReview(reviewEvidence,{...settings,now});
 const config=b006Admission(process.env);
 if(checkpoint.candidateSha!==settings.candidateSha||checkpoint.mergeSha!==settings.expectedMergeSha||
  config?.sourceCommit!==checkpoint.candidateSha||evidenceHash(config)!==checkpoint.configSha256||
  evidenceHash(review)!==checkpoint.manifest.reviewEvidenceSha256)deny('BLOCKED_RESERVATION_REVIEW_CHANGED');
 requireReplacementRefreshRuntimePins(checkpoint);
 return Object.freeze({checkpoint,reviewEvidence:review,manifest:checkpoint.manifest,manifestSha256:checkpoint.manifestSha256,
  reservation:checkpoint.reservation});
}
// Compare the original admitted absence and the new observation in their entirety,
 // except the DB observation time. This comparison itself grants no authority.
export function requireSameAbsentRefreshCheckpoint(previous,fresh){
 if(previous?.replacementAbsenceVerified!==true||fresh?.replacementAbsenceVerified!==true||
  previous.reservation!==undefined||fresh.reservation!==undefined)deny('REFRESH_ABSENCE_CHANGED');
 const {dbObservedAt:oldTime,...oldPins}=previous;
 const {dbObservedAt:newTime,...newPins}=fresh;
 if(!Number.isFinite(Date.parse(oldTime))||!Number.isFinite(Date.parse(newTime))||
  Date.parse(newTime)<Date.parse(oldTime)||evidenceHash(oldPins)!==evidenceHash(newPins))
  deny('REFRESH_CHECKPOINT_CHANGED');
}
// Only a previously admitted root observation may be used as a comparison
// anchor. Its timestamp never authorizes a write. The new fixed-socket proof
// must pass the unchanged five-second check and the same review/config pins.
export async function refreshAbsentBlockedReservationAuthorization(authority){
 if(!isB00106ReplacementRefreshLiveEnabled()||!replacementReservationAdmitted.has(authority?.checkpoint))
  deny('AUTHENTICATED_BLOCKED_RESERVATION_REQUIRED');
 // Full reservation may outlast the 30-second technical-review admission
 // even while each database observation is fresh. Re-read the identical
 // review before the fixed socket so neither freshness limit is extended.
 const reviewEvidence=await refreshExactB00106RecoveryGithubReview(authority.reviewEvidence,successorReviewSettings());
 const checkpoint=await readB00106ReplacementBlockedReservationCheckpoint();
 requireSameAbsentRefreshCheckpoint(authority.checkpoint,checkpoint);
 return requireCurrentBlockedReservationAuthorization({checkpoint,reviewEvidence});
}
export async function readB00106ReplacementStateHostCheckpoint(){
 if(arguments.length!==0||!isB00106ReplacementLiveEnabled())deny('REPLACEMENT_STATE_DEFAULT_OFF');
 await secureSocket();
 const p=inspectReplacementStateHostCheckpoint(await read('/v1/replacement-state-checkpoint'));
 const settings=successorReviewSettings(),config=b006Admission(process.env);
 if(p.candidateSha!==settings.candidateSha||p.mergeSha!==settings.expectedMergeSha||
  config?.sourceCommit!==p.candidateSha||evidenceHash(config)!==p.configSha256)deny('REPLACEMENT_STATE_REVIEWED_IMAGE_MISMATCH');
 requireReplacementRefreshRuntimePins(p);
 replacementStateAdmitted.add(p);return p;
}
export function requireCurrentReplacementStateAuthorization({checkpoint,reviewEvidence,now=Date.now()}={}){
 if(!isB00106ReplacementLiveEnabled()||!replacementStateAdmitted.has(checkpoint)||
  Math.abs(now-Date.parse(checkpoint.dbObservedAt))>5000)deny('AUTHENTICATED_CURRENT_REPLACEMENT_STATE_REQUIRED');
 const settings=successorReviewSettings(),review=requireB00106RecoveryGithubReview(reviewEvidence,{...settings,now});
 const config=b006Admission(process.env);
 if(checkpoint.candidateSha!==settings.candidateSha||checkpoint.mergeSha!==settings.expectedMergeSha||
  config?.sourceCommit!==checkpoint.candidateSha||evidenceHash(config)!==checkpoint.configSha256||
  evidenceHash(review)!==checkpoint.manifest.reviewEvidenceSha256)deny('REPLACEMENT_STATE_REVIEW_CHANGED');
 requireReplacementRefreshRuntimePins(checkpoint);
 return Object.freeze({checkpoint,reviewEvidence:review,manifest:checkpoint.manifest,manifestSha256:checkpoint.manifestSha256,
  reservation:checkpoint.reservation});
}
export async function readB00106ReplacementReceiverProof({terminal=false}={}){
 if(!isB00106ReplacementLiveEnabled())deny('REPLACEMENT_RECEIVER_DEFAULT_OFF');
 await secureSocket();
 const p=inspectSuccessorReceiverSocketProof(await read(terminal?'/v1/replacement-final-readback':'/v1/replacement-receiver'),{terminal,replacement:true});
 const r=successorReviewSettings(),config=b006Admission(process.env);
 if(p.candidateSha!==r.candidateSha||p.mergeSha!==r.expectedMergeSha||!config||evidenceHash(config)!==p.configSha256)
  deny('REPLACEMENT_RECEIVER_REVIEWED_IMAGE_CHANGED');
 receiverAdmitted.add(p);return p;
}
export function requireB00106ReplacementReceiverProof(p,authority,now=Date.now()){
 if(!receiverAdmitted.has(p)||p.kind!=='B00106_SUCCESSOR_RECEIVER_READBACK_V1'||
  Math.abs(now-Date.parse(p.observedAt))>120000)deny('AUTHENTICATED_REPLACEMENT_RECEIVER_REQUIRED');
 const a=requireCurrentReplacementStateAuthorization({...authority,now});
 if(a.checkpoint.replacementStatus!=='WAITING_FOR_ACK'||p.successorId!==REPLACEMENT_ID||
  p.reservationSha256!==a.reservation.reservationSha256||p.candidateSha!==a.checkpoint.candidateSha||
  p.mergeSha!==a.checkpoint.mergeSha||p.configSha256!==a.checkpoint.configSha256||
  p.exclusionSha256!==a.manifest.exclusionSha256)deny('REPLACEMENT_RECEIVER_CHECKPOINT_CHANGED');
 return p;
}

// Only the fixed root socket may supply this read-only observation. No public
// structural inspector or deserialized copy can be used as authenticated input.
const generation3ObserverAdmitted=new WeakSet();
export async function readB00106Generation3Disposition(){
 if(arguments.length!==0||!isB00106Generation3ObserverEnabled())deny('GENERATION3_OBSERVER_DEFAULT_OFF');
 const settings=generation3ObserverReviewSettings();
 const review=await readIndependentDevHoldReview(settings);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('GENERATION3_OWNER_REVIEW');
 await secureSocket();
 const p=inspectGeneration3ObserverCheckpoint(await read('/v1/generation3-disposition'),settings,evidenceHash(review));
 if(!isB00106Generation3ObserverEnabled())deny('GENERATION3_OBSERVER_DEFAULT_OFF');
 generation3ObserverAdmitted.add(p);return p;
}
export function requireB00106Generation3Disposition(p,now=Date.now()){
 if(!isB00106Generation3ObserverEnabled()||!generation3ObserverAdmitted.has(p)||
  !Number.isFinite(now)||Date.parse(p.observedAt)>now||now-Date.parse(p.observedAt)>5000)deny('GENERATION3_AUTHENTICATED_OBSERVER_REQUIRED');
 const settings=generation3ObserverReviewSettings();
 if(p.candidateSha!==settings.candidateSha||p.mergeSha!==settings.expectedMergeSha)deny('GENERATION3_AUTHENTICATED_OBSERVER_REQUIRED');
 return p;
}

// No caller-supplied observer, plan, credentials, scope or timestamp at
// admission. Even a byte-identical copied proof cannot pass this WeakSet.
const g3ContinuationAdmitted=new WeakSet();
function requireContinuationRelease(p){
 const settings=generation3ContinuationReviewSettings(process.env);
 if(!settings||p.review.candidateSha!==settings.candidateSha||p.review.mergeSha!==settings.expectedMergeSha)deny('GENERATION3_CONTINUATION_REVIEW_CHANGED');
}
export async function readB00106Generation3ContinuationAdmission(){
 if(arguments.length!==0||!isGeneration3RuntimeEnabled()||!generation3ContinuationReviewSettings(process.env))deny('GENERATION3_CONTINUATION_DEFAULT_OFF');
 const review=await readGeneration3ContinuationReview();
 await secureSocket();
 const p=inspectGeneration3ContinuationAdmission(await read('/v1/generation3-continuation-admission'),review);
 await secureSocket();
 if(!isGeneration3RuntimeEnabled()||!generation3ContinuationReviewSettings(process.env))deny('GENERATION3_CONTINUATION_DEFAULT_OFF');
 requireContinuationRelease(p);g3ContinuationAdmitted.add(p);return p;
}
export function requireB00106Generation3ContinuationAdmission(p){
 if(arguments.length!==1||!isGeneration3RuntimeEnabled()||!generation3ContinuationReviewSettings(process.env)||!g3ContinuationAdmitted.has(p))deny('GENERATION3_CONTINUATION_AUTHENTICATED_REQUIRED');
 requireContinuationRelease(p);inspectGeneration3ContinuationAdmission(p,p.review);
 return p;
}
const g3OperationalAdmitted=new WeakMap();
export async function readB00106Generation3OperationalCheckpoint(){
 if(arguments.length!==0||!isGeneration3RuntimeEnabled())deny('GENERATION3_RUNTIME_DEFAULT_OFF');
 return readOperational(false);
}
export async function readB00106Generation3ContinuationPair(){
 if(arguments.length!==0||!isGeneration3RuntimeEnabled()||!generation3ContinuationReviewSettings(process.env))deny('GENERATION3_CONTINUATION_DEFAULT_OFF');
 return readOperational(true);
}
// Structural comparison only. Authentication remains private to the socket reader.
export function assertGeneration3PairBinding(checkpoint,admission){
 const s=checkpoint.state,r=admission.receipt;
 if(s.status!=='RUNNING'||s.eventCount!==2||s.physicalEventCount!==undefined||
    s.observedAt!==admission.observedAt||s.successorId!==r.successorId||
    s.reservationSha256!==r.reservationSha256||s.receiptId!==r.reservationReceiptId||
    evidenceHash(checkpoint.custody)!==evidenceHash(admission.custody))deny('GENERATION3_PAIR_CHANGED');
}
async function readOperational(paired){
 const settings=generation3RuntimeSettings();
 const review=await readIndependentDevHoldReview(settings.review);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('GENERATION3_OWNER_REVIEW');
 await secureSocket();
 const selected=generation3ContinuationReviewSettings(process.env);
 if(selected===false)deny('GENERATION3_CONTINUATION_CONFIG');
 const continuationReview=selected?await readGeneration3ContinuationReview():null;
 const extended={...settings,...(continuationReview?{continuationReview}:{})};
 const raw=await read(paired?pairPath:'/v1/generation3-operational-checkpoint');
 if(paired&&(!continuationReview||!exact(raw,['checkpoint','admission'])))deny('GENERATION3_PAIR_REQUIRED');
 const p=inspectGeneration3OperationalCheckpoint(paired?raw.checkpoint:raw,extended,evidenceHash(review));
 await secureSocket();
 if(!isGeneration3RuntimeEnabled())deny('GENERATION3_RUNTIME_DEFAULT_OFF');
 inspectGeneration3OperationalCheckpoint(p,{...generation3RuntimeSettings(),...(continuationReview?{continuationReview}:{})},evidenceHash(review));
 if(paired){
  const admission=inspectGeneration3ContinuationAdmission(raw.admission,continuationReview);
  requireContinuationRelease(admission);
  assertGeneration3PairBinding(p,admission);
  g3ContinuationAdmitted.add(admission);
  g3OperationalAdmitted.set(p,continuationReview);
  return Object.freeze({checkpoint:p,admission});
 }
 g3OperationalAdmitted.set(p,continuationReview);return p;
}
export function requireB00106Generation3OperationalCheckpoint(p){
 if(arguments.length!==1||!isGeneration3RuntimeEnabled()||!g3OperationalAdmitted.has(p))deny('GENERATION3_AUTHENTICATED_OPERATIONAL_CHECKPOINT_REQUIRED');
  const continuationReview=g3OperationalAdmitted.get(p),selected=generation3ContinuationReviewSettings(process.env);
 if(selected===false||Boolean(selected)!==Boolean(continuationReview)||continuationReview&&(selected.candidateSha!==continuationReview.candidateSha||selected.expectedMergeSha!==continuationReview.mergeSha))deny('GENERATION3_CONTINUATION_CONFIG_CHANGED');
 inspectGeneration3OperationalCheckpoint(p,{...generation3RuntimeSettings(),...(continuationReview?{continuationReview}:{})},p.reviewEvidenceSha256);
 return p;
}

// Return only the proof bound to the independently admitted checkpoint.
export function readAdmittedGeneration3Renewal(p,now=Date.now()){
 requireB00106Generation3OperationalCheckpoint(p);
 return continuationRenewalBinding(g3OperationalAdmitted.get(p),now);
}

const g3ReceiverAdmitted=new WeakMap();
export async function readB00106Generation3ReceiverProof(terminal=false){
 if(arguments.length>1||typeof terminal!=='boolean'||!isGeneration3RuntimeEnabled(terminal))deny('GENERATION3_RECEIVER_DEFAULT_OFF');
 const settings=generation3RuntimeSettings(terminal),review=await readIndependentDevHoldReview(settings.review);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('GENERATION3_OWNER_REVIEW');
 await secureSocket();
 const selected=generation3ContinuationReviewSettings(process.env);
 if(selected===false)deny('GENERATION3_CONTINUATION_CONFIG');
 const continuationReview=selected?await readGeneration3ContinuationReview():null;
 const p=inspectGeneration3ReceiverCheckpoint(await read(terminal?'/v1/generation3-final-readback':'/v1/generation3-receiver'),{...settings,...(continuationReview?{continuationReview}:{})},generation3NativeConfig(process.env),terminal);
 await secureSocket();
 if(!isGeneration3RuntimeEnabled(terminal))deny('GENERATION3_RECEIVER_DEFAULT_OFF');
 inspectGeneration3ReceiverCheckpoint(p,{...generation3RuntimeSettings(terminal),...(continuationReview?{continuationReview}:{})},generation3NativeConfig(process.env),terminal);
 if(!terminal)g3ReceiverAdmitted.set(p,continuationReview);
 return p;
}
export function requireB00106Generation3ReceiverProof(p,checkpoint){
 if(arguments.length!==2||!isGeneration3RuntimeEnabled()||!g3ReceiverAdmitted.has(p))deny('GENERATION3_AUTHENTICATED_RECEIVER_REQUIRED');
 const a=requireB00106Generation3OperationalCheckpoint(checkpoint);
 const continuationReview=g3ReceiverAdmitted.get(p),selected=generation3ContinuationReviewSettings(process.env);
 if(selected===false||Boolean(selected)!==Boolean(continuationReview)||continuationReview&&(selected.candidateSha!==continuationReview.candidateSha||selected.expectedMergeSha!==continuationReview.mergeSha))deny('GENERATION3_CONTINUATION_CONFIG_CHANGED');
 inspectGeneration3ReceiverCheckpoint(p,{...generation3RuntimeSettings(),...(continuationReview?{continuationReview}:{})},generation3NativeConfig(process.env));
 return assertGeneration3ReceiverBindsCurrentState(p,a);
}

const g3ReservationAdmitted=new WeakSet();
export async function readB00106Generation3ReservationCheckpoint(){
 if(arguments.length!==0||!isGeneration3RuntimeEnabled())deny('GENERATION3_RUNTIME_DEFAULT_OFF');
 const settings=generation3RuntimeSettings(),review=await readIndependentDevHoldReview(settings.review);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('GENERATION3_OWNER_REVIEW');
 await secureSocket();
 const raw=await read('/v1/generation3-reservation-checkpoint');
 await secureSocket();
 const result=inspectGeneration3ReservationCheckpoint(raw,generation3RuntimeSettings(),generation3NativeConfig(process.env),evidenceHash(review));
 g3ReservationAdmitted.add(result);return result;
}
export function requireB00106Generation3ReservationCheckpoint(p){
 if(arguments.length!==1||!isGeneration3RuntimeEnabled()||!g3ReservationAdmitted.has(p))deny('GENERATION3_AUTHENTICATED_RESERVATION_CHECKPOINT_REQUIRED');
 return inspectGeneration3ReservationCheckpoint(p.proof,generation3RuntimeSettings(),generation3NativeConfig(process.env),p.proposal.manifest.reviewEvidenceSha256);
}
