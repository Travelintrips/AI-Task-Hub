// Source-only candidate. No client, DB write, role, route, or authority.
// A structurally valid object is NOT authenticated evidence.
import {readFileSync} from 'node:fs';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const scope=Object.freeze(JSON.parse(readFileSync(new URL('../../docs/ops/b00106-r11-no-effect-disposition-scope.json',import.meta.url),'utf8')));
export const R11_SCOPE_SHA=evidenceHash(scope);
export const r11CandidateScope=()=>structuredClone(scope);
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const exact=(a,b)=>canonicalJson(a)===canonicalJson(b);
const deny=x=>{throw Error('B00106_R11_GENERATION3_'+x)};
const when=x=>{const n=Date.parse(x);if(!Number.isFinite(n))deny('CLOCK');return n};
const noGrant=Object.freeze({grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
export function inspectCandidateProjection(p){
 const ids=[scope.parentId,scope.historicalArchivedId,scope.r11Id,scope.nextId];
 if(new Set(ids).size!==ids.length||!ids.every(uuid))deny('IDENTITY');
 if(!p||p.environment!==scope.environment||p.projectRef!==scope.projectRef||p.parentId!==scope.parentId||
 p.archivedId!==scope.historicalArchivedId||p.r11Id!==scope.r11Id||p.nextId!==scope.nextId)deny('SCOPE');
 if(p.parentStatus!=='BLOCKED'||p.archivedStatus!=='FAILED'||p.r11Status!=='RUNNING'||
 p.batchB006!=='PENDING'||p.batchB007!=='PENDING'||p.eventCount!==2||p.activeSessions!==0||p.nextCollisionCount!==0||
 p.callbackAbsent!==true||p.resultAbsent!==true)deny('EXACT_STATE');
 if(p.leaseExpiresAt!==scope.leaseExpiresAt||when(p.observedAt)<=when(p.leaseExpiresAt))deny('LEASE_NOT_EXPIRED');
 if(p.reservationReceiptId!==scope.reservationReceiptId||p.reservationSha256!==scope.reservationSha256||
 p.refreshProofSha256!==scope.refreshProofSha256||p.consentPr!==scope.consentPr||
 p.consumed!==true||p.consumptionCount!==1||p.initialClaimCount!==1||
 !uuid(p.claimReceiptId)||p.claimReceiptId===p.reservationReceiptId||
 !sha(p.r11RowSha256)||!sha(p.r11EventsSha256)||!sha(p.parentHistorySha256)||!sha(p.archivedHistorySha256)||
 !sha(p.leaseFenceSha256)||!sha(p.ledgerRowSha256)||!sha(p.predecessorAcceptanceSha256))deny('HISTORY');
 if(!exact(p.nativeFiles,scope.nativeFiles)||!exact(p.absentFiles,scope.absentFiles)||
 p.nativeOutcome!==scope.nativeOutcome||p.commandExecuted!==false||p.dellObservedAt!==scope.dellObservedAt)deny('NO_EFFECT');
 if(p.holdMergeSha!==scope.holdMergeSha||p.flagsOff!==9||p.globalWorkers!==false||p.productionChanges!==false)deny('HOLD');
 return Object.freeze({kind:'B00106_R11_DISPOSITION_STRUCTURAL_PLAN_ONLY',scopeSha256:R11_SCOPE_SHA,
  r11Id:scope.r11Id,nextId:scope.nextId,generation:3,priorReservationReceiptId:scope.reservationReceiptId,
  claimReceiptId:p.claimReceiptId,expectedRowSha256:p.r11RowSha256,expectedEventsSha256:p.r11EventsSha256,
  expectedLedgerSha256:p.ledgerRowSha256,projectionSha256:evidenceHash(p),
  administrativeDispositionOnly:true,authenticatedEvidence:false,ownerTransitionAuthorized:false,
  reviewRequired:true,liveApplyAllowed:false,...noGrant});
}
// Draft generation identity cannot authorize reservation. No aliases or replay.
export function candidateGenerationIdentity(plan){
 if(plan?.kind!=='B00106_R11_DISPOSITION_STRUCTURAL_PLAN_ONLY'||plan.scopeSha256!==R11_SCOPE_SHA||
 plan.r11Id!==scope.r11Id||plan.nextId!==scope.nextId||plan.generation!==3||
 plan.liveApplyAllowed!==false||plan.authenticatedEvidence!==false||Object.keys(noGrant).some(k=>plan[k]!==false))
 deny('PLAN');
 const key='b00106-successor-replacement-v2:'+scope.r11Id;
 return Object.freeze({kind:'B00106_GENERATION3_IDENTITY_PROPOSAL_ONLY',generation:3,jobId:scope.nextId,
  parentId:scope.parentId,previousGenerationId:scope.r11Id,idempotencyKey:key,externalId:key+':'+scope.nextId,
  reservationEventId:'b00106-successor-replacement-reserved-v2:'+scope.r11Id,
  priorConsentReusable:false,newConsentRequired:true,requiresCommittedDisposition:true,
  requiresExactNewRlsReview:true,requiresIndependentReadback:true,liveApplyAllowed:false,...noGrant});
}
