// Full local registry OTP composition. Real PostgreSQL rows, real HMAC and
// TLS, three independent DB principals. Google identity, review and mail
// delivery are explicit synthetic fixtures. No live runtime authority.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {B006_BATCH,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B00106_PREDECESSOR_BRIDGE,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {SUCCESSOR_ACTION,SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {issueB00106SuccessorOwnerOtpFixture as issueOtp,confirmB00106SuccessorOwnerOtpFixtureOnce as confirmOtp}
 from '../../artifacts/api-server/src/lib/b00106-v2-owner-command-otp.mjs';
import {reserveB00106SuccessorIssueFixture as writeIssue,consumeB00106SuccessorAttemptFixture as writeAttempt,
 recordB00106SuccessorConfirmationFixture as writeConfirm,readB00106SuccessorIssueFixture as readIssue,
 readB00106SuccessorAttemptFixture as readAttempt,readB00106SuccessorConfirmationFixture as readConfirm}
 from '../../artifacts/api-server/src/lib/b00106-v2-action-ledger-port.mjs';
import {readB00106SuccessorConsentFixture as readConsent} from '../../artifacts/api-server/src/lib/b00106-recovery-consent-readback.mjs';
const DB='b00106_successor_registry_qa',ISSUER='ai_task_b00106_v2_owner_issuer_dev',
 READER='ai_task_b00106_owner_approval_reader_dev',WRITER='ai_task_b00106_consent_writer_dev';
