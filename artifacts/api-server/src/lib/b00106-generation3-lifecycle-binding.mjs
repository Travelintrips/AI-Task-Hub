import {generation3Identity} from './b00106-generation3-atomic-reservation.mjs';
import {CLICK_KIND} from './b00106-generation3-click-review.mjs';
import {canonicalJson,evidenceHash} from './b00106-openai-solution.mjs';
import {G3_CONSUMED_LEDGER_SQL,inspectGeneration3FixtureConsumption} from './b00106-generation3-consumed-ledger.mjs';
const i=generation3Identity(),deny=x=>{throw Error('B00106_G3_LIFECYCLE_'+x)},same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),at=x=>new Date(x).getTime();
export function inspectGeneration3LifecyclePlan(plan){
 const p=plan?.payload;
 if(!plan||!same(plan.identity,i)||!p||p.kind!=='B00106_SUCCESSOR_RESERVED'||p.generation!==3||p.version!==3||
 p.scope!=='CST-DEV-B00106-GENERATION3-REFRESH'||p.refreshProofDomain!==CLICK_KIND||
 Object.entries(i).some(([k,v])=>p[k]!==v)||plan.reservationSha256!==evidenceHash(p)||
 !sha(p.priorDispositionSha256)||!sha(p.priorR11LedgerSha256)||!sha(p.archivedJobSha256)||!sha(p.archivedHistorySha256)||
 !sha(p.priorConfirmationRecordSha256)||p.refreshApprovalPr===549||p.globalWorkers!==false||p.productionChanges!==false||
 ['grantsClaim','grantsExecution','grantsResult','grantsAck'].some(k=>p[k]!==false))deny('EXACT_PLAN');
 return plan;
}
export function inspectGeneration3InitialClaim(plan,reservation,claim){
 const p=inspectGeneration3LifecyclePlan(plan).payload;
 if(!reservation||reservation.id!==plan.receiptId||reservation.event_id!==i.reservationEventId||reservation.kind!=='B00106_SUCCESSOR_RESERVED'||
 reservation.sender!=='cst-dev-successor-producer'||!same(reservation.payload,p)||
 !claim||claim.kind!=='JOB_CLAIMED'||claim.sender!=='gpt02-dev'||claim.payload?.initial!==true||
 claim.payload.reservationReceiptId!==reservation.id||claim.payload.reservationSha256!==plan.reservationSha256||
 claim.payload.confirmationRecordSha256!==p.priorConfirmationRecordSha256||
 !sha(claim.payload.leaseFenceHash)||claim.payload.candidateSha!==p.candidateSha||
 ![at(p.refreshReviewedAt),at(p.refreshDeadline),at(reservation.received_at),at(claim.received_at)].every(Number.isFinite)||
 at(reservation.received_at)<at(p.refreshReviewedAt)||at(claim.received_at)<at(reservation.received_at)||at(claim.received_at)>=at(p.refreshDeadline))deny('CLAIM_BINDING');
 return true;
}
export function requireGeneration3FixturePlan(plan){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||process.env.APP_ENV!=='development'||
 process.env.B00106_GENERATION3_LIFECYCLE_FIXTURE!=='true'||process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true'||
 plan?.fixtureOnly!==true||plan.authorityAuthenticated!==false)deny('DISPOSABLE_ONLY');
 return inspectGeneration3LifecyclePlan(plan);
}
// Only the isolated lifecycle path calls this on a previously admitted fixture
// connection. It never turns a structural ledger into a live consent.
export async function requireGeneration3FixtureLedger(client,plan){
 requireGeneration3FixturePlan(plan);
 const q=await client.query(G3_CONSUMED_LEDGER_SQL);
 if(q.rowCount!==1||q.rows?.length!==1)deny('EXACT_LEDGER');
 const row=inspectGeneration3FixtureConsumption(q.rows[0],plan.reservationSha256);
 if(row.receiptId!==plan.receiptId||row.reservationSha256!==plan.reservationSha256)deny('LEDGER_BINDING');
 return row;
}

// Use the transaction clock after acquiring the row lock; a claim cannot
// issue a lease past the deadline. Terminal readback remains read-only.
export function requireGeneration3Window(plan,now,leaseUntil=now){
 const p=inspectGeneration3LifecyclePlan(plan).payload;
 const n=at(now),end=at(leaseUntil),deadline=at(p.refreshDeadline),review=at(p.refreshReviewedAt);
 if(![n,end,deadline,review].every(Number.isFinite)||n<review||end<n||n>=deadline||end>deadline||deadline-review>14400000)deny('CONSENT_WINDOW');
 return true;
}
