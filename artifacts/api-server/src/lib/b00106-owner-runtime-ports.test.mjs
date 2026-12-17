import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {createB00106OwnerRuntimePorts as compose} from './b00106-owner-runtime-ports.mjs';
const secret=()=>randomBytes(32).toString('base64url');
const caPem='-----BEGIN CERTIFICATE-----\nZmFrZSBjc3QgZGV2\n-----END CERTIFICATE-----';
const cfg=()=>({
 NODE_ENV:'development',APP_ENV:'development',
 B00106_OWNER_OTP_ISSUE_ENABLED:'true',B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'true',
 B00106_OWNER_CSRF_SECRET_BASE64URL:secret(),
 B00106_OTP_SECRET_BASE64URL:secret(),B00106_REVIEW_SECRET_BASE64URL:secret(),
 B00106_REVIEW_SOURCE_SHA256:'a'.repeat(64),
 B00106_ISSUER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 B00106_ISSUER_DB_PORT:'5432',
 B00106_ISSUER_DB_USER:'ai_task_b00106_v2_owner_issuer_dev',
 B00106_ISSUER_DB_PASSWORD:'synthetic-dev-issuer-only',
 B00106_RATE_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 B00106_RATE_DB_PORT:'5432',
 B00106_RATE_DB_USER:'ai_task_b00106_owner_rate_dev',
 B00106_RATE_DB_PASSWORD:'synthetic-dev-rate-only',
 B00106_APPROVAL_READER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 B00106_APPROVAL_READER_DB_PORT:'5432',
 B00106_APPROVAL_READER_DB_USER:'ai_task_b00106_owner_approval_reader_dev',
 B00106_APPROVAL_READER_DB_PASSWORD:'synthetic-only-approval-reader',
 B00106_APPROVAL_WRITER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 B00106_APPROVAL_WRITER_DB_PORT:'5432',
 B00106_APPROVAL_WRITER_DB_USER:'ai_task_b00106_owner_approval_writer_dev',
 B00106_APPROVAL_WRITER_DB_PASSWORD:'synthetic-only-approval-writer',
 B00106_DB_CA_PEM:caPem,B00106_DB_CA_SHA256:createHash('sha256').update(caPem).digest('hex'),
 SMTP_HOST:'smtp.hostinger.com',SMTP_PORT:'465',
 SMTP_USER:'owner-sender@example.invalid',
 SMTP_FROM:'owner-sender@example.invalid',SMTP_PASS:'synthetic-test-password'
});
test('no feature flag or missing protected credential binds zero trusted ports',()=>{
 const base=cfg();
 for(const changes of [
  {NODE_ENV:'production'},{APP_ENV:'production'},
  {B00106_OWNER_OTP_ISSUE_ENABLED:'false'},
  {B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'false'},
  {SMTP_PASS:''},{B00106_APPROVAL_READER_DB_PASSWORD:''},
  {B00106_APPROVAL_WRITER_DB_PASSWORD:''},
  {B00106_REVIEW_SECRET_BASE64URL:'not-a-key'},
  {B00106_DB_CA_SHA256:'f'.repeat(64)},{SMTP_PORT:'587'}
 ]){
  assert.deepEqual(Object.keys(compose({env:{...base,...changes}})),[]);
 }
});
test('complete explicit server config exposes ports but never contacts provider, DB or SMTP',()=>{
 const ports=compose({env:cfg()});
 assert.deepEqual(Object.keys(ports).sort(),
  ['serverReviewSecretBase64url','secretBase64url','withIssuer',
   'withApprovalReader','withApprovalWriter','reserveHttpAttemptOnce','loadTrustedReview','deliverOwnerOtp'].sort());
 assert.equal(typeof ports.withIssuer,'function');
 assert.equal(typeof ports.withApprovalReader,'function');
 assert.equal(typeof ports.withApprovalWriter,'function');
 assert.equal(typeof ports.reserveHttpAttemptOnce,'function');
 assert.equal(typeof ports.loadTrustedReview,'function');
 assert.equal(typeof ports.deliverOwnerOtp,'function');
 assert.equal(Object.isFrozen(ports),true);
});

