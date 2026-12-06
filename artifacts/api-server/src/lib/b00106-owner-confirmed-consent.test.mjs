import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {
 prepareB00106ConfirmedOwnerConsent,inspectB00106ConfirmedConsentReadback,
 B00106_CONFIRMED_CONSENT_DIGEST
} from './b00106-owner-confirmed-consent.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const nowMs=1800000000000;
const user={id:'cst-owner',role:'super_admin',
 authSupabaseId:'12345678-1234-4234-8234-123456789abc',
 authVerifiedAt:nowMs-1000};
const sessionToken='s'.repeat(64);
const googleIdentityProof={verifiedGoogleOwner:true,
 googleSubjectId:user.authSupabaseId,googleVerifiedAtMs:nowMs-1000};
const auditEvidence={job_id:B006_RECLAIM_BRIDGE,
 event_id:'11111111-1111-4111-8111-111111111111',
 owner_id_sha256:sha(user.id),owner_session_sha256:sha(sessionToken),
 review_sha256:'a'.repeat(64),source_sha256:'b'.repeat(64),
 command_sha256:'c'.repeat(64),otp_attempt_sha256:'d'.repeat(64)};
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'};
const input=()=>({user:{...user},sessionToken,
 googleIdentityProof:{...googleIdentityProof},
 auditEvidence:{...auditEvidence},nowMs,env:{...env}});
const receipt=consent=>({kind:'B00106_CONFIRMED_OWNER_CONSENT_INDEPENDENT_DB_READBACK',
 consentSha256:B00106_CONFIRMED_CONSENT_DIGEST(consent),
 consentEventId:consent.consent_event_id,auditEventId:consent.audit_event_id,
 inserted:true,independentReadback:true,writerAuthenticated:true,
 readerAuthenticated:true,grantsClaim:false,grantsAck:false,
 releaseDecision:'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'});

