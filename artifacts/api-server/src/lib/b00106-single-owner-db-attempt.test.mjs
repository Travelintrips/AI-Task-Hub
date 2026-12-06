import test from 'node:test';
import assert from 'node:assert/strict';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {B00106_ISSUER_READINESS_SQL} from './b00106-issuer-direct-readiness.mjs';
process.env.NODE_ENV='test';
const TEST_PROOF={mode:'DIRECT',clientTlsAuthenticated:true};
const READY_SQL=B00106_ISSUER_READINESS_SQL.replace('ai_task_bridge.b00106_owner_otp_issue_reservations','ai_task_bridge.v2_owner_nonce_intents');
const ready=()=>({actor:'ai_task_b00106_v2_owner_issuer_dev',login:'ai_task_b00106_v2_owner_issuer_dev',can_login:true,unprivileged:true,tls_active:true,tls_version:'TLSv1.3',rls_enabled:true,force_rls:true,can_insert:true,can_select:false,can_update:false,can_delete:false,insert_policy_count:1});
import {reserveB00106OwnerAttemptOnce as reserve,
 verifyB00106AttemptRecord,B00106_OWNER_ATTEMPT_SQL} from './b00106-single-owner-db-attempt.mjs';
const actor='ai_task_b00106_v2_owner_issuer_dev';
const record=()=>({job_id:B006_RECLAIM_BRIDGE,
 nonce_sha256:'a'.repeat(64),otp_subject_sha256:'b'.repeat(64),
 explicit_consent_sha256:'c'.repeat(64),ticket_jti_sha256:'d'.repeat(64)});
const client=()=>({__b00106TestTlsProof:TEST_PROOF,query:async(sql,args)=>{
 if(sql===READY_SQL)return {rowCount:1,rows:[ready()]};
 if(sql===B00106_OWNER_ATTEMPT_SQL){
  assert.deepEqual(args,[B006_RECLAIM_BRIDGE,'a'.repeat(64),
   'b'.repeat(64),'c'.repeat(64),'d'.repeat(64)]);
  return {command:'INSERT',rowCount:1};
 }
 throw Error('UNEXPECTED_QUERY');
}});
test('exact existing five-column INSERT is one atomic statement, not UPDATE/DELETE',()=>{
 assert.match(B00106_OWNER_ATTEMPT_SQL,/^INSERT INTO ai_task_bridge\.v2_owner_nonce_intents/);
 assert.match(B00106_OWNER_ATTEMPT_SQL,/ON CONFLICT DO NOTHING$/);
 assert.doesNotMatch(B00106_OWNER_ATTEMPT_SQL,/RETURNING|DELETE|UPDATE|SET ROLE|CREATE /);
 assert.deepEqual(verifyB00106AttemptRecord(record()).length,5);
});
test('synthetic dedicated DB identity allows only a source precheck',async()=>{
 const r=await reserve({client:client(),record:record()});
 assert.equal(r.accepted,true);
 assert.equal(r.rowCount,1);
 assert.equal(r.issuerSessionIndependentlyAttested,false);
 assert.equal(r.ownerApprovalRecorded,false);
 assert.equal(r.grantsClaim,false);
});
test('duplicate reports rejected without granting approval',async()=>{
 const c=client();
 const original=c.query;c.query=async(sql,params)=>{
  const r=await original(sql,params);
  return sql===B00106_OWNER_ATTEMPT_SQL?{command:'INSERT',rowCount:0}:r;
 };
 const result=await reserve({client:c,record:record()});
 assert.equal(result.accepted,false);assert.equal(result.rowCount,0);
});
test('no privilege elevation or role substitution allowed',async()=>{
 for(const pair of [{actor:'postgres',login:'postgres'},
  {actor,login:'postgres'},{actor:'aicore_dev_runtime',login:'aicore_dev_runtime'}]){
  const c={__b00106TestTlsProof:TEST_PROOF,query:async()=>({rowCount:1,rows:[{...ready(),...pair}]})};
  await assert.rejects(reserve({client:c,record:record()}),/DEDICATED_ISSUER_TLS_RLS_REQUIRED/);
 }
});
test('wrong job, extra field and malformed digest rejected before SQL',async()=>{
 let called=false;
 for(const altered of [{...record(),job_id:'00000000-0000-4000-8000-000000000000'},
  {...record(),extra:true},{...record(),nonce_sha256:'short'},null]){
  const c={query:async()=>{called=true}};
  await assert.rejects(reserve({client:c,record:altered}),/EXACT_DEV_RECORD_REQUIRED/);
 }
 assert.equal(called,false);
});
test('SQL error, untrusted result and missing client always fail closed',async()=>{
 await assert.rejects(reserve({record:record()}),/AUTHENTICATED_CLIENT_REQUIRED/);
 const c=client();c.query=async()=>{throw Error('NOLOGIN')};
 await assert.rejects(reserve({client:c,record:record()}),/POSTGRES_READINESS_UNAVAILABLE/);
 const c2=client();const orig=c2.query;
 c2.query=async(sql,params)=>sql===B00106_OWNER_ATTEMPT_SQL?
 {command:'UPDATE',rowCount:1}:orig(sql,params);
 await assert.rejects(reserve({client:c2,record:record()}),/UNTRUSTED_INSERT_RESULT/);
});
test('database result alone never becomes release authorization',async()=>{
 const r=await reserve({client:client(),record:record()});
 assert.match(r.releaseDecision,/^NO_GO_/);
 assert.equal(r.issuerIdentityReportedByClient,true);
 assert.equal(r.issuerSessionIndependentlyAttested,false);
});
