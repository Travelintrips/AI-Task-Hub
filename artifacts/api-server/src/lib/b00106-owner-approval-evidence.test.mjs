import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {
 B00106_APPROVAL_INSERT_SQL as INSERT,
 B00106_APPROVAL_READ_SQL as READ,
 B00106_APPROVAL_ROLE_SQL as ROLE,
 B00106_ATTEMPT_READ_SQL as OTP_READ,
 B00106_ATTEMPT_READINESS_SQL as OTP_READY,
 insertB00106ApprovalEvidenceOnce as insert,
 readB00106ApprovalEvidence as read,
 inspectB00106ApprovalEvidenceWriterReady as writerReady,
 appendB00106ApprovalEvidenceWithReadbackOnce as appendAndRead,
 readB00106OwnerOtpAttemptEvidence as readOtpAttempt
} from './b00106-owner-approval-evidence.mjs';
process.env.NODE_ENV='test';
const writer='ai_task_b00106_owner_approval_writer_dev';
const reader='ai_task_b00106_owner_approval_reader_dev';
const evidence=()=>({
 job_id:B006_RECLAIM_BRIDGE,event_id:randomUUID(),
 owner_id_sha256:'1'.repeat(64),owner_session_sha256:'2'.repeat(64),
 review_sha256:'3'.repeat(64),source_sha256:'4'.repeat(64),
 command_sha256:'5'.repeat(64),otp_attempt_sha256:'6'.repeat(64)
});
const checkrow=(role)=>({actor:role,login:role,can_login:true,
 unprivileged:true,tls_active:true,tls_version:'TLSv1.3',
 rls_enabled:true,force_rls:true,can_insert:role===writer,
 can_select:role===reader,can_update:false,can_delete:false,
 can_truncate:false,can_create:false,insert_policy_count:1,
 select_policy_count:1,other_policy_count:0});
function ports(e){
 let row=null,writerCalls=0,readerCalls=0;
 function client(role,override={}){
  return {__b00106ApprovalSyntheticTls:true,
   query:async(sql,values)=>{
    if(sql===ROLE)return {rowCount:1,rows:[{...checkrow(role),...override}]};
    if(sql===INSERT){
     assert.equal(role,writer);writerCalls++;
     assert.equal(values.length,8);
     if(row!==null)return {command:'INSERT',rowCount:0,rows:[]};
     row=e;return {command:'INSERT',rowCount:1,rows:[]};
    }
    if(sql===READ){
     assert.equal(role,reader);readerCalls++;
     assert.deepEqual(values,[e.job_id,e.event_id]);
     return row?{rowCount:1,rows:[row]}:{rowCount:0,rows:[]};
    }
    throw Error('WRONG_SQL');
   }
  };
 }
 return {client,counts:()=>({writerCalls,readerCalls})};
}
test('append-only evidence is one event per job with independent exact readback',async()=>{
 const e=evidence(),p=ports(e);
 const first=await insert({client:p.client(writer),evidence:e});
 assert.equal(first.inserted,true);
 assert.equal(first.ownerApprovalRecorded,false);
 const second=await insert({client:p.client(writer),evidence:e});
 assert.equal(second.inserted,false);
 assert.equal(second.duplicate,true);
 const back=await read({client:p.client(reader),evidence:e});
 assert.equal(back.exactEventStored,true);
 assert.equal(back.ownerApprovalRecorded,false);
 for(const f of ['grantsClaim','grantsAck'])assert.equal(back[f],false);
 assert.deepEqual(p.counts(),{writerCalls:2,readerCalls:1});
});
test('different SQL roles, changed digests and extra fields fail closed',async()=>{
 const e=evidence(),p=ports(e);
 await assert.rejects(insert({client:p.client(reader),evidence:e}));
 await assert.rejects(read({client:p.client(writer),evidence:e}));
 await assert.rejects(insert({client:p.client(writer),evidence:{...e,job_id:randomUUID()}}));
 await assert.rejects(insert({client:p.client(writer),evidence:{...e,bogus:true}}));
 await assert.rejects(insert({client:p.client(writer),evidence:{...e,otp_attempt_sha256:'invalid'}}));
 await assert.rejects(read({client:p.client(reader),evidence:e}));
 await insert({client:p.client(writer),evidence:e});
 await assert.rejects(read({client:p.client(reader),evidence:{...e,command_sha256:'f'.repeat(64)}}));
});
test('NOLOGIN, SET ROLE, RLS off, extra grants, transport and policy drift denied',async()=>{
 const e=evidence(),p=ports(e);
 for(const bad of [{login:'postgres'},{can_login:false},{unprivileged:false},
 {tls_active:false},{tls_version:'SSLv3'},{force_rls:false},
 {rls_enabled:false},{can_update:true},{can_delete:true},
 {can_truncate:true},{can_create:true},{can_select:true},
 {insert_policy_count:2},{select_policy_count:0},{other_policy_count:1}]){
  await assert.rejects(insert({client:p.client(writer,bad),evidence:e}),
   /WRITER_READER_IDENTITY_OR_GRANTS_NOT_PROVEN/,JSON.stringify(bad));
 }
 await assert.rejects(insert({client:{query:async()=>({rowCount:1,rows:[checkrow(writer)]})},evidence:e}),
  /DIRECT_DEDICATED_TLS_ROLE_REQUIRED/);
});
test('SQL is fixed scope: no write outside the additive evidence table',()=>{
 assert.match(INSERT,/^INSERT INTO ai_task_bridge\.b00106_owner_approval_evidence/);
 assert.match(READ,/^SELECT /);
 assert.match(ROLE,/^SELECT /);
 assert.doesNotMatch(ROLE,/\bSET ROLE\b|INSERT INTO|DELETE FROM/i);
 assert.doesNotMatch(INSERT,/job_events|UPDATE|DELETE|RETURNING|claim/i);
});