test('default OFF blocks confirmed consent even with valid OTP audit',()=>{
 for(const drift of [
  {B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false'},
  {APP_ENV:'production'},
  {NODE_ENV:'production'}]){
  assert.throws(()=>prepareB00106ConfirmedOwnerConsent({
   ...input(),env:{...env,...drift}}),/CONFIRMED_CONSENT_DEFAULT_OFF/);
 }
});
test('fresh provider identity and exact independent audit bind one consent candidate',()=>{
 const candidate=prepareB00106ConfirmedOwnerConsent(input());
 assert.equal(candidate.job_id,B006_RECLAIM_BRIDGE);
 assert.equal(candidate.audit_event_id,auditEvidence.event_id);
 assert.equal(candidate.owner_id_sha256,auditEvidence.owner_id_sha256);
 assert.equal(candidate.owner_session_sha256,auditEvidence.owner_session_sha256);
 assert.equal(candidate.google_subject_sha256,sha(user.authSupabaseId));
 assert.equal(candidate.google_verified_at,new Date(nowMs-1000).toISOString());
 assert.equal(candidate.confirmed_at,new Date(nowMs).toISOString());
 assert.equal(JSON.stringify(candidate).includes('cst-owner'),false);
 assert.equal(inspectB00106ConfirmedConsentReadback({consent:candidate,
  receipt:receipt(candidate)}).ownerApprovalRecorded,true);
 const proven=inspectB00106ConfirmedConsentReadback({consent:candidate,
  receipt:receipt(candidate)});
 assert.equal(proven.grantsClaim,false);
 assert.equal(proven.grantsAck,false);
 assert.equal(proven.releaseDecision,'NO_GO_RELEASE_SEPARATELY_AUTHORIZED');
 assert.equal(B00106_CONFIRMED_CONSENT_DIGEST(candidate),sha(canonicalJson(candidate)));
});
test('wrong Google subject, stale login and forged audit never create candidate',()=>{
 const cases=[
  {googleIdentityProof:{...googleIdentityProof,googleSubjectId:'99999999-9999-4999-8999-999999999999'}},
  {googleIdentityProof:{...googleIdentityProof,googleVerifiedAtMs:nowMs-700001}},
  {googleIdentityProof:{...googleIdentityProof,verifiedGoogleOwner:false}},
  {googleIdentityProof:{...googleIdentityProof,extra:'injected'}},
  {user:{...user,role:'admin'}},
  {sessionToken:'x'.repeat(64)},
  {auditEvidence:{...auditEvidence,job_id:'99999999-9999-4999-8999-999999999999'}},
  {auditEvidence:{...auditEvidence,event_id:'wrong'}},
  {auditEvidence:{...auditEvidence,owner_id_sha256:'f'.repeat(64)}},
  {auditEvidence:{...auditEvidence,owner_session_sha256:'f'.repeat(64)}},
  {auditEvidence:{...auditEvidence,extra:'injected'}}
 ];
 for(const bad of cases)assert.throws(()=>prepareB00106ConfirmedOwnerConsent({...input(),...bad}));
});
test('forged or substituted independent database proofs never mark approved',()=>{
 const candidate=prepareB00106ConfirmedOwnerConsent(input());
 const good=receipt(candidate);
 for(const bad of [
  {...good,inserted:false},
  {...good,independentReadback:false},
  {...good,writerAuthenticated:false},
  {...good,readerAuthenticated:false},
  {...good,grantsClaim:true},
  {...good,releaseDecision:'GO'},
  {...good,consentEventId:'22222222-2222-4222-8222-222222222222'},
  {...good,auditEventId:'22222222-2222-4222-8222-222222222222'},
  {...good,consentSha256:'f'.repeat(64)},
  {...good,extra:'injected'}
 ])assert.throws(()=>inspectB00106ConfirmedConsentReadback({
  consent:candidate,receipt:bad}),/INDEPENDENT_CONSENT_DB_READBACK_REQUIRED/);
});

test('dormant consent DDL remains append-only FORCE RLS without runtime grants',()=>{
 const source=readFileSync(new URL('../../../../scripts/dev/b00106-owner-confirmed-consent-dormant.sql',
  import.meta.url),'utf8');
 assert.match(source,/CREATE TABLE ai_task_bridge\.b00106_owner_confirmed_consents/);
 assert.match(source,/REFERENCES ai_task_bridge\.b00106_owner_approval_evidence\(event_id\)/);
 assert.match(source,/ENABLE ROW LEVEL SECURITY/);
 assert.match(source,/FORCE ROW LEVEL SECURITY/);
 assert.match(source,/REVOKE ALL/);
 assert.doesNotMatch(source,/^\s*GRANT\b/m);
 assert.doesNotMatch(source,/^\s*CREATE POLICY\b/m);
 assert.doesNotMatch(source,/^\s*CREATE ROLE\b/m);
 assert.doesNotMatch(source,/\bprod\b.*\bGRANT\b/i);
});

test('dormant consent role migration creates ONLY NOLOGIN writer and reader with job-scoped RLS',()=>{
 const src=readFileSync(new URL('../../../../scripts/dev/b00106-owner-confirmed-consent-dormant-roles.sql',
  import.meta.url),'utf8');
 assert.match(src,/CREATE ROLE ai_task_b00106_consent_writer_dev\s+NOLOGIN NOINHERIT/);
 assert.match(src,/CREATE ROLE ai_task_b00106_consent_reader_dev\s+NOLOGIN NOINHERIT/);
 assert.match(src,/GRANT INSERT ON ai_task_bridge\.b00106_owner_confirmed_consents\s+TO ai_task_b00106_consent_writer_dev/);
 assert.match(src,/GRANT SELECT ON ai_task_bridge\.b00106_owner_confirmed_consents\s+TO ai_task_b00106_consent_reader_dev/);
 assert.match(src,/WITH CHECK\(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid\)/);
 assert.match(src,/USING\(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid\)/);
 assert.doesNotMatch(src,/\bPASSWORD\b|\bLOGIN\s+PASSWORD\b/i);
 assert.doesNotMatch(src,/\bBYPASSRLS\b(?!\s*;)/);
 assert.doesNotMatch(src,/GRANT\s+UPDATE|GRANT\s+DELETE|GRANT\s+EXECUTE/i);
});
