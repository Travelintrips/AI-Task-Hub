import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {issueB00106OwnerHttpCsrf as challenge,
 inspectB00106OwnerIssueHttpRequest as inspect} from './b00106-owner-http-guard.mjs';
const secret=randomBytes(32).toString('base64url');
const env=()=>({NODE_ENV:'development',APP_ENV:'development',
 B00106_OWNER_OTP_ISSUE_ENABLED:'true',B00106_OWNER_CSRF_SECRET_BASE64URL:secret});
const user=()=>({id:1,role:'super_admin',companyId:'default',authSource:'supabase_google_identity'});
const bearer='Bearer '+('abc'.repeat(30));
const headers=()=>({'host':'dev-ai-task.cstlogistic.co.id',
 origin:'https://dev-ai-task.cstlogistic.co.id',
 authorization:bearer,'sec-fetch-site':'same-origin',
 'x-b00106-owner-csrf':challenge({authorization:bearer,appUser:user(),env:env()})});
const body=()=>({csrf:headers()['x-b00106-owner-csrf'],
 googleAccessToken:'supabase-google-access-token-test',
 consent:'APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1'});
const args=()=>({method:'POST',headers:headers(),body:body(),appUser:user(),env:env()});
test('session-bound CSRF and exact purpose pass request shape without issuing OTP',()=>{
 const r=inspect(args());
 assert.equal(r.command,'APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1');
 assert.equal(r.csrfBoundToSessionByThisGuard,true);
 assert.equal(r.authProviderValidatedByThisGuard,false);
 assert.equal(r.mailSent,false);
 assert.equal(r.grantsClaim,false);
});
test('default OFF, non-dev, non-Owner deny challenge and request',()=>{
 for(const altered of [{B00106_OWNER_OTP_ISSUE_ENABLED:'false'},{NODE_ENV:'production'},
  {APP_ENV:'production'},{B00106_OWNER_CSRF_SECRET_BASE64URL:''}]){
  assert.throws(()=>inspect({...args(),env:{...env(),...altered}}),/B00106_OWNER_HTTP_/);
 }
 assert.throws(()=>challenge({authorization:bearer,appUser:{...user(),role:'staff'},env:env()}),/VERIFIED_OWNER_APP_SESSION_REQUIRED/);
});
test('cross-host, origin mismatch, cross-site and proxy host substitution rejected',()=>{
 for(const change of [{origin:'https://attacker.invalid'},
  {host:'attacker.invalid'},{'sec-fetch-site':'cross-site'},
  {'x-forwarded-host':'attacker.invalid'}]){
  assert.throws(()=>inspect({...args(),headers:{...headers(),...change}}),/HOST_ORIGIN_INVALID/);
 }
});
test('CSRF cannot be copied from another signed app bearer session',()=>{
 const wrong='Bearer '+('xyz'.repeat(30));
 assert.throws(()=>inspect({...args(),headers:{...headers(),authorization:wrong}}),/SESSION_BOUND_CSRF_INVALID/);
 assert.throws(()=>inspect({...args(),body:{...body(),csrf:'A'.repeat(43)}}),/SESSION_BOUND_CSRF_INVALID/);
});
test('body cannot smuggle recipient, modified consent, or untrusted review',()=>{
 for(const change of [{to:'attacker@example.invalid'},{review:{verdict:'PASS'}},
  {consent:'APPROVE_PROD'},{googleAccessToken:''}]){
  assert.throws(()=>inspect({...args(),body:{...body(),...change}}),/EXACT_COMMAND_BODY_REQUIRED/);
 }
});
test('missing bearer and old login role denied',()=>{
 assert.throws(()=>inspect({...args(),headers:{...headers(),authorization:undefined}}),/SIGNED_APP_BEARER_REQUIRED/);
 assert.throws(()=>inspect({...args(),appUser:{...user(),authSource:'email_only'}}),/VERIFIED_OWNER_APP_SESSION_REQUIRED/);
});

test('Google preflight issues CSRF challenge only after provider and unique DB Owner checks',async()=>{
 const {readFileSync}=await import('node:fs');
 const src=readFileSync(new URL('../routes/auth.ts',import.meta.url),'utf8');
 const start=src.indexOf('router.post("/auth/gpt02/operator-identity-preflight"');
 const end=src.indexOf('router.post("/auth/logout"',start);
 assert.ok(start>0&&end>start);
 const route=src.slice(start,end);
 const provider=route.indexOf('supabase.auth.getUser(accessToken)');
 const unique=route.indexOf('readB00106CanonicalCurrentOwner(');
 const bound=route.indexOf('bindB00106OwnerMailRecipient(');
 const csrf=route.indexOf('issueB00106OwnerHttpCsrf(');
 assert.ok(provider>=0&&unique>provider&&bound>unique&&csrf>bound);
 assert.match(route,/B00106_OWNER_OTP_ISSUE_ENABLED === "true"/);
 assert.match(route,/httpCsrfChallenge: b00106HttpCsrfChallenge/);
 assert.match(route,/smtpSendingEnabled: false/);
 assert.match(route,/operatorApprovalRecorded: false/);
 for(const blocked of ['issueB00106SingleOwnerOtp(','createB00106OwnerMailPort(',
  'reserveB00106OwnerOtpIssueOnce(','db.insert(','postnativeClaimIntent('])
   assert.equal(route.includes(blocked),false);
});

test('global NULL-company Super Admin accepted with signed Google JWT, numeric tenants denied',()=>{
 const global={...user(),companyId:null};
 const req={...args(),appUser:global,
  headers:{...headers(),
   'x-b00106-owner-csrf':challenge({authorization:bearer,appUser:global,env:env()})},
 };
 req.body={...body(),csrf:req.headers['x-b00106-owner-csrf']};
 const r=inspect(req);
 assert.equal(r.csrfBoundToSessionByThisGuard,true);
 assert.equal(r.grantsClaim,false);
 assert.equal(r.ownerApproved,false);
 for(const companyId of [2,0,'2','tenant',undefined]){
  const bad={...user(),companyId};
  assert.throws(()=>challenge({authorization:bearer,appUser:bad,env:env()}),
   /VERIFIED_OWNER_APP_SESSION_REQUIRED/);
  assert.throws(()=>inspect({...req,appUser:bad}),/VERIFIED_OWNER_APP_SESSION_REQUIRED/);
 }
});
