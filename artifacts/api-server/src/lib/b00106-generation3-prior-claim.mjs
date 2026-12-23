// Read-only binding for a consumed, expired initial claim. The database lease
// token never leaves the observer; only its SHA-256 fingerprint is projected.
import {inspectGeneration3InitialClaim} from './b00106-generation3-lifecycle-binding.mjs';
import {evidenceHash,B006_WORKER} from './b00106-openai-solution.mjs';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
const deny=x=>{throw Error('B00106_G3_PRIOR_CLAIM_'+x)};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const grants={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
export const G3_PRIOR_CLAIM_FENCE_SQL="SELECT encode(sha256(convert_to(lease_token::text,'UTF8')),'hex') AS \"leaseFenceHash\" FROM ai_task_bridge.jobs WHERE id=$1::uuid AND status='RUNNING' AND lease_token IS NOT NULL";
export function inspectGeneration3PriorClaim({plan,row,events,leaseFenceHash,now=Date.now()}={}){
 if(!Array.isArray(events)||events.length!==2||row?.eventCount!==2||row.id!==plan?.identity?.bridgeJobId||row.identityCount!==1||row.sessionCount!==0||
 row.parentStatus!=='BLOCKED'||row.batchStatus!=='PENDING'||row.nextStatus!=='PENDING'||row.status!=='RUNNING'||row.owner!==B006_WORKER||
 row.hasLease!==true||row.hasResult!==false||row.hasCallback!==false||row.callbackReceived!==false||row.resultVerified!==false||
 !hex(leaseFenceHash)||!Number.isFinite(now))deny('EXACT_STATE');
 const [reservation,claim]=events;
 inspectGeneration3InitialClaim(plan,reservation,claim);
 const lease=new Date(row.leaseUntil).getTime(),observed=new Date(row.observedAt).getTime(),claimed=new Date(claim.received_at).getTime();
 if(!uuid(claim.id)||claim.id===reservation.id||!claim.event_id?.startsWith('claimed:')||!uuid(claim.event_id.slice(8))||
 evidenceHash(claim.event_id.slice(8))!==leaseFenceHash||claim.payload.leaseFenceHash!==leaseFenceHash||
 ![lease,observed,claimed].every(Number.isFinite)||lease<=claimed||lease>=observed||observed>now||now-observed>15000)deny('EXPIRED_FENCE');
 return Object.freeze({kind:'B00106_G3_PRIOR_CLAIM_READBACK_V1',reservationSha256:plan.reservationSha256,receiptId:reservation.id,
 successorId:row.id,oldClaimReceiptId:claim.id,oldLeaseFenceHash:leaseFenceHash,oldLeaseExpiresAt:new Date(lease).toISOString(),
 observedAt:new Date(observed).toISOString(),eventCount:2,independentDbAuthenticated:false,rootCustodyVerified:false,...grants});
}
export function inspectExactGeneration3PriorClaim(input){
 const proof=inspectGeneration3PriorClaim(input);
 if(proof.reservationSha256!==G3_REPAIR.reservationSha256||proof.receiptId!==G3_REPAIR.receiptId||
 proof.successorId!==G3_REPAIR.successorId||proof.oldLeaseExpiresAt!=='2026-12-23T10:42:23.229Z'||
 input.plan.payload.candidateSha!==G3_REPAIR.priorHead)deny('INCIDENT_CHANGED');
 return proof;
}
