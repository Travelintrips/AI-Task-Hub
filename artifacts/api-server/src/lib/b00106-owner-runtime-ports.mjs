// CST-DEV B001-06: compose server-owned ports from explicit DEV config.
// No default values, PROD fallback, DB writes, external calls or SMTP at mount.
// Missing any prerequisite returns no ports => staged HTTP router returns 503.
import {connectB00106DirectIssuer} from './b00106-issuer-tls-client.mjs';
import {connectB00106RateWriter} from './b00106-owner-rate-tls-client.mjs';
import {connectB00106ApprovalReader} from './b00106-owner-approval-reader-tls-client.mjs';
import {connectB00106ApprovalWriter} from './b00106-owner-approval-writer-tls-client.mjs';
import {makeB00106HttpRateReservationPort} from './b00106-owner-otp-http-rate-db.mjs';
import {loadB00106TrustedReviewFile,loadB00106HistoricalReviewFile} from './b00106-owner-review-file.mjs';
import {createB00106OwnerReviewRenewalPort} from './b00106-owner-review-renewal-port.mjs';
import {createB00106OwnerMailPort} from './b00106-owner-smtp-mail.mjs';
import {connectB00106ConsentClient,makeB00106ConfirmedConsentPort,
 makeB00106ConsentPreflightPort,makeB00106ExistingConsentReader} from './b00106-owner-confirmed-consent-db.mjs';
