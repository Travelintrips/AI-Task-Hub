import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectB00106ReplacementConsent} from './b00106-recovery-consent-readback.mjs';
import {inspectSuccessorReservationIntent} from './b00106-successor-reservation.mjs';
import {evidenceHash,B006_RETIRED_OPERATION} from './b00106-openai-solution.mjs';
import {replacementIdentity,inspectReplacementArchive,inspectReplacementArchiveReadback,buildReplacementGenerationProposal,
 REPLACEMENT_ARCHIVED_ID,REPLACEMENT_ID,REPLACEMENT_KEY,REPLACEMENT_ACTION}
 from './b00106-replacement-generation.mjs';

// Synthetic projection, not VPS readback. Incident constants are from the
// exact reviewed scope file; non-pinned digests and receipt ID are fixtures.
const scope=JSON.parse(readFileSync(new URL('../../../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url),'utf8'));
const h=n=>n.repeat(64);
const base='b00106-successor:'+B006_RETIRED_OPERATION;
function input(){
 const r={
  kind:'B00106_ARCHIVED_INITIAL_ADMIN_DISPOSITION',
  policyProposalSha256:'50f9fe1e1d07bd4e6cb2b600b6a9382e8d2fda8f07d71af3694f9b9a1c4d3162',
  classification:'ADMINISTRATIVE_DISPOSITION_NOT_NATIVE_WORKER_RESULT',
  fingerprint:h('a'),successorId:scope.successorId,claimReceiptId:scope.originalClaimId,
  reservationReceiptId:scope.reservationId,reservationSha256:scope.originalReservationSha256,
  originalLeaseExpiresAt:scope.oldLeaseExpiresAt,leaseFenceHash:scope.oldLeaseFenceSha256,
  bundleSha256:scope.initialBundleSha256,intentHash:scope.failureIntentSha256,
  archivedArtifactExit:scope.originalFailureExitCode,dbFirstTwoEventsSha256:scope.expectedEventsSha256,
  dbOriginalJobSha256:scope.expectedJobSha256,observedAt:'2026-12-17T13:06:24.000Z',
  recordedAt:'2026-12-17T13:06:40.000Z',fixtureOnly:false,nativeOriginAuthenticated:false,
  independentOriginAuthenticated:false,independentDbAuthenticated:true,scopedFixtureObserverReadback:false,
  originalConsentVerified:true,ownerDecisionAuthorized:true,independentPolicyReviewAccepted:true,
  scopeSha256:evidenceHash(scope),administrativeApprovalSha256:h('b'),reviewedSourceSha256:h('c'),
  independentEvidenceReviewSha256:h('d'),evidenceMode:'AUTOMATED_V3',rootAdministrativeCustodyVerified:true,
  grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false,hold:true};
 const disposition={id:'7610be43-c351-4214-9ccc-fa439bf748c4',kind:'B00106_INITIAL_FAILURE_RECONCILED',
  eventId:'b00106-initial-reconciled:'+scope.originalClaimId,sender:'cst-dev-successor-reconciler',
  payload:{receipt:r},receivedAt:'2026-12-17T13:06:41.000Z'};
 return {scope:structuredClone(scope),
  archive:{id:scope.successorId,source:'OPENCLAW',idempotencyKey:base,externalId:base+':'+scope.successorId,
   status:'FAILED',owner:'gpt02-dev',leaseFenceSha256:scope.oldLeaseFenceSha256,leaseUntil:scope.oldLeaseExpiresAt,
   callbackAbsent:true,resultUnverified:true,eventCount:3,activeSessions:0,
   resultSummary:JSON.stringify({kind:r.kind,receiptId:disposition.id,fingerprint:r.fingerprint}),
   dbJobSha256:h('e'),dbFirstTwoEventsSha256:scope.expectedEventsSha256,dbHistorySha256:h('f'),
   reservation:{id:scope.reservationId,kind:'B00106_SUCCESSOR_RESERVED',
    eventId:'b00106-successor-reserved:'+B006_RETIRED_OPERATION,sender:'cst-dev-successor-producer',
    payloadSha256:scope.originalReservationSha256,parentRowSha256:h('1'),historySha256:h('2'),
    oldFenceSha256:h('3'),predecessorAcceptanceSha256:h('4'),receivedAt:'2026-12-14T08:47:00.000Z'},
   claim:{id:scope.originalClaimId,kind:'JOB_CLAIMED',sender:'gpt02-dev',
    reservationReceiptId:scope.reservationId,reservationSha256:scope.originalReservationSha256,
    confirmationRecordSha256:scope.originalConfirmationRecordSha256,candidateSha:scope.originalCandidateSha,
    leaseFenceHash:scope.oldLeaseFenceSha256,initial:true,receivedAt:'2026-12-14T08:48:29.751Z'},
   disposition,observedAt:'2026-12-17T13:07:00.000Z'},
  review:{candidateSha:'9'.repeat(40),reviewEvidenceSha256:h('5'),exclusionSha256:h('6')}};
}
test('one fixed replacement identity, never the parent or archived successor',()=>{
 const i=replacementIdentity();
 assert.equal(i.bridgeJobId,REPLACEMENT_ID);
 assert.equal(i.operationId,REPLACEMENT_ID);
 assert.equal(i.archivedSuccessorId,REPLACEMENT_ARCHIVED_ID);
 assert.notEqual(i.bridgeJobId,i.archivedSuccessorId);
 assert.notEqual(i.bridgeJobId,i.parentBridgeId);
 assert.equal(i.callbackId,'b00106-owner-'+REPLACEMENT_ID);
 assert.equal(i.idempotencyKey,REPLACEMENT_KEY);
 assert.notEqual(i.idempotencyKey,base);
 assert.notEqual(i.reservationEventId,'b00106-successor-reserved:'+B006_RETIRED_OPERATION);
 assert.deepEqual(i,replacementIdentity());
});
test('a complete projected archive produces only a fresh, deterministic NO_GO manifest',()=>{
 const a=input(),before=structuredClone(a);
 const p=buildReplacementGenerationProposal(a);
 assert.deepEqual(a,before);
 assert.deepEqual(p,buildReplacementGenerationProposal(a));
 assert.equal(p.manifest.action,REPLACEMENT_ACTION);
 assert.notEqual(p.manifest.action,'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4');
 assert.equal(p.manifestSha256,evidenceHash(p.manifest));
 assert.equal(p.manifest.archivedReceiptSha256,evidenceHash(a.archive.disposition.payload.receipt));
 assert.equal(p.manifest.archivedHistorySha256,a.archive.dbHistorySha256);
 assert.equal(p.releaseDecision,'NO_GO');
 for(const k of ['authorityAuthenticated','independentDbAuthenticated','grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'])assert.equal(p[k],false);
 const r=inspectReplacementArchive(a.scope,a.archive);
 assert.equal(r.archivedNativeOriginAuthenticated,false);
 assert.equal(r.independentDbAuthenticated,false);
 assert.equal(Object.isFrozen(p.manifest),true);
});
for(const [label,mutate] of [
 ['scope drift',x=>x.scope.projectRef='prod'],
 ['old parent identity',x=>x.archive.id=B006_RETIRED_OPERATION],
 ['old worker still running',x=>x.archive.status='RUNNING'],
 ['unexpected fourth event',x=>x.archive.eventCount=4],
 ['active session',x=>x.archive.activeSessions=1],
 ['callback exists',x=>x.archive.callbackAbsent=false],
 ['verified result exists',x=>x.archive.resultUnverified=false],
 ['changed old lease',x=>x.archive.leaseUntil='2026-12-14T08:59:29.751Z'],
 ['changed old fence',x=>x.archive.leaseFenceSha256=h('7')],
 ['changed original event digest',x=>x.archive.dbFirstTwoEventsSha256=h('7')],
 ['changed reservation',x=>x.archive.reservation.payloadSha256=h('7')],
 ['changed claim consent',x=>x.archive.claim.confirmationRecordSha256=h('7')],
 ['wrong sender',x=>x.archive.disposition.sender='gpt02-dev'],
 ['ordinary worker failure',x=>x.archive.disposition.kind='WORKER_FAILED'],
 ['fixture reconciliation',x=>x.archive.disposition.payload.receipt.fixtureOnly=true],
 ['old v1 archival evidence mode',x=>delete x.archive.disposition.payload.receipt.evidenceMode],
 ['asserted native origin',x=>x.archive.disposition.payload.receipt.nativeOriginAuthenticated=true],
 ['execution grant',x=>x.archive.disposition.payload.receipt.grantsExecution=true],
 ['result grant',x=>x.archive.disposition.payload.receipt.grantsResult=true],
 ['ACK grant',x=>x.archive.disposition.payload.receipt.grantsAck=true],
 ['wrong admin policy',x=>x.archive.disposition.payload.receipt.policyProposalSha256=h('7')],
 ['different archive bundle',x=>x.archive.disposition.payload.receipt.bundleSha256=h('7')],
 ['administrative summary tamper',x=>x.archive.resultSummary='PASS'],
 ['receipt before old lease expires',x=>x.archive.disposition.payload.receipt.recordedAt='2026-12-14T08:57:00.000Z'],
 ['old candidate reused',x=>x.review.candidateSha=scope.originalCandidateSha],
 ['base candidate reused',x=>x.review.candidateSha='65ffdc029a5f9f4b84eca7759408108943b9f371'],
 ['old exclusion reused',x=>x.review.exclusionSha256=scope.originalExclusionSha256],
 ['caller-supplied action',x=>x.review.action='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4'],
 ['caller-supplied new identity',x=>x.review.successorId=REPLACEMENT_ARCHIVED_ID],
 ['caller-supplied authority',x=>x.review.ownerAuthorized=true],
])test('reject '+label,()=>{const x=input();mutate(x);assert.throws(()=>buildReplacementGenerationProposal(x),/B00106_REPLACEMENT_/);});
test('proposal digest binds archived history, reviewed candidate, and exclusion independently',()=>{
 const original=buildReplacementGenerationProposal(input()).manifestSha256;
 for(const mutate of [x=>x.archive.dbHistorySha256=h('0'),x=>x.review.candidateSha='8'.repeat(40),
  x=>x.review.exclusionSha256=h('7'),x=>x.review.reviewEvidenceSha256=h('7')]){
  const x=input();mutate(x);
  assert.notEqual(buildReplacementGenerationProposal(x).manifestSha256,original);
 }
});

test('historical observer cannot turn RLS-hidden child sessions into a complete proposal',()=>{
 const x=input();x.archive.activeSessions=null;
 const r=inspectReplacementArchiveReadback(x.scope,x.archive);
 assert.equal(r.archivedSessionsVerified,false);
 assert.equal(r.independentDbAuthenticated,false);
 assert.equal(r.grantsReservation,false);
 assert.equal(r.releaseDecision,'NO_GO');
 assert.throws(()=>buildReplacementGenerationProposal(x),/ARCHIVED_STATE_CHANGED/);
 x.archive.activeSessions=0;
 assert.throws(()=>inspectReplacementArchiveReadback(x.scope,x.archive),/ARCHIVED_STATE_CHANGED/);
});


// Same existing three ledger rows; deliberately synthetic review and consent.
function replacementConsentFixture(){
 const x=input();
 const reviewEvidence={headSha:x.review.candidateSha,ciHeadSha:x.review.candidateSha,
  author:'fixture-author',reviewer:'fixture-reviewer',reviewId:'1',state:'APPROVED',
  ciConclusion:'success',reviewedAt:'2026-12-17T13:08:00.000Z'};
 x.review.reviewEvidenceSha256=evidenceHash(reviewEvidence);
 x.archive.observedAt='2026-12-17T13:10:02.000Z';
 const p=buildReplacementGenerationProposal(x);
 const common={job_id:B006_RETIRED_OPERATION,action:REPLACEMENT_ACTION,
  historical_receipt_sha256:p.manifest.archivedReceiptSha256,snapshot_sha256:p.manifestSha256,
  candidate_sha:p.manifest.candidateSha,review_evidence_sha256:p.manifest.reviewEvidenceSha256,
  ticket_sha256:h('a'),issue_nonce_sha256:h('b')};
 const a={...common,consent_sha256:h('c'),otp_attempt_sha256:h('d')};
 return {scope:x.scope,archive:x.archive,reviewEvidence,exclusionSha256:x.review.exclusionSha256,
  dbObservedAt:x.archive.observedAt,
  issue:{...common,owner_session_sha256:h('e'),issued_at:'2026-12-17T13:09:00.000Z',
   created_at:'2026-12-17T13:09:00.100Z',expires_at:'2026-12-17T13:14:00.000Z'},
  attempt:{...a,attempted_at:'2026-12-17T13:10:00.000Z'},
  confirmation:{...a,confirmed_at:'2026-12-17T13:10:01.000Z'}};
}
test('replacement consent reuses exact three-row lineage, but grants no live authority',()=>{
 const f=replacementConsentFixture(),before=structuredClone(f),proof=inspectB00106ReplacementConsent(f);
 assert.deepEqual(f,before);assert.equal(proof.operationId,REPLACEMENT_ID);
 assert.equal(proof.callbackId,'b00106-owner-'+REPLACEMENT_ID);
 assert.equal(proof.manifestSha256,f.issue.snapshot_sha256);
 assert.equal(proof.exactLedgerBinding,true);assert.equal(proof.releaseDecision,'NO_GO');
 for(const k of ['independentDbAuthenticated','reviewAuthenticated','authorityAuthenticated','grantsReservation',
  'grantsClaim','grantsExecution','grantsResult','grantsAck'])assert.equal(proof[k],false);
 assert.equal(Object.hasOwn(proof,'intent'),false);
 assert.throws(()=>inspectSuccessorReservationIntent(proof,f.dbObservedAt),/B00106_SUCCESSOR_RESERVATION_/);
});
for(const [label,mutate] of [
 ['V4 replay',f=>{for(const row of [f.issue,f.attempt,f.confirmation])row.action='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4'}],
 ['wrong job',f=>{for(const row of [f.issue,f.attempt,f.confirmation])row.job_id=REPLACEMENT_ID}],
 ['wrong manifest',f=>{for(const row of [f.issue,f.attempt,f.confirmation])row.snapshot_sha256=h('0')}],
 ['wrong historical receipt',f=>{for(const row of [f.issue,f.attempt,f.confirmation])row.historical_receipt_sha256=h('0')}],
 ['nonce mismatch',f=>f.attempt.issue_nonce_sha256=h('0')],
 ['ticket mismatch',f=>f.confirmation.ticket_sha256=h('0')],
 ['consent mismatch',f=>f.confirmation.consent_sha256=h('0')],
 ['no confirmation',f=>delete f.confirmation],
 ['expired OTP',f=>f.confirmation.confirmed_at=f.issue.expires_at],
 ['old issue before archive disposition',f=>{f.issue.issued_at='2026-12-17T13:05:00.000Z'}],
 ['archive read stale',f=>f.archive.observedAt='2026-12-17T13:09:00.000Z'],
 ['archive read future',f=>f.archive.observedAt='2026-12-17T13:11:00.000Z'],
 ['archive sessions hidden',f=>f.archive.activeSessions=null],
 ['archive history changed',f=>f.archive.dbHistorySha256=h('0')],
 ['exclusion changed',f=>f.exclusionSha256=h('0')],
 ['self-review',f=>f.reviewEvidence.reviewer=f.reviewEvidence.author],
 ['review CI changed',f=>f.reviewEvidence.ciConclusion='failure'],
 ['review head changed',f=>f.reviewEvidence.headSha='8'.repeat(40)],
 ])test('replacement consent rejects '+label,()=>{
 const f=replacementConsentFixture();mutate(f);assert.throws(()=>inspectB00106ReplacementConsent(f),/B00106_/);
});


test('replacement real OTP crypto -> synthetic ledger -> exact replacement consent (no reservation authority)',async t=>{
 const {issueB00106ReplacementOwnerOtpFixture:issue,confirmB00106ReplacementOwnerOtpFixtureOnce:confirm,
  confirmB00106SuccessorOwnerOtpFixtureOnce:oldConfirm}=await import('./b00106-v2-owner-command-otp.mjs');
 const {randomBytes,randomUUID}=await import('node:crypto');
 const f=replacementConsentFixture(),nowMs=Date.parse(f.dbObservedAt);
 const base={...f,nowMs,explicitAction:REPLACEMENT_ACTION,secretBase64url:randomBytes(32).toString('base64url'),
  user:{id:1,role:'super_admin',companyId:'default',email:'fixture-owner@example.invalid',authSource:'supabase_google_identity',
   authSupabaseId:randomUUID(),authVerifiedAt:nowMs-1000},sessionToken:'fixture'.repeat(20),
  env:{NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:'fixture-secret-never-hosted-xxxxxxxx'}};
 const keys=['NODE_ENV','APP_ENV','B00106_REPLACEMENT_OTP_FIXTURE_ENABLED'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 t.after(()=>{for(const k of keys)if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k]});
 process.env.NODE_ENV='test';process.env.APP_ENV='development';
 delete process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED;
 await assert.rejects(issue(base),/REPLACEMENT_RUNTIME_UNMOUNTED/);
 process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED='true';
 let code,issued,attempt,deliveries=0;
 const issueInput={...base,reserveIssuePermit:async r=>{
  if(issued)return {accepted:false,rowCount:0};issued=r;return {accepted:true,rowCount:1};
 },deliverOtp:async message=>{deliveries++;code=message.text.match(/\b\d{8}\b/)?.[0];return {ok:true}}};
 const ticket=await issue(issueInput);
 assert.equal(ticket.action,REPLACEMENT_ACTION);assert.ok(code);assert.equal(deliveries,1);
 await assert.rejects(issue(issueInput),/ISSUE_NOT_UNIQUELY_RESERVED/);assert.equal(deliveries,1);
 const ci={...base,ticket:ticket.ticket,otp:code,reserveAttemptOnce:async r=>{
  if(attempt)return {accepted:false,rowCount:0};attempt=r;return {accepted:true,rowCount:1};
 }};
 await assert.rejects(confirm({...ci,exclusionSha256:h('0')}),/TICKET_BINDING_CHANGED/);
 await assert.rejects(oldConfirm(ci),/SUCCESSOR_/);
 const result=await confirm(ci);
 assert.equal(result.ownerOtpCodeMatched,true);
 assert.equal(result.grantsAck,false);
 await assert.rejects(confirm(ci),/ATTEMPT_NOT_UNIQUELY_RESERVED/);
 const snake=r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k.replace(/[A-Z]/g,c=>'_'+c.toLowerCase()),v]));
 const proof=inspectB00106ReplacementConsent({...f,issue:{...snake(issued),created_at:f.dbObservedAt},
  attempt:{...snake(attempt),attempted_at:f.dbObservedAt},confirmation:{...snake(attempt),confirmed_at:f.dbObservedAt}});
 assert.equal(proof.operationId,REPLACEMENT_ID);
 assert.equal(proof.releaseDecision,'NO_GO');
 assert.equal(proof.grantsReservation,false);
 assert.throws(()=>inspectSuccessorReservationIntent(proof,f.dbObservedAt),/B00106_SUCCESSOR_RESERVATION_/);
});

