import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceHash,B006_RETIRED_OPERATION} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {replacementArchiveFixture} from '../../artifacts/api-server/src/lib/b00106-replacement-test-fixture.mjs';
import {buildReplacementGenerationProposal,inspectReplacementArchive,REPLACEMENT_ACTION,REPLACEMENT_ID,REPLACEMENT_ARCHIVED_ID}
 from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {inspectReplacementHistoricalExclusion} from './b00106-replacement-archive-reader.mjs';
import {assessB00106Pr480Transition,PR479,PR480} from './b00106-pr480-transition-assessment.mjs';

const h=x=>x.repeat(64),now='2026-12-19T09:25:00.000Z';
function fixture(){
 const {scope,archive}=replacementArchiveFixture();
 archive.observedAt=now;
 const facts=inspectReplacementArchive(scope,archive);
 function version(pin,at,reviewedAt,legacyHash){
  const config={sourceCommit:pin.head,releaseId:'fixture-'+pin.pr,provider:'openai',node:'/fixture/node',model:'fixture-model'};
  const plan={kind:'B00106_SUCCESSOR_ACTIVATION_PLAN',version:1,environment:'CST-DEV',
   successorId:REPLACEMENT_ID,candidateSha:pin.head,mergeSha:pin.merge,config,configSha256:evidenceHash(config),
   exclusionSha256:legacyHash,administrativeCustodyRequired:true};
  const receipt={kind:'B00106_REPLACEMENT_ADMINISTRATIVE_EXCLUSION_V1',version:1,environment:'CST-DEV',host:'DELL',
   archivedSuccessorId:REPLACEMENT_ARCHIVED_ID,replacementId:REPLACEMENT_ID,candidateSha:pin.head,mergeSha:pin.merge,
   configSha256:plan.configSha256,legacyExclusionSha256:plan.exclusionSha256,
   archivedJobSha256:facts.archivedJobSha256,archivedHistorySha256:facts.archivedHistorySha256,
   archivalReceiptSha256:facts.archivalReceiptSha256,observedAt:at,observationId:'fixture-review-'+pin.pr,
   scope:'MANAGED_ARCHIVED_SUCCESSOR_ONLY',managedOldProcessCount:0,managedOldServiceCount:0,
   managedOldExecutionTaskCount:0,oldAdmissionRevoked:true,protectedArchiveAclVerified:true,
   independentAdministratorReadback:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
  const reviewEvidence={headSha:pin.head,ciHeadSha:pin.head,author:'fixture-author',reviewer:'fixture-reviewer',
   reviewId:String(pin.pr),state:'APPROVED',ciConclusion:'success',reviewedAt};
  return {plan,receipt,reviewEvidence};
 }
 const prior=version(PR479,'2026-12-19T06:59:00.000Z','2026-12-19T06:55:00.000Z',h('a'));
 const target=version(PR480,'2026-12-19T09:20:00.000Z','2026-12-19T08:40:00.000Z',h('b'));
 const e=inspectReplacementHistoricalExclusion({receipt:prior.receipt,rootPlan:prior.plan,archiveFacts:facts,now:Date.parse(now)});
 const p=buildReplacementGenerationProposal({scope,archive,review:{candidateSha:PR479.head,
  reviewEvidenceSha256:evidenceHash(prior.reviewEvidence),exclusionSha256:e.exclusionSha256}});
 const c={job_id:B006_RETIRED_OPERATION,action:REPLACEMENT_ACTION,historical_receipt_sha256:p.manifest.archivedReceiptSha256,
  snapshot_sha256:p.manifestSha256,candidate_sha:PR479.head,review_evidence_sha256:p.manifest.reviewEvidenceSha256,
  ticket_sha256:h('c'),issue_nonce_sha256:h('d')};
 const a={...c,consent_sha256:h('e'),otp_attempt_sha256:h('f')};
 return {scope,archive,dbObservedAt:now,prior,target,visibility:{archived_sessions:0,replacement_sessions:0,
  replacement_jobs:0,replacement_reservations:0},
  issue:{...c,owner_session_sha256:h('1'),issued_at:'2026-12-19T07:00:00.000Z',
   created_at:'2026-12-19T07:00:00.100Z',expires_at:'2026-12-19T07:05:00.000Z'},
  attempt:{...a,attempted_at:'2026-12-19T07:01:00.000Z'},
  confirmation:{...a,confirmed_at:'2026-12-19T07:01:01.000Z'}};
}
test('historical exact confirmation survives as structural evidence, never current authorization',()=>{
 const f=fixture(),before=structuredClone(f),r=assessB00106Pr480Transition(f);
 assert.deepEqual(f,before);
 assert.equal(r.historicalLedgerBindingVerified,true);
 assert.equal(r.unchangedReservationScope,true);
 assert.equal(r.priorManifestSha256,f.issue.snapshot_sha256);
 assert.notEqual(r.targetManifestSha256,r.priorManifestSha256);
 assert.match(r.releaseDecision,/^HOLD_/);
 for(const k of ['grantsDeployment','grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck',
  'independentDbAuthenticated','reviewAuthenticated','authorityAuthenticated'])assert.equal(r[k],false);
 assert.equal(Object.isFrozen(r),true);
 assert.equal(Object.hasOwn(r,'intent'),false);
 assert.equal(Object.hasOwn(r,'confirmationRecordSha256'),false);
});
for(const [name,change] of [
 ['missing confirmation',f=>delete f.confirmation],
 ['wrong issue candidate',f=>f.issue.candidate_sha=PR480.head],
 ['OTP confirmation outside original window',f=>f.confirmation.confirmed_at=f.issue.expires_at],
 ['old ledger digest changed',f=>f.issue.snapshot_sha256=h('8')],
 ['prior review self approval',f=>f.prior.reviewEvidence.reviewer=f.prior.reviewEvidence.author],
 ['target review wrong head',f=>f.target.reviewEvidence.headSha=PR479.head],
 ['target CI failure',f=>f.target.reviewEvidence.ciConclusion='failure'],
 ['target merge wrong',f=>f.target.plan.mergeSha=PR479.merge],
 ['target PROD',f=>f.target.plan.environment='PROD'],
 ['new exclusion stale',f=>f.target.receipt.observedAt='2026-12-19T07:02:00.000Z'],
 ['old exclusion after issue',f=>f.prior.receipt.observedAt='2026-12-19T07:01:00.000Z'],
 ['new exclusion claims execution',f=>f.target.receipt.grantsExecution=true],
 ['receipt reused',f=>f.target.receipt=f.prior.receipt],
 ['new config changes model',f=>{
   f.target.plan.config.model='different-model';f.target.plan.configSha256=evidenceHash(f.target.plan.config);
   f.target.receipt.configSha256=f.target.plan.configSha256;
 }],
 ['archived session collision',f=>f.visibility.archived_sessions=1],
 ['replacement session collision',f=>f.visibility.replacement_sessions=1],
 ['existing replacement',f=>{f.visibility.replacement_jobs=1;f.visibility.replacement_reservations=1}],
 ['ambiguous collision',f=>f.visibility.replacement_jobs=1],
 ['unknown session count',f=>f.visibility.archived_sessions=null],
 ['archive stale',f=>f.archive.observedAt='2026-12-19T09:24:00.000Z'],
 ['archive history drift',f=>f.archive.dbHistorySha256=h('8')],
 ['caller supplied authorization',f=>f.grantsDeployment=true],
])test('reject '+name,()=>{const f=fixture();change(f);assert.throws(()=>assessB00106Pr480Transition(f),/B00106_/);});
