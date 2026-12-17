import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {ACTUAL_SCOPE_SHA} from './b00106-expired-initial-admin-authority.mjs';
import {ARCHIVAL_POLICY_SHA,requireArchivalAdminGates,inspectArchivalAdminInputs,inspectArchivalReviewStatement} from './b00106-archival-admin-authority.mjs';
import {runArchivedInitialAdmin} from './b00106-expired-initial-reconcile.mjs';
const scope=JSON.parse(readFileSync(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url)));
const proposal=JSON.parse(readFileSync(new URL('../../docs/ops/b00106-archival-policy-proposal.json',import.meta.url)));
const no={grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false};
const gates={NODE_ENV:'development',APP_ENV:'development',B00106_ARCHIVAL_ADMIN_ENABLED:'true',
 AI_TASK_DEV_B00106_WORKER_EXECUTE:'false',AI_TASK_DEV_B00106_EXECUTE:'false',
 AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',B00106_SUCCESSOR_COORDINATOR_ENABLED:'false',
 B00106_SUCCESSOR_RECEIVER_EXECUTE:'false',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:'false'};
function input(){
 const s=structuredClone(scope),now=Date.parse('2026-12-14T20:02:00.000Z');
 const sourceManifest={kind:'B00106_EXPIRED_INITIAL_REVIEWED_SOURCE',reviewHead:'1'.repeat(40),reviewMerge:'2'.repeat(40),treeSha:'3'.repeat(40)};
 const statement={kind:'CST_B00106_ARCHIVAL_EVIDENCE_REVIEW_V1',policySha256:ARCHIVAL_POLICY_SHA,
 scopeSha256:ACTUAL_SCOPE_SHA,successorId:s.successorId,archiveFileSha256:s.initialArchiveFileSha256,
 journalFileSha256:s.coordinatorJournalFileSha256,jobSha256:s.expectedJobSha256,eventsSha256:s.expectedEventsSha256,
 confirmationRecordSha256:s.originalConfirmationRecordSha256,independentlyExaminedArchiveAndLedger:true,
 nativeOriginAuthenticated:false,decision:'ACCEPT_ARCHIVAL_DISPOSITION_ONLY',...no};
 // These are intentionally synthetic validator inputs, not actual reviews or authority.
 const approval={kind:'B00106_ARCHIVAL_ADMIN_OWNER_DECISION',version:1,environment:'CST-DEV',
 policySha256:ARCHIVAL_POLICY_SHA,scopeSha256:ACTUAL_SCOPE_SHA,decision:'RECORD_ARCHIVED_INITIAL_ADMINISTRATIVE_DISPOSITION_ONLY',
 ownerDecisionRef:'synthetic-approval-for-unit-test',issuedAt:'2026-12-14T20:00:00.000Z',expiresAt:'2026-12-14T20:15:00.000Z',
 reviewPr:447,reviewHead:sourceManifest.reviewHead,reviewMerge:sourceManifest.reviewMerge,
 reviewStatementSha256:evidenceHash(statement),sourceManifestSha256:evidenceHash(sourceManifest),nativeOriginAuthenticated:false,...no};
 const review={state:'APPROVED',headSha:approval.reviewHead,reviewId:'123456',reviewer:'test-reviewer',author:'test-author',reviewedAt:'2026-12-14T19:59:00.000Z'};
 const record={id:123456,state:'APPROVED',commit_id:review.headSha,user:{login:review.reviewer,type:'User'},
 author_association:'COLLABORATOR',submitted_at:review.reviewedAt,body:JSON.stringify(statement)};
 return {scope:s,proposal:structuredClone(proposal),approval,sourceManifest,
 rootPlan:{successorId:s.successorId,candidateSha:s.originalCandidateSha,mergeSha:s.originalMergeSha,configSha256:s.originalConfigSha256,exclusionSha256:s.originalExclusionSha256},
 planFileSha256:s.protectedPlanFileSha256,journalFileSha256:s.coordinatorJournalFileSha256,archiveFileSha256:s.initialArchiveFileSha256,
 now,review,record,statement};
}
test('exact immutable policy and scope bind synthetic administrative inputs without native proof',()=>{
 assert.equal(evidenceHash(scope),ACTUAL_SCOPE_SHA);assert.equal(evidenceHash(proposal),ARCHIVAL_POLICY_SHA);
 const x=input(),a=inspectArchivalAdminInputs(x);
 assert.equal(a.nativeOriginAuthenticated,false);
 for(const k of Object.keys(no))assert.equal(a[k],false);
 const result=inspectArchivalReviewStatement({authority:a,review:x.review,record:x.record});
 assert.equal(result.statementSha256,x.approval.reviewStatementSha256);assert.equal(result.nativeOriginAuthenticated,false);
});
test('separate archival flags require all workers OFF, old admin OFF and no test markers',()=>{
 assert.doesNotThrow(()=>requireArchivalAdminGates(gates));
 assert.throws(()=>requireArchivalAdminGates(gates,true),/ARCHIVAL_APPLY_DEFAULT_OFF/);
 assert.doesNotThrow(()=>requireArchivalAdminGates({...gates,B00106_ARCHIVAL_ADMIN_APPLY_ENABLED:'true'},true));
 for(const [k,v] of Object.entries(gates))assert.throws(()=>requireArchivalAdminGates({...gates,[k]:v==='false'?'true':'wrong'}));
 for(const k of ['NODE_TEST_CONTEXT','B00106_INITIAL_RECONCILE_FIXTURE','B00106_SUCCESSOR_DISPOSABLE_REGISTRY','B00106_ARCHIVAL_DISPOSITION_FIXTURE','B00106_EXPIRED_INITIAL_ADMIN_ENABLED','B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED'])assert.throws(()=>requireArchivalAdminGates({...gates,[k]:'true'}));
});
test('old conditional approval, altered proposal/target/archive/ledger/scope and expired or broad decision rejected',()=>{
 for(const change of [x=>delete x.approval,x=>x.approval.decision='RECONCILE_EXPIRED_INITIAL_ONLY',
  x=>x.approval.kind='B00106_EXPIRED_INITIAL_ADMIN_APPROVAL',x=>x.approval.grantsAck=true,
  x=>x.approval.nativeOriginAuthenticated=true,x=>x.approval.reviewPr=445,x=>x.approval.reviewHead=x.scope.originalCandidateSha,
  x=>x.scope.environment='PROD',x=>x.scope.expectedEventsSha256='a'.repeat(64),
  x=>x.proposal.liveApplyAuthorized=true,x=>x.archiveFileSha256='a'.repeat(64),
  x=>x.journalFileSha256='a'.repeat(64),x=>x.rootPlan.configSha256='a'.repeat(64),
  x=>x.sourceManifest.treeSha='a'.repeat(40),x=>x.now=Date.parse(x.approval.expiresAt),
  x=>x.approval.expiresAt='2026-12-14T21:00:00.000Z']){
  const x=input();change(x);assert.throws(()=>inspectArchivalAdminInputs(x),/B00106_ARCHIVAL_ADMIN_/);
 }
});
test('generic setuju/code approval or copied/altered review cannot stand in for exact independent evidence examination',()=>{
 for(const change of [x=>x.record.body='setuju',x=>x.record.body='',x=>x.record.commit_id='f'.repeat(40),
  x=>x.record.user.login='other',x=>x.record.author_association='NONE',x=>x.record.state='DISMISSED',
  x=>x.review.reviewer=x.review.author,x=>x.record.id=654321,x=>x.statement.independentlyExaminedArchiveAndLedger=false,
  x=>x.statement.archiveFileSha256='f'.repeat(64),x=>x.statement.nativeOriginAuthenticated=true,
  x=>x.statement.grantsExecution=true,x=>x.approval.reviewStatementSha256='f'.repeat(64),
  x=>{x.review.reviewedAt='2026-12-14T20:01:00.000Z';x.record.submitted_at=x.review.reviewedAt}]){
   const x=input(),old=x.record.body;change(x);
   if(x.record.body===old)x.record.body=JSON.stringify(x.statement);
   const a=inspectArchivalAdminInputs(x);
   assert.throws(()=>inspectArchivalReviewStatement({authority:a,review:x.review,record:x.record}),/B00106_ARCHIVAL_ADMIN_/);
 }
});
test('actual administrative entrypoints refuse test context/default OFF before reading files or DB',async()=>{
 await assert.rejects(runArchivedInitialAdmin('check-authority'),/EXPLICIT_ARCHIVAL_DEV_OFF_GATES_REQUIRED/);
 await assert.rejects(runArchivedInitialAdmin('preflight'),/EXPLICIT_ARCHIVAL_DEV_OFF_GATES_REQUIRED/);
 await assert.rejects(runArchivedInitialAdmin('apply'),/EXPLICIT_ARCHIVAL_DEV_OFF_GATES_REQUIRED|ARCHIVAL_APPLY_DEFAULT_OFF/);
 await assert.rejects(runArchivedInitialAdmin('reset'),/EXACT_ARCHIVAL_ADMIN_MODE_REQUIRED/);
});