const attempt=()=>({job_id:B006_RECLAIM_BRIDGE,
 nonce_sha256:'a'.repeat(64),otp_subject_sha256:'b'.repeat(64),
 explicit_consent_sha256:'c'.repeat(64),ticket_jti_sha256:'d'.repeat(64)});
const attFields=['job_id','nonce_sha256','otp_subject_sha256',
 'explicit_consent_sha256','ticket_jti_sha256'];
const attScope="(job_id = '"+B006_RECLAIM_BRIDGE+"'::uuid)";
const attReadiness=()=>({
 rls_enabled:true,force_rls:true,broad_select:false,
 can_insert:false,can_update:false,can_delete:false,
 can_truncate:false,can_trigger:false,can_create:false,
 ...Object.fromEntries(attFields.map(x=>['read_'+x,true])),
 read_created_at:false,reader_policy_count:1,issuer_policy_count:1,
 other_policy_count:0,reader_scope:attScope
});
function attemptClient(record,extra={},state={}){
 return {__b00106ApprovalSyntheticTls:true,query:async(sql,params)=>{
  if(sql===ROLE)return {rowCount:1,rows:[{...checkrow(reader),...(state.role??{})}]};
  if(sql===OTP_READY)return {rowCount:1,rows:[{...attReadiness(),...extra}]};
  if(sql===OTP_READ){
   assert.deepEqual(params,[record.job_id,record.nonce_sha256,record.ticket_jti_sha256]);
   if(state.missing)return {rowCount:0,rows:[]};
   return {rowCount:1,rows:[state.row??record]};
  }
  throw Error('UNEXPECTED_APPROVAL_ATTEMPT_SQL');
 }};
}
test('independent OTP attempt readback never proves a correct OTP',async()=>{
 const record=attempt();
 const result=await readOtpAttempt({client:attemptClient(record),record});
 assert.equal(result.exactPersistedAttemptMatched,true);
 assert.equal(result.otpCodeVerifiedByThisModule,false);
 assert.equal(result.ownerApprovalRecorded,false);
 assert.equal(result.grantsClaim,false);assert.equal(result.grantsAck,false);
 assert.match(result.releaseDecision,/^NO_GO_/);
});
test('OTP reader rejects wrong scope, excess grants, missing row and altered digests',async()=>{
 const record=attempt();
 for(const changed of [
  {reader_scope:'true'},{reader_policy_count:0},{reader_policy_count:2},
  {issuer_policy_count:0},{other_policy_count:1},
  {rls_enabled:false},{force_rls:false},
  {broad_select:true},{can_insert:true},{can_update:true},
  {can_delete:true},{can_truncate:true},{can_trigger:true},{can_create:true},
  {read_created_at:true},{read_nonce_sha256:false}
 ]){
  await assert.rejects(readOtpAttempt({
   client:attemptClient(record,changed),record
  }),/OTP_ATTEMPT_READER_SCOPE_OR_GRANTS_MISMATCH/,JSON.stringify(changed));
 }
 await assert.rejects(readOtpAttempt({client:attemptClient(record,{},{
  role:{login:'postgres'}}),record}),/WRITER_READER_IDENTITY_OR_GRANTS_NOT_PROVEN/);
 await assert.rejects(readOtpAttempt({client:attemptClient(record,{},{
  missing:true}),record}),/OTP_ATTEMPT_MISSING_OR_DIGEST_MISMATCH/);
 await assert.rejects(readOtpAttempt({client:attemptClient(record,{},{
  row:{...record,otp_subject_sha256:'f'.repeat(64)}}),record}),
  /OTP_ATTEMPT_MISSING_OR_DIGEST_MISMATCH/);
 await assert.rejects(readOtpAttempt({client:attemptClient(record),
  record:{...record,nonce_sha256:'WRONG'}}),/EXACT_DEV_RECORD_REQUIRED/);
});
test('OTP attempt reader SQL is parameterized SELECT and no mutable grant',()=>{
 assert.match(OTP_READY,/^SELECT /);
 assert.match(OTP_READ,/^SELECT /);
 assert.match(OTP_READ,/WHERE job_id=\$1::uuid AND nonce_sha256=\$2/);
 assert.doesNotMatch(OTP_READ,/INSERT|UPDATE|DELETE|SET ROLE|TRUNCATE/i);
 assert.doesNotMatch(OTP_READY,/INSERT INTO|UPDATE |DELETE FROM|SET ROLE|CREATE ROLE/i);
});

