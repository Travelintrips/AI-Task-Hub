// Structural contract for the existing root socket. The authenticated IPC
// client admits only an exact current review + root readback; no caller can
// turn this pure object into a lease, a disposition, or an execution grant.
import {canonicalJson,evidenceHash} from './b00106-openai-solution.mjs';
import {inspectGeneration3InitialClaim} from './b00106-generation3-lifecycle-binding.mjs';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {G3_CONTINUATION_SCOPE as scope,continuationScopeBytes} from './b00106-generation3-continuation-review.mjs';
const deny=x=>{throw Error('B00106_G3_CONTINUATION_ADMISSION_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const freeze=o=>{if(o&&typeof o==='object'){for(const v of Object.values(o))freeze(v);Object.freeze(o)}return o};
const grants={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const ng=x=>Object.keys(grants).every(k=>x?.[k]===false);
const stamp=x=>{const n=Date.parse(x);if(!Number.isFinite(n)||new Date(n).toISOString()!==x)deny('CLOCK');return n};
export function buildGeneration3ContinuationAdmission({review,native,custody,now=Date.now()}={}){
 const p=native?.priorClaim,c=native?.classification,f=native?.forwardSource;
 if(review?.kind!=='B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY'||review.githubReadAuthenticated!==true||
 review.scopeSha256!==evidenceHash(continuationScopeBytes())||review.deadline!==G3_REPAIR.deadline||!hex(review.reviewEvidenceSha256)||!/^[a-f0-9]{40}$/.test(review.candidateSha??'')||!/^[a-f0-9]{40}$/.test(review.mergeSha??'')||review.candidateSha===review.mergeSha||!ng(review)||
 !Number.isFinite(now)||now>=stamp(review.deadline))deny('REVIEW');
 if(native?.kind!=='B00106_G3_NATIVE_NOEFFECT_ROOT_READBACK_V1'||native.rootProtectedBundleVerified!==true||
 native.independentDbAuthenticated!==true||native.independentOriginAuthenticated!==false||native.rootCustodyVerified!==false||
 native.bundleSha256!==scope.nativeBundleSha256||!ng(native)||p?.kind!=='B00106_G3_PRIOR_CLAIM_READBACK_V1'||
 p.independentDbAuthenticated!==true||p.rootCustodyVerified!==false||p.successorId!==scope.successorId||
 p.reservationSha256!==scope.reservationSha256||p.receiptId!==scope.reservationReceiptId||!uuid(p.oldClaimReceiptId)||
 p.oldClaimReceiptId===p.receiptId||!hex(p.oldLeaseFenceHash)||p.oldLeaseExpiresAt!=='2026-12-23T10:42:23.229Z'||
 p.eventCount!==2||stamp(p.oldLeaseExpiresAt)>=stamp(p.observedAt)||stamp(p.observedAt)>now||now-stamp(p.observedAt)>15000||!ng(p))deny('NATIVE_PRIOR_CLAIM');
 if(c?.kind!=='B00106_G3_NATIVE_NOEFFECT_READBACK_V1'||c.classification!=='REPORTED_PRE_EXECUTION_BLOCKED'||c.independentOriginAuthenticated!==false||
 c.successorId!==scope.successorId||c.reservationSha256!==scope.reservationSha256||c.runId!=='915d4d1b-6276-4bab-9030-cfee6807056c'||
 c.sessionId!=='055280f2-c92a-4dee-9693-493ad01486ca'||c.filesSha256?.['initial-native.capture.json']!==scope.nativeCaptureSha256||
 f?.kind!=='B00106_G3_FORWARD_SOURCE_BINDING_ONLY'||f.reservationSha256!==scope.reservationSha256||f.receiptId!==scope.reservationReceiptId||
 f.sourceCommit!==scope.historicalCandidate||f.sourcePairSha256!==scope.sourcePairSha256||f.correctedHead!==scope.reviewedCorrectedHead||
 f.correctedMerge!==scope.reviewedCorrectedMerge)deny('EXACT_NATIVE_SOURCE');
 if(custody?.kind!=='B00106_G3_RECOVERY_CUSTODY_READBACK_V1'||custody.rootCustodyVerified!==true||custody.structuralOnly!==false||
 !hex(custody.exclusionSha256)||!hex(custody.currentObservationSha256)||!ng(custody)||
 stamp(custody.expiresAt)-stamp(custody.observedAt)!==900000||stamp(custody.observedAt)>stamp(p.observedAt)||stamp(custody.expiresAt)<=now)deny('CURRENT_R11_CUSTODY');
 // Immutable receipt intentionally excludes fresh observation timestamps and
 // renewable custody digest. Old claim, native bytes and exact review bind it.
 const receipt={kind:'B00106_G3_NATIVE_NOEFFECT_DISPOSITION_V1',fixtureOnly:false,independentOriginAuthenticated:false,
 successorId:scope.successorId,reservationSha256:scope.reservationSha256,reservationReceiptId:scope.reservationReceiptId,
 oldClaimReceiptId:p.oldClaimReceiptId,oldLeaseFenceHash:p.oldLeaseFenceHash,oldLeaseExpiresAt:p.oldLeaseExpiresAt,
 nativeRunId:c.runId,nativeCaptureSha256:scope.nativeCaptureSha256,nativeBundleSha256:scope.nativeBundleSha256,
 sourcePairSha256:scope.sourcePairSha256,sourceCommit:scope.historicalCandidate,commandExecuted:false,qaArtifactAbsent:true,
 continuationScopeSha256:review.scopeSha256,continuationReviewEvidenceSha256:review.reviewEvidenceSha256,
 reviewedCandidateSha:review.candidateSha,reviewedMergeSha:review.mergeSha,exclusionSha256:custody.exclusionSha256,deadline:review.deadline,...grants};
 return freeze(structuredClone({kind:'B00106_G3_CONTINUATION_ADMISSION_READBACK_V1',receipt,receiptSha256:evidenceHash(receipt),
 review,native,custody,observedAt:p.observedAt,...grants}));
}
export function inspectGeneration3ContinuationAdmission(p,review,now=Date.now()){
 if(!p||!same(p.review,review))deny('REVIEW_CHANGED');
 const expected=buildGeneration3ContinuationAdmission({review,native:p.native,custody:p.custody,now});
 if(!same(p,expected))deny('PROJECTION_CHANGED');
 return expected;
}

// Called after the existing parent/predecessor/child locks, immediately before
// appending the no-effect disposition and rotating the same child's fence.
export function assertGeneration3ContinuationLockedAdmission({before,after,plan,events,job,at}={}){
 const now=new Date(at).getTime();
 if(!Number.isFinite(now)||!before||!after||before.receiptSha256!==after.receiptSha256||!same(before.receipt,after.receipt)||
 !same(before.review,after.review)||!Array.isArray(events)||events.length!==2)deny('LOCKED_ADMISSION_CHANGED');
 const r=after.receipt,[reserved,claim]=events;
 inspectGeneration3InitialClaim(plan,reserved,claim);
 if(r.reservationSha256!==plan.reservationSha256||r.reservationReceiptId!==reserved.id||r.oldClaimReceiptId!==claim.id||
 r.oldLeaseFenceHash!==claim.payload.leaseFenceHash||r.sourceCommit!==plan.payload.candidateSha||r.exclusionSha256!==plan.payload.exclusionSha256||
 job?.id!==r.successorId||job.status!=='RUNNING'||job.owner!=='gpt02-dev'||typeof job.lease_token!=='string'||evidenceHash(job.lease_token)!==r.oldLeaseFenceHash||
 new Date(job.lease_until).getTime()!==stamp(r.oldLeaseExpiresAt)||stamp(r.oldLeaseExpiresAt)>=now||now>=stamp(r.deadline)||
 job.result_summary!==null||job.callback_id!==null||job.callback_received_at!==null||job.result_verified_at!==null)deny('LOCKED_CLAIM_CHANGED');
 return r;
}

// A committed disposition must refer to the very same exact reviewed scope.
// Once appended, the digest is reconstructed from the independent ledger,
// not supplied by an HTTP caller or chosen from a different receipt.
export function inspectPersistedGeneration3ContinuationReceipt(r,review,exclusionSha256){
 const exactKeys=['kind','fixtureOnly','independentOriginAuthenticated','successorId','reservationSha256','reservationReceiptId',
 'oldClaimReceiptId','oldLeaseFenceHash','oldLeaseExpiresAt','nativeRunId','nativeCaptureSha256','nativeBundleSha256','sourcePairSha256',
 'sourceCommit','commandExecuted','qaArtifactAbsent','continuationScopeSha256','continuationReviewEvidenceSha256','reviewedCandidateSha','reviewedMergeSha','exclusionSha256','deadline',...Object.keys(grants)];
 if(!r||!same(Object.keys(r).sort(),exactKeys.sort())||r.kind!=='B00106_G3_NATIVE_NOEFFECT_DISPOSITION_V1'||r.fixtureOnly!==false||
 r.independentOriginAuthenticated!==false||r.successorId!==scope.successorId||r.reservationSha256!==scope.reservationSha256||
 r.reservationReceiptId!==scope.reservationReceiptId||!uuid(r.oldClaimReceiptId)||r.oldClaimReceiptId===r.reservationReceiptId||!hex(r.oldLeaseFenceHash)||
 r.oldLeaseExpiresAt!=='2026-12-23T10:42:23.229Z'||r.nativeRunId!=='915d4d1b-6276-4bab-9030-cfee6807056c'||
 r.nativeCaptureSha256!==scope.nativeCaptureSha256||r.nativeBundleSha256!==scope.nativeBundleSha256||r.sourcePairSha256!==scope.sourcePairSha256||
 r.sourceCommit!==scope.historicalCandidate||r.commandExecuted!==false||r.qaArtifactAbsent!==true||!ng(r)||
 review?.githubReadAuthenticated!==true||review.scopeSha256!==evidenceHash(continuationScopeBytes())||r.continuationScopeSha256!==review.scopeSha256||
 r.continuationReviewEvidenceSha256!==review.reviewEvidenceSha256||r.reviewedCandidateSha!==review.candidateSha||
 r.reviewedMergeSha!==review.mergeSha||r.exclusionSha256!==exclusionSha256||!hex(exclusionSha256)||r.deadline!==scope.deadline||review.deadline!==scope.deadline)deny('PERSISTED_RECEIPT_CHANGED');
 return Object.freeze({reservationSha256:r.reservationSha256,receiptId:r.reservationReceiptId,noEffectReceiptSha256:evidenceHash(r)});
}
