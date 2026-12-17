import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHmac,createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {issueB00106SingleOwnerOtp} from './b00106-single-owner-otp.mjs';
import {createB00106OwnerMailPort} from './b00106-owner-smtp-mail.mjs';
process.env.NODE_ENV='test';
process.env.APP_ENV='development';
const now=1800000000000;
const address='owner@example.invalid';
const serverReviewSecretBase64url=randomBytes(32).toString('base64url');
const secretBase64url=randomBytes(32).toString('base64url');
const env={NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:'synthetic-owner-jwt-secret-at-least-32-chars',
 SMTP_HOST:'smtp.hostinger.com',SMTP_PORT:'465',SMTP_USER:'sender@example.invalid',
 SMTP_FROM:'sender@example.invalid',SMTP_PASS:'synthetic-secret'};
const user={id:'cst-owner',email:address,role:'super_admin',companyId:'default',
 authSource:'supabase_google_identity',authSupabaseId:'12345678-1234-4234-8234-123456789abc',
 authVerifiedAt:now-2000};
const review={reviewer:'cst-engineering-reviewer',reviewRunId:'run_1234567890abc',
 scope:'SOURCE_ONLY',sourceCommit:'a'.repeat(64),verdict:'PASS_SCOPED_SOURCE_ONLY'};
const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
 jobId:B006_RECLAIM_BRIDGE,reviewRunId:review.reviewRunId,
 sourceCommit:review.sourceCommit,
 reviewSha256:createHash('sha256').update(JSON.stringify(review)).digest('hex'),
 issuedAtMs:now-1000,expiresAtMs:now+60000};
const reviewReceipt={...claims,macBase64url:createHmac('sha256',
 Buffer.from(serverReviewSecretBase64url,'base64url'))
 .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
 .digest('base64url')};
const args=()=>({user:{...user},sessionToken:'s'.repeat(64),review:{...review},
 reviewReceipt:{...reviewReceipt},serverReviewSecretBase64url,
 nowMs:now,env:{...env},secretBase64url});
test('scoped SMTP port composes with OTP issuer and remains NO_GO',async()=>{
 let sent,sendCount=0,reserved=0;
 const port=await createB00106OwnerMailPort({
  verifiedOwnerEmail:address,env:{...env},
  createTransport:()=>({sendMail:async m=>{sent=m;sendCount++;
   return {accepted:[address],rejected:[]}}})
 });
 const result=await issueB00106SingleOwnerOtp({...args(),
  reserveIssueOnce:async()=>{reserved++;return {accepted:true,rowCount:1}},
  deliverOtp:port});
 assert.equal(reserved,1);assert.equal(sendCount,1);
 assert.equal(sent.to,address);
 assert.match(sent.text,/^Kode B001-06: [0-9]{8}$/);
 assert.equal(result.ownerApprovalRecorded,false);
 assert.equal(result.grantsClaim,false);
 assert.equal(result.ticket.includes(sent.text.slice(-8)),false);
});
test('untrusted review or rejected durable issue never reaches SMTP',async()=>{
 let sent=0,reserved=0;
 const port=await createB00106OwnerMailPort({
  verifiedOwnerEmail:address,env:{...env},
  createTransport:()=>({sendMail:async()=>{sent++;return {accepted:[address],rejected:[]}}})
 });
 const bad=args();bad.reviewReceipt.macBase64url='A'.repeat(43);
 await assert.rejects(issueB00106SingleOwnerOtp({...bad,
  reserveIssueOnce:async()=>{reserved++;return {accepted:true,rowCount:1}},
  deliverOtp:port}),/RECEIPT_MAC_INVALID/);
 assert.equal(reserved,0);
 await assert.rejects(issueB00106SingleOwnerOtp({...args(),
  reserveIssueOnce:async()=>{reserved++;return {accepted:false,rowCount:0}},
  deliverOtp:port}),/ISSUE_NOT_ATOMICALLY_RESERVED/);
 assert.equal(sent,0);
});
test('SMTP rejected response fails OTP issuance without consent',async()=>{
 const port=await createB00106OwnerMailPort({
  verifiedOwnerEmail:address,env:{...env},
  createTransport:()=>({sendMail:async()=>({accepted:[],rejected:[address]})})
 });
 await assert.rejects(issueB00106SingleOwnerOtp({...args(),
  reserveIssueOnce:async()=>({accepted:true,rowCount:1}),
  deliverOtp:port}),/OTP_EMAIL_NOT_DELIVERED/);
});
