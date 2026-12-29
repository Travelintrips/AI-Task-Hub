import test from 'node:test';
import assert from 'node:assert/strict';
import {B00106_RATE_READINESS_SQL as SQL,
 inspectB00106RateWriterConnection as check} from './b00106-owner-otp-rate-readiness.mjs';
import {makeB00106HttpRateReservationPort as makePort,
 B00106_HTTP_RATE_SQL} from './b00106-owner-otp-http-rate-db.mjs';
process.env.NODE_ENV='test';
const role='ai_task_b00106_owner_rate_dev';
const good=()=>({
 actor:role,login:role,can_login:true,unprivileged:true,
 tls_active:true,tls_version:'TLSv1.3',rls_enabled:true,force_rls:true,
 broad_insert:false,broad_select:false,broad_update:false,
 can_delete:false,can_truncate:false,can_trigger:false,can_create:false,
 insert_owner:true,insert_phase:true,insert_bucket:true,insert_counter:true,
 read_counter:true,update_counter:true,update_owner:false,
 update_phase:false,update_bucket:false,read_owner:true,
 read_phase:true,read_bucket:true,insert_policies:1,select_policies:1,
 update_policies:1,unexpected_policies:0
});
const client=(row=good(),mode='DIRECT')=>({
 __b00106RateTestTlsProof:{mode,clientTlsAuthenticated:true},
 query:async(sql)=>{
  assert.equal(sql,SQL);
  return {rowCount:1,rows:[row]};
 }
});
test('server verifies exact dedicated role/TLS/policies using SELECT only',async()=>{
 assert.match(SQL,/^SELECT /);
 assert.match(SQL,/current_user AS actor, session_user AS login/);
 assert.match(SQL,/pg_stat_ssl/);
 assert.doesNotMatch(SQL,/\b(?:INSERT INTO|UPDATE |DELETE FROM|CREATE ROLE|SET ROLE)\b/i);
 const result=await check({client:client()});
 assert.equal(result.eligibleForRateWrite,true);
 assert.equal(result.ownerApprovalRecorded,false);
 assert.equal(result.grantsClaim,false);
 assert.equal(result.grantsAck,false);
 assert.equal(result.releaseDecision,'NO_GO');
});
test('NOLOGIN, SET ROLE, broad privilege, RLS bypass and extra policy fail closed',async()=>{
 for(const changed of [
  {actor:'postgres'},{login:'postgres'},{can_login:false},{unprivileged:false},
  {rls_enabled:false},{force_rls:false},{broad_insert:true},{broad_select:true},
  {broad_update:true},{can_delete:true},{can_truncate:true},{can_trigger:true},
  {can_create:true},{insert_owner:false},{insert_phase:false},
  {insert_bucket:false},{insert_counter:false},{read_counter:false},
  {update_counter:false},{update_owner:true},{update_phase:true},
  {update_bucket:true},{read_owner:false},{read_phase:false},{read_bucket:false},
  {insert_policies:0},{select_policies:0},{update_policies:2},
  {unexpected_policies:1}
 ]){
  const result=await check({client:client({...good(),...changed})});
  assert.equal(result.eligibleForRateWrite,false,JSON.stringify(changed));
 }
});
test('TLS hop checks differ for direct and Supavisor session',async()=>{
 assert.equal((await check({client:client({...good(),tls_active:false,tls_version:null},
   'SUPAVISOR_SESSION')})).eligibleForRateWrite,true);
 assert.equal((await check({client:client({...good(),tls_active:false,tls_version:null})}))
   .eligibleForRateWrite,false);
 await assert.rejects(check({client:{query:async()=>({rowCount:1,rows:[good()]})}}),
  /DEDICATED_DEV_ENDPOINT_REQUIRED/);
});
test('missing role, altered SQL results and untrusted rows never pass',async()=>{
 await assert.rejects(check({}),/DEDICATED_CLIENT_REQUIRED/);
 await assert.rejects(check({client:{__b00106RateTestTlsProof:{mode:'DIRECT',clientTlsAuthenticated:true},
   query:async()=>({rowCount:0,rows:[]})}}),/UNVERIFIED_DATABASE_ROLE/);
 await assert.rejects(check({client:client({...good(),extra:'x'})}),/UNEXPECTED_DATABASE_PROOF/);
});
test('composed port uses the built-in database proof and always closes',async()=>{
 let ended=0,called=0;
 const port=makePort({withRateWriter:async()=>({
  __b00106RateTestTlsProof:{mode:'DIRECT',clientTlsAuthenticated:true},
  query:async(sql)=>{
   if(sql===SQL)return {rowCount:1,rows:[good()]};
   assert.equal(sql,B00106_HTTP_RATE_SQL);called++;
   return {command:'INSERT',rowCount:1,rows:[{attempt_count:1}]};
  },
  end:async()=>{ended++}
 })});
 assert.equal(await port({phase:'issue',ownerId:'7',sessionToken:'s'.repeat(70),
  nowMs:1800000000000}),true);
 assert.equal(called,1);assert.equal(ended,1);
});
