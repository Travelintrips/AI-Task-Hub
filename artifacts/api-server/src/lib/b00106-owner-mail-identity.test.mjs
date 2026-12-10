import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bindB00106OwnerMailRecipient as bind} from './b00106-owner-mail-identity.mjs';
const now=1800000000000;
const uid='12345678-1234-4234-8234-123456789abc';
const env={NODE_ENV:'development',APP_ENV:'development',
 SESSION_SECRET:'synthetic-signed-app-session-secret-long-enough'};
const owner={id:'cst-dev-one-owner',email:'owner@example.invalid',
 role:'super_admin',companyId:'default',authSource:'supabase_google_identity',
 authSupabaseId:uid,authVerifiedAt:now-1000};
const google={id:uid,email:'Owner@Example.Invalid',email_confirmed_at:'2026-12-01T00:00:00Z'};
const db={id:owner.id,email:'owner@example.invalid',role:'super_admin',companyId:'default',
 isActive:true,loginStatus:'active'};
const a=()=>({signedAppUser:{...owner},liveSupabaseUser:{...google},
 activeDbUser:{...db},verifiedGoogleAt:now-1500,nowMs:now,env});
test('server-side owner mail recipient bound to app JWT, provider and active database',()=>{
 const result=bind(a());
 assert.equal(result.verifiedOwnerEmail,owner.email);
 assert.equal(result.emailMatchedAcrossJwtProviderAndDatabase,true);
 assert.equal(result.independentlyAuthenticatedByThisModule,false);
 assert.equal(result.emailSent,false);
 assert.equal(result.otpIssueReserved,false);
 assert.equal(result.ownerApprovalRecorded,false);
 assert.equal(result.grantsClaim,false);
});
test('duplicate-equivalent identity and browser-controlled email cannot redirect recipient',()=>{
 for(const email of ['attacker@example.invalid',' OWNER@example.invalid ','owner@example.invalid\nBcc:x']){
  const candidate=a();candidate.activeDbUser.email=email;
  assert.throws(()=>bind(candidate),/B00106_/);
 }
 const other=a();other.liveSupabaseUser.email='attacker@example.invalid';
 assert.throws(()=>bind(other),/SUPABASE_UID_OR_EMAIL_MISMATCH/);
});
test('stale Google claims, wrong company, inactive owner and different ID denied',()=>{
 for(const change of [{role:'employee'},{isActive:false},{companyId:'other'},{id:'attacker'}]){
  const candidate=a();Object.assign(candidate.activeDbUser,change);
  assert.throws(()=>bind(candidate),/B00106_V2_OWNER_LIVE_IDENTITY_/);
 }
 const stale=a();stale.signedAppUser.authVerifiedAt=now-1e6;
 assert.throws(()=>bind(stale),/FRESH_SIGNED_APP_SESSION_REQUIRED/);
});
test('existing auth route derives recipient from trusted matching database after getUser',()=>{
 const src=readFileSync(new URL('../routes/auth.ts',import.meta.url),'utf8');
 const start=src.indexOf('router.post("/auth/gpt02/operator-identity-preflight"');
 const end=src.indexOf('router.post("/auth/logout"',start);
 assert.ok(start>0&&end>start);
 const route=src.slice(start,end);
 assert.ok(route.indexOf('supabase.auth.getUser(accessToken)')>=0);
 assert.ok(route.indexOf('readB00106CanonicalCurrentOwner(')>=0);
 assert.ok(route.indexOf('inspectB00106V2LiveOwnerIdentity(') <
  route.indexOf('bindB00106OwnerMailRecipient('));
 assert.ok(route.indexOf('supabase.auth.getUser(accessToken)') <
  route.indexOf('bindB00106OwnerMailRecipient('));
 assert.match(route,/ownerEmailMatchedToCurrentDbProfile: true/);
 assert.match(route,/smtpSendingEnabled: false/);
 for(const forbidden of ['createB00106OwnerMailPort(','deliverOtp(','reserveIssueOnce(','db.insert(',
  'issueB00106SingleOwnerOtp('])
  assert.equal(route.includes(forbidden),false);
});
