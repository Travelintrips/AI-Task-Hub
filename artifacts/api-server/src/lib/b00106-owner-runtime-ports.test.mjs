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
