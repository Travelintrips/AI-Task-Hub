import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectB00106V2LiveOwnerIdentity as inspect} from './b00106-postnative-v2-live-owner-identity.mjs';

const now=1_800_000_000_000;
const env={NODE_ENV:'development',APP_ENV:'development',
 SESSION_SECRET:'synthetic-owner-session-signing-secret-32-bytes-no-real-keys'};
const uid='12345678-1234-4234-8234-123456789abc';
const user={id:'cst-dev-one-owner',email:'owner@example.invalid',role:'super_admin',
 companyId:'default',authSource:'supabase_google_identity',authSupabaseId:uid,
 authVerifiedAt:now-5000};
const live={id:uid,email:' OWNER@EXAMPLE.INVALID ',email_confirmed_at:'2026-01-01T00:00:00Z'};
const db={id:user.id,email:user.email,role:'super_admin',companyId:'default',
 isActive:true,loginStatus:'active'};
const args=()=>({signedAppUser:{...user},liveSupabaseUser:{...live},
 activeDbUser:{...db},verifiedGoogleAt:now-6000,nowMs:now,env});

test('unique verified live Owner fields match but never issue consent or claim',()=>{
 const r=inspect(args());
 assert.equal(r.signedAppJwtClaimsMatched,true);
 assert.equal(r.currentDbOwnerFieldsMatched,true);
 assert.equal(r.recentGoogleOAuthEventMatched,true);
 assert.equal(r.providerResponseAuthenticatedByThisModule,false);
 assert.equal(r.ownerSessionAuthenticated,false);
 assert.equal(r.consentRecorded,false);
 assert.equal(r.signerInvoked,false);
 assert.equal(r.writesPerformed,0);
 for(const key of ['grantsClaim','grantLease','grantsExecution','grantsResult','grantsAck'])
  assert.equal(r[key],false);
 assert.match(r.releaseDecision,/^NO_GO_/);
});
test('stale or non-Google app JWT, wrong role, tenant and missing custody rejected',()=>{
 for(const candidate of [
   {authSource:undefined},{authSource:'email_only'},
   {role:'owner'},{companyId:'other'},
   {authVerifiedAt:now-600001},{authVerifiedAt:now+30001},
 ]){
  const a=args();Object.assign(a.signedAppUser,candidate);
  assert.throws(()=>inspect(a),/B00106_V2_OWNER_LIVE_IDENTITY_/);
 }
 const a=args();a.env={...env,SESSION_SECRET:'short'};
 assert.throws(()=>inspect(a),/FRESH_SIGNED_APP_SESSION_REQUIRED/);
});
test('other Supabase identity cannot borrow app JWT even with matching email',()=>{
 for(const fields of [{id:'aaaaaaaa-1234-4234-8234-123456789abc'},
   {email:'other@example.invalid'},{email_confirmed_at:null},{id:null}]){
  const a=args();Object.assign(a.liveSupabaseUser,fields);
  assert.throws(()=>inspect(a),/SUPABASE_UID_OR_EMAIL_MISMATCH/);
 }
});
test('malformed, expired, future or different Google OAuth event cannot consent',()=>{
 for(const proof of [undefined,null,'1800000000000',0,now-600001,now+30001,
  now-200000,now-1_000_000,NaN]){
  const a=args();a.verifiedGoogleAt=proof;
  assert.throws(()=>inspect(a),/FRESH_GOOGLE_OAUTH_EVENT_MISMATCH/);
 }
});
test('database role or activation changes cannot ride an old JWT',()=>{
 for(const fields of [{id:'another-owner'}, {role:'company_admin'},
   {isActive:false},{loginStatus:'disabled'},{companyId:'tenant-b'},
   {email:'attacker@example.invalid'}]){
  const a=args();Object.assign(a.activeDbUser,fields);
  assert.throws(()=>inspect(a),/CURRENT_OWNER_DATABASE_PROFILE_MISMATCH/);
 }
});
test('missing current active database row is always denied',()=>{
 for(const value of [undefined,null]){
  const a=args();a.activeDbUser=value;
  assert.throws(()=>inspect(a),/CURRENT_OWNER_DATABASE_PROFILE_MISMATCH/);
 }
});
test('incompatible env is never authorized, even with matching provider fields',()=>{
 for(const updates of [{NODE_ENV:'production'},{APP_ENV:'production'},
  {NODE_ENV:'test'}]){
  const a=args();a.env={...env,...updates};
  assert.throws(()=>inspect(a),/FRESH_SIGNED_APP_SESSION_REQUIRED/);
 }
});
test('existing preflight route authenticates both credentials and checks duplicate current profiles',()=>{
 const src=readFileSync(new URL('../routes/auth.ts',import.meta.url),'utf8');
 const start=src.indexOf('router.post("/auth/gpt02/operator-identity-preflight"');
 const end=src.indexOf('// ─── POST /auth/logout',start);
 assert.ok(start>=0&&end>start);
 const route=src.slice(start,end);
 assert.match(route,/hasRecentVerifiedGpt02DevGoogleOperator\(req.user\)/);
 assert.match(route,/supabase.auth.getUser\(accessToken\)/);
 assert.match(route,/readB00106CanonicalCurrentOwner\(/);
 assert.match(src,/lower\(btrim/);
 assert.match(route,/recentGoogleOAuthEvidenceAt\(/);
 assert.match(route,/inspectB00106V2LiveOwnerIdentity\(/);
 assert.ok(route.indexOf('supabase.auth.getUser(accessToken)') <
  route.indexOf('inspectB00106V2LiveOwnerIdentity('));
 assert.match(route,/operatorApprovalRecorded: false/);
 assert.match(route,/commandBoundConsentVerified: false/);
 for(const blocked of ['db.insert(', 'db.update(', 'signToken(', 'postnativeClaimIntent('])
  assert.equal(route.includes(blocked),false);
});

test('single-Owner readiness remains read-only after independent Google validation',()=>{
 const src=readFileSync(new URL('../routes/auth.ts',import.meta.url),'utf8');
 const start=src.indexOf('router.post("/auth/gpt02/operator-identity-preflight"');
 const end=src.indexOf('router.post("/auth/logout"',start);
 assert.ok(start>=0&&end>start);
 const route=src.slice(start,end);
 const provider=route.indexOf('supabase.auth.getUser(accessToken)');
 const activeOwner=route.indexOf('readB00106CanonicalCurrentOwner(');
 const readiness=route.indexOf('b00106SingleOwner: {');
 assert.ok(provider>=0&&activeOwner>provider&&readiness>activeOwner);
 const payload=route.slice(readiness,route.indexOf('},',readiness)+2);
 assert.match(payload,/providerAndActiveOwnerMatched: true/);
 for(const field of ['openclawReviewProvenanceAuthenticated','purposeSpecificOtpVerified',
  'durableOtpAttemptVerified','approvalEventRecorded','grantsClaim','grantsAck'])
  assert.match(payload,new RegExp(field+': false'));
 assert.match(payload,/NO_GO_B00106_SINGLE_OWNER_CONSENT_NOT_BOUND/);
 for(const prohibited of ['reserveIssueOnce(','reserveAttemptOnce(','deliverOtp(',
  'db.insert(','db.update(','postnativeClaimIntent('])
  assert.equal(route.includes(prohibited),false);
});
