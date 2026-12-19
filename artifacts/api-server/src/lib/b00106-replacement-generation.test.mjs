import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectB00106ReplacementConsent} from './b00106-recovery-consent-readback.mjs';
import {inspectSuccessorReservationIntent} from './b00106-successor-reservation.mjs';
import {evidenceHash,B006_RETIRED_OPERATION} from './b00106-openai-solution.mjs';
import {replacementIdentity,inspectReplacementArchive,inspectReplacementArchiveReadback,buildReplacementGenerationProposal,
 REPLACEMENT_ARCHIVED_ID,REPLACEMENT_ID,REPLACEMENT_KEY,REPLACEMENT_ACTION}
 from './b00106-replacement-generation.mjs';

// Shared synthetic projection; never an authenticated archive read.
import {replacementArchiveFixture as input} from './b00106-replacement-test-fixture.mjs';
const scope=input().scope;
const h=n=>n.repeat(64);
const base='b00106-successor:'+B006_RETIRED_OPERATION;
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
 const {createB00106OwnerMailPort,b00106GenerationMailPurpose}=await import('./b00106-owner-smtp-mail.mjs');
 const deliverOtp=await createB00106OwnerMailPort({
  env:{...base.env,SMTP_HOST:'smtp.hostinger.com',SMTP_PORT:'465',SMTP_USER:'sender@example.invalid',
   SMTP_FROM:'sender@example.invalid',SMTP_PASS:'synthetic-only'},verifiedOwnerEmail:base.user.email,
  purpose:b00106GenerationMailPurpose(true,true),createTransport:()=>({sendMail:async message=>{
   deliveries++;code=message.text.match(/\b\d{8}\b/)?.[0];
   assert.equal(message.to,base.user.email);assert.equal(message.subject,'OTP pengganti khusus B001-06 CST-DEV');
   return {accepted:[base.user.email],rejected:[]};
  }})});
 const issueInput={...base,reserveIssuePermit:async r=>{
  if(issued)return {accepted:false,rowCount:0};issued=r;return {accepted:true,rowCount:1};
 },deliverOtp};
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

test('replacement reservation candidate binds ledger, archive, fresh parent, fixed identity and zero collisions',async()=>{
 const {inspectReplacementReservationCandidate:inspect}=await import('./b00106-replacement-reservation.mjs');
 const {B006_BATCH,B006_JOB}=await import('./b00106-openai-solution.mjs');
 const {B006_RECLAIM_CALLBACK}=await import('./b00106-noeffect-reclaim.mjs');
 const f=replacementConsentFixture(),a=f.archive.reservation;
 const readback={...inspectB00106ReplacementConsent(f),readerPrincipalAndLedgerGrantsChecked:true};
 const args={...f,readback,parentFacts:{id:B006_RETIRED_OPERATION,batchStatus:'PENDING',bridgeStatus:'BLOCKED',
  source:'OPENCLAW',externalId:'batch:'+B006_BATCH+':job:'+B006_JOB,owner:'gpt02-dev',expectedCallbackId:B006_RECLAIM_CALLBACK,
  hasCallback:false,hasResult:false,leaseExpired:true,eventCount:13,claimCount:3,terminalCount:0,activeSessions:0,outboxStatus:'DELIVERED',
  parentRowSha256:a.parentRowSha256,historySha256:a.historySha256,oldFenceSha256:a.oldFenceSha256,dbObservedAt:f.dbObservedAt},
  predecessorAcceptanceSha256:a.predecessorAcceptanceSha256,visibility:{archived_sessions:0,replacement_sessions:0,replacement_jobs:0,replacement_reservations:0}};
 const plan=inspect(args);
 assert.equal(plan.identity.bridgeJobId,REPLACEMENT_ID);assert.equal(plan.payload.action,REPLACEMENT_ACTION);
 assert.equal(plan.payload.authorizationManifestSha256,readback.manifestSha256);
 assert.equal(plan.payload.confirmationRecordSha256,readback.confirmationRecordSha256);
 assert.equal(plan.reservationSha256,evidenceHash(plan.payload));
 assert.equal(plan.grantsReservation,false);assert.equal(plan.grantsAck,false);
 assert.deepEqual(plan,inspect(args));
 assert.throws(()=>inspectSuccessorReservationIntent(plan.payload,f.dbObservedAt),/B00106_SUCCESSOR_RESERVATION_/);
 for(const [key,value] of [['readback',{...readback,confirmationRecordSha256:h('0')}],
  ['parentFacts',{...args.parentFacts,historySha256:h('0')}],
  ['predecessorAcceptanceSha256',h('0')],
  ['visibility',{...args.visibility,replacement_jobs:1}],
  ['visibility',{...args.visibility,archived_sessions:1}]]){
  assert.throws(()=>inspect({...args,[key]:value}),/B00106_/);
 }
});

