import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {CLICK_KIND} from '../../artifacts/api-server/src/lib/b00106-generation3-click-review.mjs';
import {evidenceHash,B006_WORKER} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {inspectGeneration3PriorClaim,inspectExactGeneration3PriorClaim,G3_PRIOR_CLAIM_FENCE_SQL} from '../../artifacts/api-server/src/lib/b00106-generation3-prior-claim.mjs';
import {readAuthenticatedGeneration3PriorClaim} from './b00106-generation3-consumed-state-reader.mjs';
function fixture(){
 const i=generation3Identity(),h='a'.repeat(64),now=Date.parse('2026-12-23T11:00:00Z'),stamp=n=>new Date(now+n).toISOString(),token=randomUUID(),hash=evidenceHash(token);
 const payload={...i,kind:'B00106_SUCCESSOR_RESERVED',generation:3,version:3,scope:'CST-DEV-B00106-GENERATION3-REFRESH',refreshProofDomain:CLICK_KIND,
 priorDispositionSha256:h,priorR11LedgerSha256:h,archivedJobSha256:h,archivedHistorySha256:h,priorConfirmationRecordSha256:h,refreshApprovalPr:570,
 globalWorkers:false,productionChanges:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,candidateSha:'b'.repeat(40),
 refreshReviewedAt:stamp(-3600000),refreshDeadline:stamp(3600000)};
 const plan={identity:i,payload,reservationSha256:evidenceHash(payload),receiptId:randomUUID()};
 const events=[{id:plan.receiptId,event_id:i.reservationEventId,kind:'B00106_SUCCESSOR_RESERVED',sender:'cst-dev-successor-producer',payload,received_at:stamp(-3000000)},
 {id:randomUUID(),event_id:'claimed:'+token,kind:'JOB_CLAIMED',sender:B006_WORKER,payload:{initial:true,reservationReceiptId:plan.receiptId,reservationSha256:plan.reservationSha256,
 confirmationRecordSha256:h,candidateSha:payload.candidateSha,leaseFenceHash:hash},received_at:stamp(-1200000)}];
 const row={id:i.bridgeJobId,eventCount:2,identityCount:1,sessionCount:0,parentStatus:'BLOCKED',batchStatus:'PENDING',nextStatus:'PENDING',status:'RUNNING',owner:B006_WORKER,
 hasLease:true,hasResult:false,hasCallback:false,callbackReceived:false,resultVerified:false,leaseUntil:stamp(-60000),observedAt:stamp(-1000)};
 return {input:{plan,row,events,leaseFenceHash:hash,now},token};
}
test('expired claim projection binds actual event ID and database fence but never exposes lease token',()=>{
 const {input,token}=fixture(),p=inspectGeneration3PriorClaim(input);
 assert.equal(p.oldClaimReceiptId,input.events[1].id);assert.equal(p.oldLeaseFenceHash,input.leaseFenceHash);
 assert.equal(p.independentDbAuthenticated,false);assert.equal(p.grantsClaim,false);assert.equal(JSON.stringify(p).includes(token),false);
 assert.match(G3_PRIOR_CLAIM_FENCE_SQL,/sha256/);assert.doesNotMatch(G3_PRIOR_CLAIM_FENCE_SQL,/SELECT lease_token/i);
 assert.throws(()=>inspectExactGeneration3PriorClaim(input),/INCIDENT_CHANGED/);
});
test('reject changed fence, event identity, extra history, observed effect, stale or still-live lease',()=>{
 const {input}=fixture();
 for(const patch of [{leaseFenceHash:'c'.repeat(64)},{events:[...input.events,input.events[1]]},
 {events:[input.events[0],{...input.events[1],event_id:'claimed:'+randomUUID()}]},
 {row:{...input.row,hasResult:true}},{row:{...input.row,leaseUntil:new Date(input.now+1000).toISOString()}},
 {row:{...input.row,observedAt:new Date(input.now-16000).toISOString()}}])
  assert.throws(()=>inspectGeneration3PriorClaim({...input,...patch}),/B00106_/);
});
test('fixed root no-input reader rejects injected context and ordinary test environment',async()=>{
 await assert.rejects(readAuthenticatedGeneration3PriorClaim({client:{}}),/ROOT_DEFAULT_OFF/);
 await assert.rejects(readAuthenticatedGeneration3PriorClaim(),/ROOT_DEFAULT_OFF/);
});
