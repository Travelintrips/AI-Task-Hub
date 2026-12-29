import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {createB00106OwnerIdentityRuntimePorts as make} from './b00106-owner-identity-runtime-ports.mjs';
const ca='-----BEGIN CERTIFICATE-----\nTEST ONLY\n-----END CERTIFICATE-----';
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_OWNER_IDENTITY_OTP_ENABLED:'true',
 B00106_OWNER_OTP_ISSUE_ENABLED:'false',
 B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'false',
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false',
 B00106_OWNER_CSRF_SECRET_BASE64URL:randomBytes(32).toString('base64url'),
 B00106_RATE_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 B00106_RATE_DB_PORT:'5432',
 B00106_RATE_DB_USER:'ai_task_b00106_owner_rate_dev',
 B00106_RATE_DB_PASSWORD:'synthetic-rate-password',
 B00106_DB_CA_PEM:ca,
 B00106_DB_CA_SHA256:createHash('sha256').update(ca).digest('hex'),
 SMTP_HOST:'smtp.hostinger.com',SMTP_PORT:'465',
 SMTP_USER:'sender@example.invalid',SMTP_FROM:'sender@example.invalid',
 SMTP_PASS:'synthetic-smtp'};
test('separate identity-only runtime offers rate and mail, no approval ports',()=>{
 const p=make({env});
 assert.deepEqual(Object.keys(p).sort(),
  ['checkRateWriterReady','deliverOwnerOtp','reserveHttpAttemptOnce']);
 assert.equal(typeof p.deliverOwnerOtp,'function');
 assert.equal(typeof p.reserveHttpAttemptOnce,'function');
 for(const forbidden of ['withIssuer','withApprovalReader','withApprovalWriter',
  'loadTrustedReview','recordConfirmedConsentOnce','approveOwner','sendWorker']){
  assert.equal(Object.hasOwn(p,forbidden),false,forbidden);
 }
});
test('identity transport is unavailable by default and with legacy approval gates ON',()=>{
 for(const changed of [
  {B00106_OWNER_IDENTITY_OTP_ENABLED:'false'},
  {B00106_OWNER_IDENTITY_OTP_ENABLED:undefined},
  {B00106_OWNER_OTP_ISSUE_ENABLED:'true'},
  {B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'true'},
  {B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'},
  {NODE_ENV:'production',APP_ENV:'production'},
  {B00106_DB_CA_SHA256:'b'.repeat(64)},
  {SMTP_HOST:'evil.invalid'},
  {B00106_RATE_DB_PASSWORD:''}
 ]){
  assert.deepEqual(make({env:{...env,...changed}}),{});
 }
});