test('replacement three-row reader denies ordinary postgres before reading ledger',async t=>{
 const {readB00106ReplacementConsentFixture:read}=await import('./b00106-recovery-consent-readback.mjs');
 const keys=['NODE_ENV','APP_ENV','B00106_REPLACEMENT_OTP_FIXTURE_ENABLED','B00106_SUCCESSOR_OTP_FIXTURE_ENABLED','B00106_SUCCESSOR_DISPOSABLE_REGISTRY'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 t.after(()=>{for(const k of keys)if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k]});
 Object.assign(process.env,{NODE_ENV:'test',APP_ENV:'development',B00106_REPLACEMENT_OTP_FIXTURE_ENABLED:'true',
  B00106_SUCCESSOR_OTP_FIXTURE_ENABLED:'true',B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true'});
 const queries=[];
 const role='ai_task_b00106_owner_approval_reader_dev';
 const client={query:async sql=>{
  queries.push(sql);
  if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[{actor:role,login:role,readonly:'on',tls:true,scoped:true}]};
  if(sql.startsWith('SELECT current_database'))return {rowCount:1,rows:[{db:'postgres',marker:'DISPOSABLE_REGISTRY_ONLY',local:true,isolation:'repeatable read'}]};
  return {};
 }};
 await assert.rejects(read({client,...replacementConsentFixture()}),/REPLACEMENT_DISPOSABLE_READER_REQUIRED/);
 assert.equal(queries.length,4);assert.equal(queries.at(-1),'ROLLBACK');
});

test('replacement lifecycle profile cannot be used outside explicit disposable E2E mode',async()=>{
 const {createSuccessorLifecycleFixture,readSuccessorResultRegistry}=await import('./b00106-successor-lifecycle.mjs');
 const plan={identity:replacementIdentity(),payload:{action:REPLACEMENT_ACTION}};
 assert.throws(()=>createSuccessorLifecycleFixture({replacementPlan:plan}),/UNMOUNTED_TEST_ONLY|REPLACEMENT_FIXTURE_DEFAULT_OFF/);
 await assert.rejects(readSuccessorResultRegistry({replacementPlan:plan}),/UNMOUNTED_TEST_ONLY|REPLACEMENT_FIXTURE_DEFAULT_OFF/);
});

test('review-only ACK scope SQL is fixed to two SELECT policy predicates with exact rollback',async()=>{
 const {readFile}=await import('node:fs/promises');
 const dir=new URL('../../../../scripts/dev/',import.meta.url);
 const a=await readFile(new URL('b00106-replacement-ack-scope-cstdev-review-apply.sql',dir),'utf8');
 const r=await readFile(new URL('b00106-replacement-ack-scope-cstdev-review-rollback.sql',dir),'utf8');
 const baseline='50799eca5c94d6e666ba2f66182da393cfebf996426999b604a04fc7702d9385';
 const alterations=s=>[...s.matchAll(/^ALTER POLICY (\w+) ON ai_task_bridge\.job_events\n USING \((.*?)\);/gms)].map(m=>[m[1],m[2]]);
 const aa=alterations(a),rr=alterations(r);
 assert.deepEqual(aa.map(x=>x[0]),['b00106_successor_events_guard','b00106_successor_events_read']);
 assert.deepEqual(rr.slice(0,2),aa);
 assert.deepEqual(rr.slice(2).map(x=>x[0]),aa.map(x=>x[0]));
 for(const [,q] of aa){assert.ok(q.includes(REPLACEMENT_ID));assert.ok(q.includes(REPLACEMENT_KEY));assert.ok(q.includes(REPLACEMENT_KEY+':'+REPLACEMENT_ID))}
 for(const [,q] of rr.slice(2))assert.ok(!q.includes(REPLACEMENT_ID));
 for(const s of [a,r]){
  assert.ok(s.includes(baseline));assert.match(s,/IN ACCESS EXCLUSIVE MODE NOWAIT/);
  assert.match(s,/EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);assert.match(s,/OBSERVER_MUST_REMAIN_EXPIRED_AND_DISCONNECTED/);
  assert.match(s,/^COMMIT;$/m);assert.ok(!/^\s*(GRANT|REVOKE|ALTER ROLE|CREATE ROLE|INSERT INTO|UPDATE\s|DELETE FROM|TRUNCATE\s)/mi.test(s));
 }
 assert.match(r,/INVERSE_FINGERPRINT_MISMATCH/);
});

test('ledger candidate changes only the existing action constraints and policies; inverse refuses replacement history',async()=>{
 const {readFile}=await import('node:fs/promises');
 const dir=new URL('../../../../scripts/dev/',import.meta.url);
 for(const op of ['apply','rollback']){
  const s=await readFile(new URL('b00106-replacement-otp-ledger-cstdev-review-'+op+'.sql',dir),'utf8');
  assert.match(s,/EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);
  // PostgreSQL 16 is supported ONLY by the exact disposable fixture branch;
  // hosted admission remains exact PG17 after project/approval validation.
  assert.match(s,/fixture:=current_database\(\)='b00106_successor_registry_qa'\s+AND current_setting\('server_version_num'\)::int BETWEEN 160000 AND 179999/);
  assert.match(s,/EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED'; END IF;\s+IF current_setting\('server_version_num'\)::int NOT BETWEEN 170000 AND 179999/);
  assert.match(s,/IN ACCESS EXCLUSIVE MODE NOWAIT/);
  assert.match(s,/REPLACEMENT_OTP_PROTECTED_STATE_CHANGED/);
  assert.match(s,new RegExp('REPLACEMENT_OTP_'+op.toUpperCase()+'_HISTORY_EXISTS'));
  assert.equal((s.match(/EXECUTE format\('ALTER TABLE/g)||[]).length,1);
  assert.equal((s.match(/EXECUTE format\('ALTER POLICY/g)||[]).length,2);
  assert.ok(!/^\s*(GRANT|REVOKE|ALTER ROLE|CREATE ROLE|INSERT INTO|UPDATE\s|DELETE FROM|TRUNCATE\s)/mi.test(s));
 }
});

test('operational preflight accepts only fixed fresh root plan binding; no caller authority',async()=>{
 const {inspectReplacementRootPlanBinding,readReplacementOperationalPreflight}=await import('../../../../scripts/dev/b00106-replacement-archive-reader.mjs');
 const config={sourceCommit:'9'.repeat(40),releaseId:'fixture',provider:'openai',model:'fixture',node:'C:\\node.exe'};
 const plan={successorId:REPLACEMENT_ID,candidateSha:config.sourceCommit,mergeSha:'8'.repeat(40),
  config,configSha256:evidenceHash(config),exclusionSha256:'6'.repeat(64),administrativeCustodyRequired:true};
 assert.equal(inspectReplacementRootPlanBinding(plan,scope).successorId,REPLACEMENT_ID);
 for(const changes of [{successorId:REPLACEMENT_ARCHIVED_ID},{candidateSha:scope.originalCandidateSha},
  {mergeSha:scope.originalMergeSha},{exclusionSha256:scope.originalExclusionSha256},{configSha256:h('0')},
  {administrativeCustodyRequired:false}])
  assert.throws(()=>inspectReplacementRootPlanBinding({...plan,...changes},scope),/REPLACEMENT_ROOT_PLAN_BINDING_REQUIRED/);
 await assert.rejects(readReplacementOperationalPreflight(plan),/NO_CALLER_INPUT/);
 await assert.rejects(readReplacementOperationalPreflight(),/OPERATIONAL_PREFLIGHT_DEFAULT_OFF/);
});

test('archived successor exclusion binds exact plan and current archive, never standalone authority',async()=>{
 const {inspectReplacementAdministrativeExclusion:inspect}=await import('../../../../scripts/dev/b00106-replacement-archive-reader.mjs');
 const {scope:s,archive}=input();
 const facts=inspectReplacementArchive(s,archive);
 const now=Date.parse(archive.observedAt);
 const rootPlan={successorId:REPLACEMENT_ID,candidateSha:'9'.repeat(40),mergeSha:'8'.repeat(40),
  configSha256:h('7'),exclusionSha256:h('6')};
 const receipt={kind:'B00106_REPLACEMENT_ADMINISTRATIVE_EXCLUSION_V1',version:1,
  environment:'CST-DEV',host:'DELL',archivedSuccessorId:REPLACEMENT_ARCHIVED_ID,replacementId:REPLACEMENT_ID,
  candidateSha:rootPlan.candidateSha,mergeSha:rootPlan.mergeSha,configSha256:rootPlan.configSha256,
  legacyExclusionSha256:rootPlan.exclusionSha256,archivalReceiptSha256:facts.archivalReceiptSha256,
  archivedJobSha256:facts.archivedJobSha256,archivedHistorySha256:facts.archivedHistorySha256,
  observedAt:new Date(now-1000).toISOString(),observationId:'synthetic-test-only',
  scope:'MANAGED_ARCHIVED_SUCCESSOR_ONLY',managedOldProcessCount:0,managedOldServiceCount:0,
  managedOldExecutionTaskCount:0,oldAdmissionRevoked:true,protectedArchiveAclVerified:true,
  independentAdministratorReadback:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const args={receipt,rootPlan,archiveFacts:facts,now};
 const result=inspect(args);
 assert.equal(result.managedScopeOnly,true);
 assert.notEqual(result.exclusionSha256,rootPlan.exclusionSha256);
 assert.equal(result.grantsClaim,false);assert.equal(result.grantsExecution,false);assert.equal(result.grantsAck,false);
 assert.deepEqual(inspect(args),result);
 for(const changes of [{archivedSuccessorId:REPLACEMENT_ID},{replacementId:REPLACEMENT_ARCHIVED_ID},
  {candidateSha:'3'.repeat(40)},{mergeSha:'4'.repeat(40)},{legacyExclusionSha256:h('0')},
  {archivalReceiptSha256:h('0')},{archivedJobSha256:h('0')},{archivedHistorySha256:h('0')},
  {observedAt:new Date(now-3600001).toISOString()},{observedAt:new Date(now+5001).toISOString()},
  {managedOldProcessCount:1},{managedOldServiceCount:1},{managedOldExecutionTaskCount:1},
  {oldAdmissionRevoked:false},{protectedArchiveAclVerified:false},{independentAdministratorReadback:false},
  {scope:'ARBITRARY_OS_EXECUTION'},{grantsAck:true},{extra:'not-allowed'}]){
  assert.throws(()=>inspect({...args,receipt:{...receipt,...changes}}),/ARCHIVED_SUCCESSOR_EXCLUSION_REQUIRED/);
 }
 assert.throws(()=>inspect({...args,receipt:undefined}),/ARCHIVED_SUCCESSOR_EXCLUSION_REQUIRED/);
 assert.throws(()=>inspect({...args,archiveFacts:{...facts,archivedHistorySha256:h('0')}}),/ARCHIVED_SUCCESSOR_EXCLUSION_REQUIRED/);
 assert.throws(()=>inspect({...args,rootPlan:{...rootPlan,configSha256:h('0')}}),/ARCHIVED_SUCCESSOR_EXCLUSION_REQUIRED/);
});

test('operational IPC and persisted reservation share the exact replacement manifest; shape never grants live authority',async()=>{
 const f=replacementConsentFixture(),now=Date.parse(f.dbObservedAt);
 const proposal=buildReplacementGenerationProposal({scope:f.scope,archive:f.archive,review:{
  candidateSha:f.reviewEvidence.headSha,reviewEvidenceSha256:evidenceHash(f.reviewEvidence),exclusionSha256:f.exclusionSha256}});
 const checkpoint={kind:'B00106_REPLACEMENT_OTP_HOST_CHECKPOINT_V1',version:1,environment:'CST-DEV',
  successorId:REPLACEMENT_ID,candidateSha:f.reviewEvidence.headSha,mergeSha:'9'.repeat(40),configSha256:h('3'),
  manifest:proposal.manifest,manifestSha256:proposal.manifestSha256,dbObservedAt:f.dbObservedAt,
  archivedDispositionAt:f.archive.disposition.receivedAt,rootCustodyVerified:true,managedExclusionVerified:true,
  reviewVerified:true,independentDbAuthenticated:true,scopePolicyVerified:true,databaseFenceVerified:true,
  replacementAbsenceVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const api=await import('./b00106-successor-checkpoint-client.mjs');
 const c=api.inspectReplacementOtpHostCheckpoint(checkpoint,now);
 assert.deepEqual(c,checkpoint);
 assert.throws(()=>api.requireCurrentReplacementOtpAuthorization({checkpoint:c,reviewEvidence:f.reviewEvidence,now}),/AUTHENTICATED_CURRENT_REPLACEMENT_OTP_REQUIRED/);
 await assert.rejects(api.readB00106ReplacementOtpHostCheckpoint(checkpoint),/REPLACEMENT_OTP_DEFAULT_OFF/);
 for(const change of [{successorId:REPLACEMENT_ARCHIVED_ID},{manifestSha256:h('0')},{managedExclusionVerified:false},
  {independentDbAuthenticated:false},{replacementAbsenceVerified:false},{grantsAck:true},
  {dbObservedAt:new Date(now-5001).toISOString()}]){
  assert.throws(()=>api.inspectReplacementOtpHostCheckpoint({...checkpoint,...change},now),/EXACT_REPLACEMENT_OTP_CHECKPOINT_REQUIRED/);
 }
 const {inspectPersistedReplacementReservation}=await import('./b00106-replacement-reservation.mjs');
 const identity=replacementIdentity(),m=proposal.manifest;
 const payload={...m,...identity,kind:'B00106_SUCCESSOR_RESERVED',version:1,scope:'CST-DEV-B00106-REPLACEMENT',
  authorizationManifestSha256:proposal.manifestSha256,confirmationRecordSha256:inspectB00106ReplacementConsent(f).confirmationRecordSha256,
  consentSha256:f.confirmation.consent_sha256,issueNonceSha256:f.issue.issue_nonce_sha256,
  issuedAt:f.issue.issued_at,confirmedAt:f.confirmation.confirmed_at,expiresAt:f.issue.expires_at,
  historySha256:m.parentHistorySha256,oldFenceSha256:m.parentFenceSha256,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const event={id:'10000000-0000-4000-8000-000000000001',eventId:identity.reservationEventId,kind:'B00106_SUCCESSOR_RESERVED',
  sender:'cst-dev-successor-producer',payload,receivedAt:f.dbObservedAt};
 const reservation=inspectPersistedReplacementReservation({manifest:m,manifestSha256:proposal.manifestSha256,event});
 const state={...checkpoint,kind:'B00106_REPLACEMENT_STATE_HOST_CHECKPOINT_V1',
  replacementAbsenceVerified:false,replacementStatus:'BLOCKED',reservation};
 const checked=api.inspectReplacementStateHostCheckpoint(state,now);
 assert.deepEqual(checked,state);
 assert.ok(Buffer.byteLength(JSON.stringify(state))<8192);
 assert.throws(()=>api.requireCurrentReplacementStateAuthorization({checkpoint:checked,reviewEvidence:f.reviewEvidence,now}),/AUTHENTICATED_CURRENT_REPLACEMENT_STATE_REQUIRED/);
 for(const change of [{eventId:'other'},{sender:'other'},{payload:{...payload,consentSha256:'changed'}},
  {payload:{...payload,authorizationManifestSha256:h('0')}},{payload:{...payload,grantsAck:true}}]){
  assert.throws(()=>inspectPersistedReplacementReservation({manifest:m,manifestSha256:proposal.manifestSha256,event:{...event,...change}}),/B00106_REPLACEMENT_RESERVATION_/);
 }
 const ledger=await import('./b00106-v2-action-ledger-port.mjs');
 const client={query(){throw Error('must reject before DB I/O')}};
 for(const fn of [ledger.reserveB00106ReplacementIssueOnce,ledger.consumeB00106ReplacementAttemptOnce,
  ledger.recordB00106ReplacementConfirmation,ledger.readB00106ReplacementIssue,ledger.readB00106ReplacementAttempt,ledger.readB00106ReplacementConfirmation]){
  await assert.rejects(fn({client,authority:{checkpoint:c,reviewEvidence:f.reviewEvidence}}),/AUTHENTICATED_CURRENT_REPLACEMENT_OTP_REQUIRED/);
 }
 const {reserveReplacementFromAuthenticatedConsent,successorIdentity}=await import('./b00106-successor-reservation.mjs');
 assert.throws(()=>successorIdentity(REPLACEMENT_ID),/DISTINCT_IDENTITY_REQUIRED/);
 await assert.rejects(reserveReplacementFromAuthenticatedConsent({client,readback:{manifestSha256:proposal.manifestSha256}}),/AUTHENTICATED_RUNTIME_WRITER_REQUIRED/);
 const {readB00106AuthenticatedReplacementConsent}=await import('./b00106-recovery-consent-readback.mjs');
 await assert.rejects(readB00106AuthenticatedReplacementConsent({client,checkpoint:c,reviewEvidence:f.reviewEvidence}),/AUTHENTICATED_CURRENT_REPLACEMENT_OTP_REQUIRED/);
 const {createReplacementLifecycleRuntime,readSuccessorResultRegistry}=await import('./b00106-successor-lifecycle.mjs');
 assert.throws(()=>createReplacementLifecycleRuntime({client,authority:{checkpoint:checked,reviewEvidence:f.reviewEvidence}}),/REPLACEMENT_RUNTIME_DEFAULT_OFF/);
 await assert.rejects(readSuccessorResultRegistry({client,rootReplacementPlan:reservation}),/REPLACEMENT_ROOT_READ_DEFAULT_OFF/);
});
