import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {inspectArchivalOpenClawCandidate as inspect} from './b00106-archival-openclaw-review-candidate.mjs';
const now=Date.now(),h='a'.repeat(64),observerKey=randomBytes(32),reviewerKey=randomBytes(32);
const binding={headSha:'b'.repeat(40),policySha256:h,scopeSha256:h,successorId:randomUUID(),archiveFileSha256:h,journalFileSha256:h,jobSha256:h,eventsSha256:h,confirmationRecordSha256:h,nonceSha256:h};
const no={nativeOriginAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false};
const obs={kind:'CST_B00106_ARCHIVAL_OBSERVER_CANDIDATE_V2',environment:'CST-DEV',...binding,issuedAtMs:now-2000,expiresAtMs:now+88000,observerId:'cst-dev-archival-observer',observedAtMs:now-3000,eventCount:2,status:'RUNNING',archiveFiles:8,readOnly:true,tlsVerified:true,rlsVerified:true,databaseFenceVerified:true,...no};
const rev={kind:'CST_B00106_ARCHIVAL_OPENCLAW_REVIEW_CANDIDATE_V2',environment:'CST-DEV',...binding,issuedAtMs:now-1000,expiresAtMs:now+87000,reviewerAgentId:'cst-engineering-reviewer',runId:randomUUID(),observerEnvelopeSha256:'',decision:'ACCEPT_ARCHIVAL_DISPOSITION_ONLY',...no};
const bytes=c=>c.kind+'\0'+JSON.stringify(c);
const sign=(claims,key)=>({claims,mac:createHmac('sha256',key).update(bytes(claims)).digest('hex')});
const expected={...binding,observerId:obs.observerId,reviewerAgentId:rev.reviewerAgentId,runId:rev.runId};
function fixture(mutate=()=>{}){
 const o={...obs},r={...rev},e={...expected};mutate(o,r,e);
 const observerEnvelope=sign(o,observerKey);
 r.observerEnvelopeSha256=createHash('sha256').update(bytes(o)+'\0'+observerEnvelope.mac).digest('hex');
 return {observerEnvelope,reviewerEnvelope:sign(r,reviewerKey),observerKey,reviewerKey,expected:e,now};
}
test('two synthetic signed envelopes verify but never create live authority',()=>{
 const x=inspect(fixture());assert.equal(x.candidateSignaturesVerified,true);
 for(const k of ['liveTrustEnrolled','nonceConsumed','independentExaminationProven','ownerDecisionAuthorized','liveApplyAuthorized','nativeOriginAuthenticated','grantsClaim','grantsExecution','grantsAck','grantsResult'])assert.equal(x[k],false);
 assert.equal(x.decision,'HOLD');
});
for(const key of Object.keys(binding))test('independently re-signed wrong '+key,()=>{
 assert.throws(()=>inspect(fixture((o,r)=>{o[key]=r[key]=key==='headSha'?'c'.repeat(40):key==='successorId'?randomUUID():'c'.repeat(64)})),/EXACT_DEV_SCOPE/);
});
for(const [name,mutate] of Object.entries({
 prod:(o,r)=>{o.environment=r.environment='PROD'},
 extra:o=>{o.extra=true},
 wrongObserver:o=>{o.observerId='cst-dev-other'},
 wrongAgent:(_,r)=>{r.reviewerAgentId='other'},
 wrongRun:(_,r)=>{r.runId=randomUUID()},
 earlyReview:(_,r)=>{r.issuedAtMs=now-3000},
 expired:o=>{o.expiresAtMs=now-1},
 excessLife:o=>{o.expiresAtMs=now+100000},
 stale:o=>{o.observedAtMs=now-100000},
 falseRead:o=>{o.readOnly=false},
 falseTls:o=>{o.tlsVerified=false},
 falseRls:o=>{o.rlsVerified=false},
 falseFence:o=>{o.databaseFenceVerified=false},
 wrongCount:o=>{o.eventCount=3},
 wrongStatus:o=>{o.status='FAILED'},
 wrongFiles:o=>{o.archiveFiles=7},
 native:o=>{o.nativeOriginAuthenticated=true},
 claim:(_,r)=>{r.grantsClaim=true},
 execution:(_,r)=>{r.grantsExecution=true},
 ack:(_,r)=>{r.grantsAck=true},
 result:(_,r)=>{r.grantsResult=true},
 wrongDecision:(_,r)=>{r.decision='PASS'}
}))test('reject authenticated but invalid '+name,()=>assert.throws(()=>inspect(fixture(mutate)),/B00106_ARCHIVAL_OC_CANDIDATE_/));
test('reject distinct-key failure',()=>assert.throws(()=>inspect({...fixture(),reviewerKey:observerKey}),/DISTINCT_PINNED_CUSTODY/));
test('reject forged MAC',()=>{const x=fixture();x.reviewerEnvelope.mac='0'.repeat(64);assert.throws(()=>inspect(x),/MAC/)});
test('reject re-signed review referencing another observer',()=>{const x=fixture();x.reviewerEnvelope=sign({...x.reviewerEnvelope.claims,observerEnvelopeSha256:'c'.repeat(64)},reviewerKey);assert.throws(()=>inspect(x),/EXACT_REVIEW_BINDING/)});
test('reject stale after completion',()=>assert.throws(()=>inspect({...fixture(),now:now+90000}),/FRESHNESS/));
