"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const src=readFileSync(require("node:path").join(__dirname,"../../artifacts/api-server/src/routes/auth.ts"),"utf8");
const start=src.indexOf('router.post("/auth/gpt02/operator-identity-preflight"');
const end=src.indexOf('// ─── POST /auth/logout',start);
const route=src.slice(start,end);
test("GPT02 identity preflight uses separate authenticated endpoint and fails closed outside DEV",()=>{
 assert.ok(start>0&&end>start);
 assert.match(route,/requireAuth/);
 assert.match(route,/isProduction \|\| !devPasswordlessLoginEnabled/);
 assert.match(route,/req\.user\?\.role !== "super_admin"/);
 assert.match(route,/Cache-Control", "no-store"/);
});
test("Google identity is checked independently and matched to active Super Admin account",()=>{
 assert.match(route,/supabase\.auth\.getUser\(accessToken\)/);
 assert.match(route,/googleUser\?\.email_confirmed_at/);
 assert.match(route,/hasGoogleIdentity/);
 // The invariant now lives in the reused DEV Google canonical-pin matcher,
 // after a separate current TEXT ID + verified-email database readback.
 const matcher=readFileSync(require("node:path").join(__dirname,
  "../../artifacts/api-server/src/lib/google-dev-profile-match.ts"),"utf8");
 const reader=src.slice(src.indexOf("async function readB00106CanonicalCurrentOwner("),start);
 assert.match(route,/readB00106CanonicalCurrentOwner\(/);
 assert.match(reader,/trustedGoogleDevProfilePin\(providerAppMetadata, USER_ROLES\)/);
 assert.match(reader,/\$\{usersTable\.id\}::text = \$\{pin\.id\}/);
 assert.match(reader,/selectB00106CanonicalGlobalOwner\(/);
 assert.match(matcher,/profile\.isActive === true/);
 assert.match(matcher,/profile\.loginStatus === "active"/);
 assert.match(matcher,/candidate\.role !== "super_admin"/);
 assert.match(matcher,/String\(candidate\.id\) !== String\(signedAppUser\.id\)/);
 assert.match(matcher,/candidate\.companyId !== signedAppUser\.companyId/);
 assert.match(route,/SUPER_ADMIN_ACCOUNT_MISMATCH/);
});
test("identity preflight cannot mutate, authorize issuer, or dispatch",()=>{
 assert.match(route,/operatorApprovalRecorded: false/);
 assert.match(route,/issuerPermitted: false, dispatchPermitted: false/);
 for(const forbidden of ["signToken(","db.insert(","db.update(","issueCommand(","resumeCommand(","dispatchCommand("])
  assert.equal(route.includes(forbidden),false,forbidden);
 assert.match(route,/SIGNED_COMMAND_BOUND_APPROVAL/);
 assert.match(route,/IMMUTABLE_NONCE/);
});