test('replacement ledger adapter rejects ordinary postgres even with all fixture flags enabled',async t=>{
 const {reserveB00106ReplacementIssueFixture:reserve,readB00106ReplacementIssueFixture:read}=await import('./b00106-v2-action-ledger-port.mjs');
 const keys=['NODE_ENV','APP_ENV','B00106_REPLACEMENT_OTP_FIXTURE_ENABLED','B00106_SUCCESSOR_OTP_FIXTURE_ENABLED','B00106_SUCCESSOR_DISPOSABLE_REGISTRY'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 t.after(()=>{for(const k of keys)if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k]});
 Object.assign(process.env,{NODE_ENV:'test',APP_ENV:'development',B00106_REPLACEMENT_OTP_FIXTURE_ENABLED:'true',
  B00106_SUCCESSOR_OTP_FIXTURE_ENABLED:'true',B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true'});
 const {created_at,...raw}=replacementConsentFixture().issue;
 const record=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),v]));
 for(const [fn,role,readonly,isolation] of [[reserve,'ai_task_b00106_v2_owner_issuer_dev','off','serializable'],
  [read,'ai_task_b00106_owner_approval_reader_dev','on','repeatable read']]){
  const queries=[];
  const client={query:async sql=>{
   queries.push(sql);
   if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[{current_role:role,login_role:role,db:'postgres',
    readonly,isolation,tls:true,rolcanlogin:true,rolconnlimit:1,rolsuper:false,rolbypassrls:false,rolinherit:false,
    local_fixture:true,fixture:'DISPOSABLE_REGISTRY_ONLY'}]};
   return {};
  }};
  await assert.rejects(fn({client,record}),/EXACT_DIRECT_TLS_/);
  assert.equal(queries.length,3);assert.equal(queries.at(-1),'ROLLBACK');
 }
});