const one=q=>{assert.equal(q.rowCount,1);return q.rows[0]};
const file=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8');
function exactReplace(s,old,next){assert.equal(s.split(old).length,2);return s.replace(old,next)}
export async function prepareSuccessorOtpRegistryFixture({admin,Client,dsn,successorId}){
 const p=one(await admin.query("SELECT current_database() AS db,current_user AS actor,session_user AS login,current_setting('cst.b00106_successor_fixture',true) AS marker,current_setting('server_version_num')::int AS version,(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local"));
 assert.equal(process.env.NODE_ENV,'test');assert.equal(process.env.NODE_TEST_CONTEXT,'child-v8');
 assert.equal(process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY,'true');
 assert.equal(p.db,DB);assert.equal(p.actor,'postgres');assert.equal(p.login,'postgres');
 assert.equal(p.marker,'DISPOSABLE_REGISTRY_ONLY');assert.equal(p.local,true);
 assert.ok(p.version>=160000&&p.version<180000);
 const u=new URL(dsn);assert.equal(u.hostname,'127.0.0.1');assert.equal(u.pathname,'/'+DB);
 assert.equal(u.username,'postgres');assert.equal(u.password,'');
 const ca=process.env.B00106_SUCCESSOR_TEST_CA_PEM;
 assert.ok(typeof ca==='string'&&ca.includes('-----BEGIN CERTIFICATE-----'),'Disposable TLS CA required');
 process.env.APP_ENV='development';process.env.B00106_SUCCESSOR_OTP_FIXTURE_ENABLED='true';
 // Only the disposable database name/version fixture guards differ. Table,
 // constraint, FK, freshness trigger and policy DDL remain exactly the tested
 // reviewed files. The hosted branch of the candidate is not changed.
 await admin.query(`CREATE ROLE ${ISSUER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 1;
 CREATE ROLE ${READER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 1;
 CREATE ROLE ${WRITER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 2;
 GRANT USAGE ON SCHEMA ai_task_bridge TO ${ISSUER},${READER},${WRITER}`);
 let baseline=file('b00106-recovery-action-ledger-fixture.sql');
 baseline=exactReplace(baseline,"'b00106_recovery_qa','b00106_recovery_qa_expiry'","'"+DB+"'");
 baseline=exactReplace(baseline,"NOT BETWEEN 170000 AND 179999","NOT BETWEEN 160000 AND 179999");
 await admin.query("SET cst.b00106_recovery_fixture='DISPOSABLE_PG17_ONLY'");
 await admin.query(baseline);
 let candidate=file('b00106-successor-action-ledger-review-candidate.sql');
 candidate=exactReplace(candidate,"current_database()='b00106_recovery_qa'","current_database()='"+DB+"'");
 await admin.query("SET cst.b00106_successor_ledger_fixture='DISPOSABLE_ONLY'");
 await admin.query(candidate);
 async function withRole(role,fn){
  const x=new URL(dsn);x.username=role;
  const c=new Client({connectionString:x.href,ssl:{ca,rejectUnauthorized:true,servername:'localhost'},connectionTimeoutMillis:5000,query_timeout:15000});
  await c.connect();
  try{
   const state=one(await c.query("SELECT current_user AS actor,session_user AS login,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls"));
   assert.deepEqual(state,{actor:role,login:role,tls:true});
   return await fn(c);
  }finally{await c.end()}
 }
 const context=async()=>{
  const parentFacts=one(await admin.query(SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,'B001-06',PARENT])).facts;
  const predecessorSnapshot=one(await admin.query(B00106_PREDECESSOR_SQL,[B006_BATCH,'B001-05',B00106_PREDECESSOR_BRIDGE])).snapshot;
  parentFacts.dbObservedAt=new Date(parentFacts.dbObservedAt).toISOString();
  predecessorSnapshot.dbObservedAt=new Date(predecessorSnapshot.dbObservedAt).toISOString();
  return {parentFacts,predecessorSnapshot,dbObservedAt:parentFacts.dbObservedAt,nowMs:Date.parse(parentFacts.dbObservedAt)};
 };
 const initial=await context(),candidateSha='a'.repeat(40);
 const predecessor=inspectB00106SuccessorPredecessor(initial.predecessorSnapshot);
 const reviewEvidence={headSha:candidateSha,ciHeadSha:candidateSha,author:'fixture-author',reviewer:'fixture-independent-reviewer',
  reviewId:'12345',state:'APPROVED',ciConclusion:'success',reviewedAt:new Date(initial.nowMs-1000).toISOString()};
 const authorizationManifest={successorId,candidateSha,reviewEvidenceSha256:evidenceHash(reviewEvidence),
  parentRowSha256:initial.parentFacts.parentRowSha256,historySha256:initial.parentFacts.historySha256,
  oldFenceSha256:initial.parentFacts.oldFenceSha256,predecessorAcceptanceSha256:predecessor.acceptanceSha256,
  exclusionSha256:evidenceHash('DISPOSABLE_TEST_ONLY_EXCLUSION'),action:SUCCESSOR_ACTION};
 const base={authorizationManifest,reviewEvidence,historicalReceiptSha256:evidenceHash('DISPOSABLE_TEST_HISTORICAL_RECEIPT'),
  user:{id:1,role:'super_admin',companyId:'default',email:'fixture-owner@example.invalid',authSource:'supabase_google_identity',
   authSupabaseId:randomUUID(),authVerifiedAt:initial.nowMs-1000},sessionToken:'fixture-session-token.'.repeat(5),
  env:{NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:'fixture-only-session-secret-never-hosted'},
  secretBase64url:randomBytes(32).toString('base64url'),explicitAction:SUCCESSOR_ACTION};
 let code,attempt,deliveries=0;
 const persist=async(record,kind)=>{
  const write={issue:writeIssue,attempt:writeAttempt,confirm:writeConfirm}[kind];
  const read={issue:readIssue,attempt:readAttempt,confirm:readConfirm}[kind];
  const saved=await withRole(kind==='confirm'?WRITER:ISSUER,c=>write({client:c,record}));
  if(saved.accepted){const checked=await withRole(READER,c=>read({client:c,record}));assert.equal(checked.exactMatch,true)}
  return saved;
 };
 const issueArgs={...base,...initial,reserveIssuePermit:r=>persist(r,'issue'),deliverOtp:async message=>{
  code=message.text.match(/\b\d{8}\b/)?.[0];assert.equal(code?.length,8);deliveries++;return {ok:true}
 }};
 const issued=await issueOtp(issueArgs);
 assert.equal(deliveries,1);
 await assert.rejects(issueOtp(issueArgs),/ISSUE_NOT_UNIQUELY_RESERVED/);
 const confirmation={...base,...await context(),ticket:issued.ticket,otp:code,reserveAttemptOnce:async r=>{
  const saved=await persist(r,'attempt');if(saved.accepted)attempt=r;return saved;
 }};
 await assert.rejects(confirmOtp({...confirmation,sessionToken:base.sessionToken+'changed'}),/TICKET_BINDING_CHANGED/);
 const matched=await confirmOtp(confirmation);
 assert.equal(matched.ownerOtpCodeMatched,true);assert.equal(attempt.consentSha256,matched.consentSha256);
 await assert.rejects(confirmOtp({...confirmation,...await context()}),/ATTEMPT_NOT_UNIQUELY_RESERVED/);
 const saved=await persist(attempt,'confirm');assert.equal(saved.accepted,true);
 const readback=await withRole(READER,c=>readConsent({client:c,authorizationManifest,
  historicalReceiptSha256:base.historicalReceiptSha256,reviewEvidence}));
 assert.equal(readback.readerPrincipalAndLedgerGrantsChecked,true);
 assert.equal(readback.intent.successorId,successorId);
 assert.equal(readback.intent.consentSha256,matched.consentSha256);
 const counts=one(await admin.query("SELECT (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_issues) AS issues,(SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_attempts) AS attempts,(SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_confirmations) AS confirmations"));
 assert.deepEqual(counts,{issues:1,attempts:1,confirmations:1});
 console.log('SUCCESSOR_REAL_TLS_OTP_LEDGER=PASS; three separate principals; 1 issue/attempt/confirmation; mock mail and identity; no hosted data');
 return readback;
}
