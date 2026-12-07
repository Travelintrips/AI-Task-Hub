import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectB00106CanonicalGlobalOwner as select}
 from '../../artifacts/api-server/src/lib/google-dev-profile-match.ts';

const roles=['super_admin','company_admin','owner','supervisor','staff','vendor','customer'];
const id='owner-global-profile-01';
const email='owner@example.invalid';
const global={id,email,companyId:null,role:'super_admin',
 isActive:true,loginStatus:'active'};
const tenant={...global,id:'tenant-profile-02',companyId:2};
const metadata={provider:'google',ai_task_user_id:id,
 ai_task_role:'super_admin',ai_task_company_id:'@NULL@'};
const signed={id,email,companyId:null,role:'super_admin'};
const args=()=>({
 matchingProfiles:[tenant,global],pinnedProfiles:[global],
 providerAppMetadata:metadata,signedAppUser:signed,
 verifiedGoogleEmail:email,allowedRoles:roles,
});

test('pinned authenticated global Owner resolves even when normalized email duplicates',()=>{
 assert.deepEqual(select(args()),global);
 assert.equal(select({...args(),matchingProfiles:[global,tenant]})?.id,id);
});
test('duplicate email without complete Auth Admin pin must fail closed',()=>{
 for(const providerAppMetadata of [
  {provider:'google'},undefined,
  {provider:'google',ai_task_user_id:id},
  {provider:'google',ai_task_user_id:id,ai_task_role:'super_admin'},
  {provider:'google',ai_task_user_id:id,ai_task_role:'super_admin',
    ai_task_company_id:'default'},
 ]){
  assert.equal(select({...args(),providerAppMetadata}),null);
 }
});
test('never select first duplicated profile or accept a missing/ambiguous pinned row',()=>{
 assert.equal(select({...args(),pinnedProfiles:undefined}),null);
 assert.equal(select({...args(),pinnedProfiles:[]}),null);
 assert.equal(select({...args(),pinnedProfiles:[global,tenant]}),null);
 assert.equal(select({...args(),pinnedProfiles:[tenant]}),null);
});
test('do not borrow a pinned Google identity with a different signed Owner JWT',()=>{
 for(const signedAppUser of [
  {...signed,id:'other-profile'}, {...signed,email:'other@example.invalid'},
  {...signed,role:'staff'}, {...signed,companyId:2},
  {...signed,companyId:'default'},{...signed,companyId:0},null
 ]){
  assert.equal(select({...args(),signedAppUser}),null);
 }
});
test('current database row stays authoritative for role, status, email and company',()=>{
 for(const candidate of [
  {...global,isActive:false}, {...global,loginStatus:'suspended'},
  {...global,role:'staff'}, {...global,companyId:2},
  {...global,id:'attacker'}, {...global,email:'another@example.invalid'},
  {...global,email:' OWNER@EXAMPLE.INVALID '}
 ]){
  assert.equal(select({...args(),pinnedProfiles:[candidate]}),null);
 }
});
test('pin must bind exact DB company; no numeric tenant to global promotion',()=>{
 for(const providerAppMetadata of [
  {...metadata,ai_task_company_id:'2'},
  {...metadata,ai_task_user_id:tenant.id},
  {...metadata,ai_task_role:'owner'},
 ]){
  assert.equal(select({...args(),providerAppMetadata}),null);
 }
});
test('unique unpinned profile preserves existing Google login only for matching global Owner',()=>{
 const plain={...args(),matchingProfiles:[global],pinnedProfiles:undefined,
  providerAppMetadata:{provider:'google'}};
 assert.deepEqual(select(plain),global);
 assert.equal(select({...plain,matchingProfiles:[tenant]}),null);
 assert.equal(select({...plain,signedAppUser:{...signed,id:'other'}}),null);
});
test('same email must be provider-authenticated and normalized, not browser supplied',()=>{
 for(const verifiedGoogleEmail of [
  'Owner@Example.invalid',' owner@example.invalid ','attacker@example.invalid','',
 ]){
  assert.equal(select({...args(),verifiedGoogleEmail}),null);
 }
});
test('existing Supabase getUser remains the prerequisite in BOTH Owner paths',()=>{
 const src=readFileSync(
  new URL('../../artifacts/api-server/src/routes/auth.ts',import.meta.url),'utf8');
 const read=src.indexOf('async function readB00106CanonicalCurrentOwner(');
 const preflight=src.indexOf('router.post("/auth/gpt02/operator-identity-preflight"');
 const issuer=src.indexOf('async function verifyB00106HttpOwner(');
 const status=src.indexOf('router.get("/auth/gpt02/b00106-owner-otp/status"');
 assert.ok(read>0&&preflight>read&&issuer>preflight&&status>issuer);
 const resolver=src.slice(read,preflight);
 assert.match(resolver,/trustedGoogleDevProfilePin\(providerAppMetadata, USER_ROLES\)/);
 assert.match(resolver,/matchingProfiles.length > 1 && pin !== "absent"/);
 assert.match(resolver,/\$\{usersTable\.id\}::text = \$\{pin\.id\}/);
 assert.match(resolver,/selectB00106CanonicalGlobalOwner\(/);
 for(const route of [src.slice(preflight,issuer),src.slice(issuer,status)]){
  assert.match(route,/supabase.auth.getUser\(/);
  assert.match(route,/readB00106CanonicalCurrentOwner\(/);
  assert.ok(route.indexOf('supabase.auth.getUser(') <
            route.indexOf('readB00106CanonicalCurrentOwner('));
  assert.match(route,/inspectB00106V2LiveOwnerIdentity\(/);
  assert.match(route,/bindB00106OwnerMailRecipient\(/);
  assert.ok(route.indexOf('readB00106CanonicalCurrentOwner(') <
            route.indexOf('bindB00106OwnerMailRecipient('));
  assert.doesNotMatch(route,/authUser\.user_metadata\.ai_task_user_id|WHERE.*first_email/);
 }
});
test('GLOBAL null company permitted only for Super Admin; numeric tenant denied in UI and CSRF',()=>{
 const page=readFileSync(new URL(
  '../../artifacts/ai-task-center/src/pages/b00106-owner-otp.tsx',import.meta.url),'utf8');
 const status=readFileSync(new URL(
  '../../artifacts/api-server/src/lib/b00106-owner-otp-status.mjs',import.meta.url),'utf8');
 const csrf=readFileSync(new URL(
  '../../artifacts/api-server/src/lib/b00106-owner-http-guard.mjs',import.meta.url),'utf8');
 assert.match(page,/user\.companyId === "default" \|\| user\.companyId === null/);
 assert.match(status,/req\.user\.companyId!==null/);
 assert.match(csrf,/appUser\.companyId!==null/);
 assert.doesNotMatch(page,/companyId === 2/);
});
