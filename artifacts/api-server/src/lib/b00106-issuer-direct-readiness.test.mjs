import test from 'node:test';
import assert from 'node:assert/strict';
import {B00106_ISSUER_READINESS_SQL as SQL,
 inspectB00106IssuerDirectConnection as check} from './b00106-issuer-direct-readiness.mjs';
process.env.NODE_ENV='test';
const role='ai_task_b00106_v2_owner_issuer_dev';
const proof=(mode='DIRECT')=>({mode,clientTlsAuthenticated:true});
const row=()=>({actor:role,login:role,can_login:true,
 unprivileged:true,tls_active:true,tls_version:'TLSv1.3',
 rls_enabled:true,force_rls:true,can_insert:true,can_select:false,
 can_update:false,can_delete:false,insert_policy_count:1});
const client=(r=row(),mode='DIRECT')=>({__b00106TestTlsProof:proof(mode),query:async q=>{
 assert.equal(q,SQL);
 return {rowCount:1,rows:[r]};
}});
test('readiness is single SELECT using authenticated SQL functions, no writes',()=>{
 assert.match(SQL,/^SELECT /);
 assert.match(SQL,/current_user AS actor, session_user AS login/);
 assert.match(SQL,/pg_stat_ssl/);
 assert.match(SQL,/pg_backend_pid\(\)/);
 assert.match(SQL,/has_table_privilege/);
 assert.doesNotMatch(SQL,/\b(?:INSERT INTO|UPDATE |DELETE FROM|SET ROLE|CREATE ROLE)\b/i);
});
test('synthetic authorized DB identity remains NO_GO for OTP and claim',async()=>{
 const proof=await check({client:client()});
 assert.equal(proof.eligibleForSeparateAuthenticatedWriter,true);
 assert.equal(proof.tlsCaPinAuthenticatedByThisModule,false);
 assert.equal(proof.issueOtpAuthorized,false);
 assert.equal(proof.ownerApprovalRecorded,false);
 assert.equal(proof.grantsClaim,false);
 assert.match(proof.releaseDecision,/^NO_GO_/);
});
test('real-world NOLOGIN result is blocked even if all other fields look ready',async()=>{
 const proof=await check({client:client({...row(),can_login:false})});
 assert.equal(proof.eligibleForSeparateAuthenticatedWriter,false);
 assert.equal(proof.releaseDecision,'NO_GO_DIRECT_ISSUER_LOGIN_TLS_RLS_NOT_READY');
});
test('deny privilege escalation, SET ROLE, missing TLS, RLS or insert policy',async()=>{
 const failures=[
  {actor:'postgres',login:'postgres'},{login:'postgres'},
  {unprivileged:false},{tls_active:false},{tls_version:'SSLv3'},
  {rls_enabled:false},{force_rls:false},{can_insert:false},
  {can_select:true},{can_update:true},{can_delete:true},
  {insert_policy_count:0},{insert_policy_count:2}
 ];
 for(const changed of failures){
  const result=await check({client:client({...row(),...changed})});
  assert.equal(result.eligibleForSeparateAuthenticatedWriter,false,
   JSON.stringify(changed));
  assert.equal(result.grantsClaim,false);
 }
});
test('injected answers and missing client do not authenticate privileges',async()=>{
 await assert.rejects(check({}),/DEDICATED_CLIENT_REQUIRED/);
 await assert.rejects(check({client:{__b00106TestTlsProof:proof(),query:async()=>{throw Error('TLS failure')}}}),
  /POSTGRES_READINESS_UNAVAILABLE/);
 await assert.rejects(check({client:{__b00106TestTlsProof:proof(),query:async()=>({rowCount:0,rows:[]})}}),
  /ROLE_OR_TABLE_NOT_FOUND/);
 const fake={...row(),secret:'unexpected'};
 await assert.rejects(check({client:client(fake)}),/UNEXPECTED_READINESS_RESULT/);
});

test('Supavisor backend SSL=false is distinct from authenticated client TLS',async()=>{
 const status=await check({client:client({...row(),tls_active:false,tls_version:null},
  'SUPAVISOR_SESSION')});
 assert.equal(status.eligibleForSeparateAuthenticatedWriter,true);
 assert.equal(status.poolerBackendTlsNotConfusedWithClientTls,true);
 assert.equal(status.clientTlsAuthenticated,true);
 assert.equal(status.grantsClaim,false);
 const direct=await check({client:client({...row(),tls_active:false,tls_version:null})});
 assert.equal(direct.eligibleForSeparateAuthenticatedWriter,false);
});
test('pooler backend SSL=false cannot bypass NOLOGIN or missing RLS policy',async()=>{
 for(const changed of [{can_login:false},{insert_policy_count:0},
  {can_insert:false},{login:'postgres'},{can_select:true}]){
  const result=await check({client:client({...row(),tls_active:false,
    tls_version:null,...changed},'SUPAVISOR_SESSION')});
  assert.equal(result.eligibleForSeparateAuthenticatedWriter,false);
 }
});
test('without verified TLS socket and without test proof all DB replies fail closed',async()=>{
 const c=client();
 delete c.__b00106TestTlsProof;
 await assert.rejects(check({client:c}),/VERIFIED_CLIENT_TLS_REQUIRED/);
});
