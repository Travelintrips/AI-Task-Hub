// Pure validation of the exact root projection. No standalone authority:
// the API client must also authenticate the root socket and current review.
import {inspectPersistedGeneration3ContinuationReceipt,continuationRenewalBinding} from './b00106-generation3-continuation-admission.mjs';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {inspectContinuationCheckpointBinding} from './b00106-generation3-continuation-history.mjs';
import {inspectGeneration3LifecyclePlan} from './b00106-generation3-lifecycle-binding.mjs';
// Nonterminal G3 only: account for authenticated observer and writer round trips.
// Keep the observation timestamp, exact authority, and terminal checks unchanged.
export const G3_OPERATIONAL_MAX_AGE_MS=15_000;
const deny=()=>{throw Error('B00106_GENERATION3_OPERATIONAL_CHECKPOINT_BINDING')};
const grants=['grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'];
const noGrants=o=>grants.every(k=>o?.[k]===false);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x?Date.parse(x):NaN;
const freeze=o=>{if(o&&typeof o==='object'){for(const v of Object.values(o))freeze(v);Object.freeze(o)}return o};
const phase={BLOCKED:[1],RUNNING:[2,4,5],FAILED:[3],WAITING_FOR_ACK:[6]};
export function inspectGeneration3OperationalCheckpoint(o,settings,reviewDigest,now=Date.now()){
 if(!exact(o,['kind','environment','generation','state','reservation','custody','reviewEvidenceSha256','candidateSha','mergeSha',...grants])||
 o.kind!=='B00106_GENERATION3_OPERATIONAL_CHECKPOINT_V1'||o.environment!=='CST-DEV'||o.generation!==3||
 !hex(reviewDigest)||o.reviewEvidenceSha256!==reviewDigest||o.candidateSha!==settings?.review?.candidateSha||
 o.mergeSha!==settings?.review?.expectedMergeSha||!noGrants(o)||!Number.isFinite(now))deny();
 const plan=inspectGeneration3LifecyclePlan(o.reservation),p=plan.payload,s=o.state,c=o.custody,a=settings.consent;
 const continued=s?.physicalEventCount!==undefined;
 const renewal=continuationRenewalBinding(settings.continuationReview,now);
 const activeDeadline=renewal?.renewalDeadline??a.deadline;
 // A renewal may observe only the exact consumed reservation: before the
 // disposition, the original expired claim must be the sole initial claim.
 if(renewal&&(plan.identity.bridgeJobId!==G3_REPAIR.successorId||plan.receiptId!==G3_REPAIR.receiptId||
  plan.reservationSha256!==G3_REPAIR.reservationSha256||p.refreshDeadline!==G3_REPAIR.deadline||
  (!continued&&(s?.status!=='RUNNING'||s.eventCount!==2))))deny();
 if(continued){
  const selected=settings.continuationReview?inspectPersistedGeneration3ContinuationReceipt(s.continuationReceipt,settings.continuationReview,p.exclusionSha256):settings.continuationExpected;
  inspectContinuationCheckpointBinding(s,selected);
  if(s.physicalEventCount===4&&stamp(s.continuationLeaseExpiresAt)>stamp(activeDeadline))deny();
 }

 if(!exact(plan,['identity','payload','reservationSha256','receiptId'])||!uuid(plan.receiptId)||
 p.candidateSha!==o.candidateSha||p.mergeSha!==o.mergeSha||p.reviewEvidenceSha256!==reviewDigest||
 p.refreshApprovalPr!==a.prNumber||p.refreshApprovalHead!==a.approvalHead||p.refreshDeadline!==a.deadline||
 p.refreshConsentBaseSha!==a.consentBaseSha||p.refreshDeployedSha!==a.deployedSha||!hex(p.authorizationManifestSha256)||
 !hex(p.exclusionSha256)||!uuid(p.priorDispositionEventId)||p.priorDispositionEventId===plan.receiptId||
 !Number.isFinite(stamp(p.refreshReviewedAt))||!Number.isFinite(stamp(a.deadline))||
 stamp(p.refreshReviewedAt)>now||stamp(activeDeadline)<=now||stamp(a.deadline)-stamp(p.refreshReviewedAt)>14400000)deny();
 if(!exact(s,['kind','environment','generation','successorId','reservationSha256','receiptId','priorDispositionEventId','priorDispositionSha256','priorR11LedgerSha256',
 'approvalPr','approvalHead','deadline','eventCount','status','batchStatus','nextStatus','observedAt','scopePolicyVerified','ledgerRlsVerified','independentDbAuthenticated','rootCustodyVerified',...(continued?['physicalEventCount','continuationContext','continuationBindingSha256',...(settings.continuationReview?['continuationReceipt']:[]),...(s.physicalEventCount===4?['continuationLeaseExpiresAt']:[])]:[]),...grants])||
 s.kind!=='B00106_GENERATION3_CONSUMED_STATE_V1'||s.environment!=='CST-DEV'||s.generation!==3||s.successorId!==plan.identity.bridgeJobId||
 s.reservationSha256!==plan.reservationSha256||s.receiptId!==plan.receiptId||s.priorDispositionEventId!==p.priorDispositionEventId||
 s.priorDispositionSha256!==p.priorDispositionSha256||s.priorR11LedgerSha256!==p.priorR11LedgerSha256||
 s.approvalPr!==a.prNumber||s.approvalHead!==a.approvalHead||s.deadline!==a.deadline||
 !Object.hasOwn(phase,s.status)||!phase[s.status].includes(s.eventCount)||s.batchStatus!=='PENDING'||s.nextStatus!=='PENDING'||
 s.scopePolicyVerified!==true||s.ledgerRlsVerified!==true||s.independentDbAuthenticated!==true||s.rootCustodyVerified!==false||!noGrants(s)||
 !Number.isFinite(stamp(s.observedAt))||stamp(s.observedAt)>now||now-stamp(s.observedAt)>G3_OPERATIONAL_MAX_AGE_MS)deny();
 if(!exact(c,['kind','exclusionSha256','currentObservationSha256','observedAt','expiresAt','rootCustodyVerified','structuralOnly',...grants])||
 c.kind!=='B00106_G3_RECOVERY_CUSTODY_READBACK_V1'||c.rootCustodyVerified!==true||c.structuralOnly!==false||!noGrants(c)||
 c.exclusionSha256!==p.exclusionSha256||!hex(c.currentObservationSha256)||!Number.isFinite(stamp(c.observedAt))||
 !Number.isFinite(stamp(c.expiresAt))||stamp(c.observedAt)>stamp(s.observedAt)||stamp(c.expiresAt)-stamp(c.observedAt)!==900000||stamp(c.expiresAt)<=now)deny();
 return freeze(structuredClone(o));
}
