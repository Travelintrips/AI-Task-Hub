// Structural history contract for the existing G3 observer/checkpoint.
// Not an admission token: live state requires independently authenticated DB,
// exact reviewed continuation scope and protected custody via existing gates.
import {canonicalJson,evidenceHash,B006_WORKER} from './b00106-openai-solution.mjs';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {generation3ContinuationNamespace} from './b00106-generation3-forward-source.mjs';
import {inspectGeneration3InitialClaim,inspectGeneration3LifecyclePlan} from './b00106-generation3-lifecycle-binding.mjs';
const deny=x=>{throw Error('B00106_G3_CONTINUATION_HISTORY_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stamp=x=>{const n=new Date(x).getTime();if(!Number.isFinite(n))deny('CLOCK');return n};
const kinds=['B00106_SUCCESSOR_RESERVED','JOB_CLAIMED','B00106_G3_INITIAL_NO_EFFECT_DISPOSITION','JOB_CLAIMED','WORKER_FAILED','JOB_CLAIMED','B00106_SUCCESSOR_SOLUTION','RESULT_RECORDED','CALLBACK_ACK','B00106_SUCCESSOR_ACCEPTED'];
const status={4:'RUNNING',5:'FAILED',6:'RUNNING',7:'RUNNING',8:'WAITING_FOR_ACK',10:'COMPLETED'};
const noGrants=Object.freeze({grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
// The no-effect receipt must refer to actual preserved bytes and current scope;
// never repurpose a synthetic test receipt as live custody.
export function inspectGeneration3ContinuationHistory(input={}){
 return inspectHistory(input,false);
}
// Disposable tests may use a synthetic reservation digest; never a live
// origin or production admission. The runtime export always uses exact pins.
export function inspectGeneration3ContinuationHistoryFixture(input={}){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||input.plan?.fixtureOnly!==true||input.plan?.authorityAuthenticated!==false)deny('FIXTURE_ONLY');
 return inspectHistory(input,true);
}
function inspectHistory({plan,events,row,noEffectReceiptSha256}={},fixture){
 inspectGeneration3LifecyclePlan(plan);
 if((!fixture&&(plan.receiptId!==G3_REPAIR.receiptId||plan.reservationSha256!==G3_REPAIR.reservationSha256))||
 !Array.isArray(events)||!Object.hasOwn(status,events.length)||row?.id!==G3_REPAIR.successorId||
 row.eventCount!==events.length||row.status!==status[events.length]||!hex(noEffectReceiptSha256)||
 events.some((e,n)=>e?.kind!==kinds[n]||n>0&&stamp(e.received_at)<stamp(events[n-1].received_at))||
 new Set(events.map(e=>e.id)).size!==events.length||new Set(events.map(e=>e.event_id)).size!==events.length)deny('EXACT_HISTORY');
 const [reserve,old,disposition,next]=events,r=disposition.payload?.receipt;
 inspectGeneration3InitialClaim(plan,reserve,old);inspectGeneration3InitialClaim(plan,reserve,next);
 if(disposition.sender!=='cst-dev-successor-reconciler'||disposition.event_id!=='b00106-g3-noeffect:'+old.id||
 r?.kind!==(fixture?'B00106_G3_NATIVE_NOEFFECT_DISPOSITION_FIXTURE':'B00106_G3_NATIVE_NOEFFECT_DISPOSITION_V1')||r.fixtureOnly!==fixture||r.commandExecuted!==false||r.qaArtifactAbsent!==true||
 r.successorId!==G3_REPAIR.successorId||r.reservationReceiptId!==reserve.id||r.reservationSha256!==plan.reservationSha256||
 r.oldClaimReceiptId!==old.id||r.oldLeaseFenceHash!==old.payload.leaseFenceHash||
 !hex(r.nativeCaptureSha256)||!hex(r.sourcePairSha256)||stamp(r.oldLeaseExpiresAt)>=stamp(disposition.received_at)||
 stamp(r.oldLeaseExpiresAt)<stamp(old.received_at)||stamp(next.received_at)<stamp(disposition.received_at)||
 evidenceHash(r)!==noEffectReceiptSha256||disposition.payload.receiptSha256!==noEffectReceiptSha256||
 next.event_id!=='b00106-g3-noeffect-claimed:'+old.id||next.payload.noEffectDispositionId!==disposition.id||
 next.payload.noEffectReceiptSha256!==noEffectReceiptSha256||r.sourceCommit!==plan.payload.candidateSha||
 Object.entries(noGrants).some(([k,v])=>r[k]!==v))deny('DISPOSITION_BINDING');
 const context={reservationSha256:plan.reservationSha256,receiptId:reserve.id,oldClaimReceiptId:old.id,newClaimReceiptId:next.id,
  oldLeaseFenceHash:old.payload.leaseFenceHash,newLeaseFenceHash:next.payload.leaseFenceHash,noEffectReceiptSha256};
 const n=fixture?{bindingSha256:evidenceHash(context)}:generation3ContinuationNamespace(context);
 // The physical history is never rewritten. Logical stage counts are merely a
 // projection for legacy validation, and both counts travel together.
 if(events.length>=5&&(events[4].sender!==B006_WORKER||events[4].payload?.proof?.normalClaimReceiptId!==next.id||
  events[4].payload?.proof?.leaseFenceHash!==next.payload.leaseFenceHash))deny('NEW_CLAIM_FAILURE_BINDING');
 if(events.length>=6&&(events[5].sender!==B006_WORKER||events[5].payload?.failureProofHash!==events[4].payload.proof.proofHash))deny('REMEDIAL_BINDING');
 if(events.length>=7&&(events[6].sender!==B006_WORKER||events[6].payload?.proof?.claimReceiptId!==events[5].id||
  events[6].payload?.proof?.failureProofHash!==events[4].payload.proof.proofHash))deny('SOLUTION_BINDING');
 if(events.length>=8&&(events[7].sender!==B006_WORKER||events[7].payload?.proof?.claimReceiptId!==events[5].id||
  events[7].payload?.proof?.solutionProofHash!==events[6].payload.proof.proofHash))deny('RESULT_BINDING');
 if(events.length===10&&(events[8].sender!=='cst-dev-successor-receiver'||events[9].sender!=='cst-dev-successor-owner'||
  events[8].payload?.continuationBindingSha256!==n.bindingSha256||events[8].payload?.physicalEventCount!==8||
  events[9].payload?.proof?.ackReceiptId!==events[8].id||events[9].payload?.proof?.resultReceiptId!==events[7].id))deny('ACK_BINDING');
 const eventCount=events.length-2;
 if(row.batchStatus!==(events.length===10?'PASS':'PENDING')||row.nextStatus!=='PENDING'||row.hasResult!==[3,4,5,6,8].includes(eventCount)||
 row.hasCallback!==[6,8].includes(eventCount)||row.callbackReceived!==(eventCount===8)||row.resultVerified!==(eventCount===8))deny('STATE_DRIFT');
 return Object.freeze({kind:'B00106_G3_CONTINUATION_HISTORY_BINDING_ONLY',successorId:plan.identity.bridgeJobId,
  reservationSha256:plan.reservationSha256,receiptId:plan.receiptId,continuationContext:Object.freeze(context),
  continuationBindingSha256:n.bindingSha256,physicalEventCount:events.length,eventCount,status:row.status,
  structuralOnly:true,independentDbAuthenticated:false,rootCustodyVerified:false,...noGrants});
}
// The independent observer must bind the live row fence and lease expiry to
// the fourth physical event before a continuation handoff can be prepared.
export function inspectGeneration3ContinuationLease({history,row,claim,leaseFenceHash,deadline}={}){
 const lease=stamp(row?.leaseUntil),claimed=stamp(claim?.received_at),end=stamp(deadline);
 if(history?.physicalEventCount!==4||history.status!=='RUNNING'||row?.eventCount!==4||row.status!=='RUNNING'||row.hasLease!==true||
 claim?.id!==history.continuationContext?.newClaimReceiptId||!hex(leaseFenceHash)||leaseFenceHash!==history.continuationContext.newLeaseFenceHash||
 claim.payload?.leaseFenceHash!==leaseFenceHash||lease<=claimed||lease>claimed+600000||lease>end)deny('CONTINUATION_LEASE_BINDING');
 return new Date(lease).toISOString();
}

// Compare two independently acquired state projections under the existing
// parent/child row lock. A changed disposition, fence or count is a denial.
export function assertContinuationLockedState(before,after,locked){
 if(!before||!after||!locked||!same(before,after)||before.physicalEventCount!==locked.physicalEventCount||
 before.eventCount!==locked.eventCount||before.status!==locked.status||before.reservationSha256!==locked.reservationSha256||
 before.continuationBindingSha256!==locked.continuationBindingSha256)deny('LOCKED_STATE_CHANGED');
 return after;
}

// Transport projection for authenticated checkpoint callers. The settings
// must independently select the exact consumed receipt/disposition; absent
// settings cannot silently turn a 10-event history into the historic 8.
export function inspectContinuationCheckpointBinding(state,expected,{terminal=false}={}){
 if(!expected||expected.reservationSha256!==G3_REPAIR.reservationSha256||expected.receiptId!==G3_REPAIR.receiptId||
 !hex(expected.noEffectReceiptSha256)||state?.reservationSha256!==expected.reservationSha256||state.receiptId!==expected.receiptId||
 state.continuationContext?.noEffectReceiptSha256!==expected.noEffectReceiptSha256||
 state.continuationContext?.reservationSha256!==expected.reservationSha256||state.continuationContext?.receiptId!==expected.receiptId||
 state.physicalEventCount!==state.eventCount+2||!Object.hasOwn(status,state.physicalEventCount)||
 status[state.physicalEventCount]!==state.status||terminal!==(state.status==='COMPLETED'))deny('CHECKPOINT_BINDING');
 const namespace=generation3ContinuationNamespace(state.continuationContext);
 if(state.continuationBindingSha256!==namespace.bindingSha256||state.physicalEventCount===4&&
  (typeof state.continuationLeaseExpiresAt!=='string'||!Number.isFinite(Date.parse(state.continuationLeaseExpiresAt))||new Date(state.continuationLeaseExpiresAt).toISOString()!==state.continuationLeaseExpiresAt))deny('CHECKPOINT_BINDING');
 return Object.freeze({continuationContext:Object.freeze({...state.continuationContext}),continuationBindingSha256:namespace.bindingSha256,
  physicalEventCount:state.physicalEventCount});
}