const consentCfg=()=>({
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true',
 B00106_CONSENT_WRITER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 B00106_CONSENT_WRITER_DB_PORT:'5432',
 B00106_CONSENT_WRITER_DB_USER:'ai_task_b00106_consent_writer_dev',
 B00106_CONSENT_WRITER_DB_PASSWORD:'synthetic-consent-only-writer',
 B00106_CONSENT_READER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 B00106_CONSENT_READER_DB_PORT:'5432',
 B00106_CONSENT_READER_DB_USER:'ai_task_b00106_consent_reader_dev',
 B00106_CONSENT_READER_DB_PASSWORD:'synthetic-consent-only-reader'
});
test('confirmed Owner consent is default OFF even when generic OTP ports are present',()=>{
 const env=cfg();
 const ports=compose({env});
 assert.equal(Object.hasOwn(ports,'recordConfirmedConsentOnce'),false);
 assert.equal(Object.hasOwn(ports,'preflightConfirmedConsent'),false);
 assert.deepEqual(Object.keys(ports).sort(),[
  'serverReviewSecretBase64url','secretBase64url','withIssuer',
  'withApprovalReader','withApprovalWriter','reserveHttpAttemptOnce',
  'loadTrustedReview','deliverOwnerOtp'].sort());
});
test('consent stage requires two separate exact DEV roles before exposing callable port',()=>{
 const base={...cfg(),...consentCfg()};
 const ports=compose({env:base});
 assert.equal(typeof ports.recordConfirmedConsentOnce,'function');
 assert.equal(typeof ports.preflightConfirmedConsent,'function');
 assert.equal(typeof ports.readExistingConfirmedConsent,'function');
 assert.equal(Object.isFrozen(ports),true);
 for(const diff of [
  {B00106_CONSENT_WRITER_DB_PASSWORD:''},
  {B00106_CONSENT_READER_DB_PASSWORD:''},
  {B00106_CONSENT_WRITER_DB_USER:'postgres'},
  {B00106_CONSENT_READER_DB_USER:'ai_task_b00106_consent_writer_dev'},
  {B00106_CONSENT_WRITER_DB_HOST:'db.some-other-project.supabase.co'},
  {B00106_CONSENT_READER_DB_PORT:'6543'},
  {B00106_CONSENT_WRITER_DB_PASSWORD:'short'},
  {B00106_DB_CA_SHA256:'0'.repeat(64)},
  {APP_ENV:'production'},{NODE_ENV:'production'},
  {B00106_OWNER_OTP_ISSUE_ENABLED:'false'}
 ])assert.deepEqual(Object.keys(compose({env:{...base,...diff}})),[],
  JSON.stringify(Object.keys(diff)));
});
test('unrecognized consent stage values do not open a consent port',()=>{
 for(const value of ['false','1','TRUE','','undefined']){
  const ports=compose({env:{...cfg(),...consentCfg(),
   B00106_CONFIRMED_CONSENT_STAGE_ENABLED:value}});
  assert.equal(Object.hasOwn(ports,'recordConfirmedConsentOnce'),false);
  assert.equal(Object.hasOwn(ports,'preflightConfirmedConsent'),false);
 }
});


test('DEV renewal flag reuses the same scoped roles and exposes no new connector',()=>{
 const env={...cfg(),B00106_REVIEW_RENEWAL_ENABLED:'true',
  AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false'};
 const ports=compose({env});
 assert.equal(typeof ports.loadTrustedReview,'function');
 assert.equal(typeof ports.preflightReviewRenewal,'function');
 assert.equal(Object.isFrozen(ports),true);
 assert.equal(Object.hasOwn(ports,'withRenewalWriter'),false);
 assert.equal(Object.hasOwn(ports,'withRenewalReader'),false);
 for(const changes of [{B00106_REVIEW_RENEWAL_ENABLED:'false'},
  {AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'true'},
  {APP_ENV:'production'}]){
  const denied=compose({env:{...env,...changes}});
  assert.equal(Object.hasOwn(denied,'preflightReviewRenewal'),false);
 }
});