import {createHash} from 'node:crypto';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const secret=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const fields=[
 'B00106_OWNER_CSRF_SECRET_BASE64URL','B00106_OTP_SECRET_BASE64URL',
 'B00106_REVIEW_SECRET_BASE64URL','B00106_REVIEW_SOURCE_SHA256',
 'B00106_ISSUER_DB_HOST','B00106_ISSUER_DB_PORT',
 'B00106_ISSUER_DB_USER','B00106_ISSUER_DB_PASSWORD',
 'B00106_RATE_DB_HOST','B00106_RATE_DB_PORT',
 'B00106_RATE_DB_USER','B00106_RATE_DB_PASSWORD',
 'B00106_APPROVAL_READER_DB_HOST','B00106_APPROVAL_READER_DB_PORT',
 'B00106_APPROVAL_READER_DB_USER','B00106_APPROVAL_READER_DB_PASSWORD',
 'B00106_APPROVAL_WRITER_DB_HOST','B00106_APPROVAL_WRITER_DB_PORT',
 'B00106_APPROVAL_WRITER_DB_USER','B00106_APPROVAL_WRITER_DB_PASSWORD',
 'B00106_DB_CA_PEM','B00106_DB_CA_SHA256',
 'SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_FROM','SMTP_PASS'
];
const consentFields=[
 'B00106_CONSENT_WRITER_DB_HOST','B00106_CONSENT_WRITER_DB_PORT',
 'B00106_CONSENT_WRITER_DB_USER','B00106_CONSENT_WRITER_DB_PASSWORD',
 'B00106_CONSENT_READER_DB_HOST','B00106_CONSENT_READER_DB_PORT',
 'B00106_CONSENT_READER_DB_USER','B00106_CONSENT_READER_DB_PASSWORD'
];
export function createB00106OwnerRuntimePorts({env=process.env}={}){
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
  env?.B00106_OWNER_OTP_ISSUE_ENABLED!=='true'||
  env?.B00106_OWNER_OTP_HTTP_BINDING_ENABLED!=='true')
  return Object.freeze({});
 if(fields.some(k=>typeof env[k]!=='string'||!env[k].length)||
  !secret(env.B00106_OWNER_CSRF_SECRET_BASE64URL)||
  !secret(env.B00106_OTP_SECRET_BASE64URL)||
  !secret(env.B00106_REVIEW_SECRET_BASE64URL)||
  !hex(env.B00106_REVIEW_SOURCE_SHA256)||
  !hex(env.B00106_DB_CA_SHA256)||
  createHash('sha256').update(env.B00106_DB_CA_PEM).digest('hex')!==env.B00106_DB_CA_SHA256)
  return Object.freeze({});
 const confirmedConsentEnabled=env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='true';
 if(confirmedConsentEnabled&&consentFields.some(k=>
   typeof env[k]!=='string'||!env[k].length))
  return Object.freeze({});
 const dbSettings=(kind)=>({
  host:env['B00106_'+kind+'_DB_HOST'],
  port:Number(env['B00106_'+kind+'_DB_PORT']),
  database:'postgres',user:env['B00106_'+kind+'_DB_USER'],
  password:env['B00106_'+kind+'_DB_PASSWORD'],
  caPem:env.B00106_DB_CA_PEM,
  tlsServerName:env['B00106_'+kind+'_DB_HOST'],
  caSha256:env.B00106_DB_CA_SHA256
 });
 const issuer=dbSettings('ISSUER'),rate=dbSettings('RATE'),
  approvalReader=dbSettings('APPROVAL_READER'),
  approvalWriter=dbSettings('APPROVAL_WRITER');
 const consentWriter=confirmedConsentEnabled?dbSettings('CONSENT_WRITER'):null;
 const consentReader=confirmedConsentEnabled?dbSettings('CONSENT_READER'):null;
 // Source-only config validation deliberately never opens a DB connection.
 // Each real connection later revalidates TLS CA, role and database RLS.
 if(!Number.isInteger(issuer.port)||!Number.isInteger(rate.port)||
  !Number.isInteger(approvalReader.port)||
  !Number.isInteger(approvalWriter.port)||
  env.SMTP_PORT!=='465'||env.SMTP_HOST!=='smtp.hostinger.com')
  return Object.freeze({});
 if(confirmedConsentEnabled&&(
  consentWriter.port!==5432||consentReader.port!==5432||
  consentWriter.host!=='db.xssrfshdrtdfupgqwfdw.supabase.co'||
  consentReader.host!=='db.xssrfshdrtdfupgqwfdw.supabase.co'||
  consentWriter.user!=='ai_task_b00106_consent_writer_dev'||
  consentReader.user!=='ai_task_b00106_consent_reader_dev'||
  consentWriter.password.length<16||consentReader.password.length<16))
  return Object.freeze({});
 // The feature is absent by default. The historical read is root-custodied;
 // renewal reuses ONLY existing scoped writer/reader TLS credentials.
 const renewalEnabled=env.B00106_REVIEW_RENEWAL_ENABLED==='true'&&
  env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED==='false';
 const renewal=renewalEnabled?createB00106OwnerReviewRenewalPort({
  env,serverReviewSecretBase64url:env.B00106_REVIEW_SECRET_BASE64URL,
  expectedSourceSha256:env.B00106_REVIEW_SOURCE_SHA256,
  loadCurrentReview:()=>loadB00106TrustedReviewFile({
   expectedSourceSha256:env.B00106_REVIEW_SOURCE_SHA256,
   serverReviewSecretBase64url:env.B00106_REVIEW_SECRET_BASE64URL}),
  loadHistoricalReview:()=>loadB00106HistoricalReviewFile({
   expectedSourceSha256:env.B00106_REVIEW_SOURCE_SHA256,
   serverReviewSecretBase64url:env.B00106_REVIEW_SECRET_BASE64URL}),
  withReader:()=>connectB00106ApprovalReader({settings:approvalReader}),
  withWriter:()=>connectB00106ApprovalWriter({settings:approvalWriter})
 }):null;
 return Object.freeze({
  serverReviewSecretBase64url:env.B00106_REVIEW_SECRET_BASE64URL,
  secretBase64url:env.B00106_OTP_SECRET_BASE64URL,
  withIssuer:()=>connectB00106DirectIssuer({settings:issuer}),
  withApprovalReader:()=>connectB00106ApprovalReader({settings:approvalReader}),
  withApprovalWriter:()=>connectB00106ApprovalWriter({settings:approvalWriter}),
  reserveHttpAttemptOnce:makeB00106HttpRateReservationPort({
   withRateWriter:()=>connectB00106RateWriter({settings:rate})
  }),
  loadTrustedReview:renewal?renewal.loadTrustedReview:async()=>loadB00106TrustedReviewFile({
   expectedSourceSha256:env.B00106_REVIEW_SOURCE_SHA256,
   serverReviewSecretBase64url:env.B00106_REVIEW_SECRET_BASE64URL
  }),
  ...(renewal?{preflightReviewRenewal:renewal.preflightReviewRenewal}:{}),
  deliverOwnerOtp:async({owner,purpose='legacy'}={})=>
   createB00106OwnerMailPort({
    env,verifiedOwnerEmail:owner?.verifiedOwnerEmail,purpose
   }),
  ...(confirmedConsentEnabled?{
   readExistingConfirmedConsent:makeB00106ExistingConsentReader({
    withReader:()=>connectB00106ConsentClient({kind:'reader',settings:consentReader})
   }),
   preflightConfirmedConsent:makeB00106ConsentPreflightPort({
    withWriter:()=>connectB00106ConsentClient({kind:'writer',settings:consentWriter}),
    withReader:()=>connectB00106ConsentClient({kind:'reader',settings:consentReader})
   }),
   recordConfirmedConsentOnce:makeB00106ConfirmedConsentPort({
    withWriter:()=>connectB00106ConsentClient({kind:'writer',settings:consentWriter}),
    withReader:()=>connectB00106ConsentClient({kind:'reader',settings:consentReader})
   })
  }:{})
 });
}