test('approval evidence composite stores once, verifies through distinct read-only login, never GO',async()=>{
 const e=evidence(),p=ports(e);
 const ready=await writerReady({client:p.client(writer)});
 assert.equal(ready.ready,true);assert.equal(ready.releaseDecision,'NO_GO');
 const out=await appendAndRead({writerClient:p.client(writer),
  readerClient:p.client(reader),evidence:e});
 assert.equal(out.inserted,true);assert.equal(out.exactEventStored,true);
 assert.equal(out.ownerApprovalRecorded,false);assert.equal(out.grantsClaim,false);
 assert.deepEqual(p.counts(),{writerCalls:1,readerCalls:1});
 await assert.rejects(appendAndRead({writerClient:p.client(writer),
  readerClient:p.client(reader),evidence:e}),
  /APPROVAL_EVIDENCE_NOT_ATOMICALLY_INSERTED/);
});
test('writer preflight and independent readback reject swapped issuer/readers',async()=>{
 const e=evidence(),p=ports(e);
 await assert.rejects(writerReady({client:p.client(reader)}),
  /WRITER_READER_IDENTITY_OR_GRANTS_NOT_PROVEN/);
 await assert.rejects(appendAndRead({
  writerClient:p.client(reader),readerClient:p.client(writer),evidence:e
 }));
 assert.deepEqual(p.counts(),{writerCalls:0,readerCalls:0});
});
