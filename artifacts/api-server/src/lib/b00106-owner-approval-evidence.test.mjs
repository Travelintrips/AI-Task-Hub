import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {
 B00106_APPROVAL_INSERT_SQL as INSERT,
 B00106_APPROVAL_READ_SQL as READ,
 B00106_APPROVAL_ROLE_SQL as ROLE,
 insertB00106ApprovalEvidenceOnce as insert,
 readB00106ApprovalEvidence as read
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
