import test from 'node:test';
import assert from 'node:assert/strict';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {B00106_ISSUER_READINESS_SQL as READY_SQL} from './b00106-issuer-direct-readiness.mjs';
import {reserveB00106OwnerOtpIssueOnce as reserve,
 makeB00106OwnerIssueReservationPort as makePort,
 B00106_OWNER_ISSUE_INSERT_SQL as SQL} from './b00106-owner-otp-issue-db.mjs';
process.env.NODE_ENV='test';
const actor='ai_task_b00106_v2_owner_issuer_dev';
const testTls={mode:'DIRECT',clientTlsAuthenticated:true};
const at='2030-01-01T00:00:00.000Z';
const details=()=>({bridgeJobId:B006_RECLAIM_BRIDGE,
 ownerIdSha256:'a'.repeat(64),ownerSessionSha256:'b'.repeat(64),
 reviewDigestSha256:'c'.repeat(64),ticketId:'d'.repeat(64),
 nonceSha256:'e'.repeat(64),expiresAt:at});
const readyRow=()=>({actor,login:actor,can_login:true,unprivileged:true,
 tls_active:true,tls_version:'TLSv1.3',rls_enabled:true,force_rls:true,
 can_insert:true,can_select:false,can_update:false,can_delete:false,
 insert_policy_count:1});
const client=(count=1)=>({__b00106TestTlsProof:testTls,query:async(sql,args)=>{
 if(sql===READY_SQL)return {rowCount:1,rows:[readyRow()]};
 assert.equal(sql,SQL);
 assert.deepEqual(args,[B006_RECLAIM_BRIDGE,
  'a'.repeat(64),'b'.repeat(64),'c'.repeat(64),'d'.repeat(64),'e'.repeat(64),at]);
 return {command:'INSERT',rowCount:count};
}});
test('one parameterized atomic insert only; no mutation or grants',()=>{
 assert.match(SQL,/^INSERT INTO ai_task_bridge\.b00106_owner_otp_issue_reservations/);
 assert.match(SQL,/ON CONFLICT DO NOTHING$/);
 assert.doesNotMatch(SQL,/DELETE|UPDATE|RETURNING|SET ROLE|CREATE/);
});
test('authenticated synthetic direct issuer accepts one source precheck, never claim',async()=>{
 const r=await reserve({client:client(),details:details()});
 assert.equal(r.accepted,true);assert.equal(r.rowCount,1);
 assert.equal(r.emailSent,false);assert.equal(r.ownerApprovalRecorded,false);
 assert.equal(r.grantsClaim,false);assert.match(r.releaseDecision,/^NO_GO_/);
});
test('second issuance with same job is rejected and cannot retry by replacing ticket',async()=>{
 const r=await reserve({client:client(0),details:details()});
 assert.equal(r.accepted,false);assert.equal(r.rowCount,0);
});
test('privileged SET ROLE or runtime principal cannot impersonate direct issuer',async()=>{
 for(const pair of [{actor,login:'postgres'},{actor:'postgres',login:'postgres'},
  {actor:'aicore_dev_runtime',login:'aicore_dev_runtime'}]){
  let write=false;
  await assert.rejects(reserve({details:details(),client:{__b00106TestTlsProof:testTls,query:async sql=>{
   if(sql===READY_SQL)return {rowCount:1,rows:[{...readyRow(),...pair}]};
   write=true;return {command:'INSERT',rowCount:1};
  }}}),/DIRECT_ISSUER_LOGIN_TLS_RLS_REQUIRED/);
  assert.equal(write,false);
 }
});
test('wrong job, missing or extra fields, invalid digest and timestamp refuse before SQL',async()=>{
 for(const fields of [
  {...details(),bridgeJobId:'00000000-0000-4000-8000-000000000000'},
  {...details(),extra:'bad'},
  {...details(),reviewDigestSha256:'a'},
  {...details(),expiresAt:'tomorrow'},
  null
 ]){
  let queried=false;
  await assert.rejects(reserve({details:fields,client:{query:async()=>{queried=true}}}),
   /EXACT_SCOPED_DIGEST_VALUES_REQUIRED/);
  assert.equal(queried,false);
 }
});
test('no connection, SQL errors or forged rowcount fail closed',async()=>{
 await assert.rejects(reserve({details:details()}),/AUTHENTICATED_CLIENT_REQUIRED/);
 await assert.rejects(reserve({details:details(),client:{__b00106TestTlsProof:testTls,query:async()=>{throw Error('NOLOGIN')}}}),
  /POSTGRES_READINESS_UNAVAILABLE/);
 const c=client();
 const original=c.query;c.query=async(sql,args)=>sql===READY_SQL?
 original(sql,args):{command:'UPDATE',rowCount:1};
 await assert.rejects(reserve({details:details(),client:c}),/UNTRUSTED_INSERT_RESULT/);
});

test('exact OTP issue callback is mapped to digest-only PostgreSQL values',async()=>{
 const clock=1800000000000,session='b'.repeat(64),review='c'.repeat(64);
 let params;
 const client={__b00106TestTlsProof:testTls,query:async(sql,values)=>{
  if(sql===READY_SQL)return {rowCount:1,rows:[readyRow()]};
  params=values;return {command:'INSERT',rowCount:1};
 }};
 const port=makePort({client,nowMs:clock});
 const r=await port({bridgeJobId:B006_RECLAIM_BRIDGE,ownerId:'cst-owner',
  reviewDigestSha256:review,ownerSessionSha256:session,
  ticketId:'1'.repeat(32),nonceSha256:'e'.repeat(64),expiresAt:clock+60000});
 assert.equal(r.accepted,true);
 assert.equal(params[0],B006_RECLAIM_BRIDGE);
 assert.equal(params[1].length,64);
 assert.equal(params[2],session);
 assert.equal(params[3],review);
 assert.equal(params[4].length,64);
 assert.equal(params[5],'e'.repeat(64));
 assert.equal(params[6],new Date(clock+60000).toISOString());
 assert.equal(params.includes('cst-owner'),false);
 assert.equal(params.includes('1'.repeat(32)),false);
 assert.equal(r.emailSent,false);
 assert.equal(r.grantsClaim,false);
});
test('OTP issue port rejects expired, out-of-scope and extra fields before SQL',async()=>{
 const nowMs=1800000000000;let called=0;
 const port=makePort({nowMs,client:{query:async()=>{called++}}});
 const valid={bridgeJobId:B006_RECLAIM_BRIDGE,ownerId:'cst-owner',
  reviewDigestSha256:'c'.repeat(64),ownerSessionSha256:'b'.repeat(64),
  ticketId:'1'.repeat(32),nonceSha256:'e'.repeat(64),expiresAt:nowMs+60000};
 for(const extra of [{expiresAt:nowMs-1},{expiresAt:nowMs+300001},
  {ownerId:' '},{ticketId:'short'},{extra:true},
  {bridgeJobId:'00000000-0000-4000-8000-000000000000'}]){
  await assert.rejects(port({...valid,...extra}),/EXACT_OTP_ISSUE_PORT_RECORD_REQUIRED/);
 }
 assert.equal(called,0);
});
