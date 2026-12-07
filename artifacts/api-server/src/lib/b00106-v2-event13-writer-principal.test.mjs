import test from 'node:test';
import assert from 'node:assert/strict';
import {
 B00106_EVENT13_WRITER_ROLE as ROLE,
 B00106_EVENT13_WRITER_COLUMNS as COLUMNS,
 B00106_EVENT13_WRITER_PRINCIPAL_SQL as SQL,
 requireB00106Event13DedicatedWriterPrincipal as verify
} from './b00106-v2-event13-writer-principal.mjs';

const valid=()=>({
 current_role:ROLE,login_role:ROLE,transaction_read_only:'off',
 ssl_active:true,rolcanlogin:true,events_rls_enabled:true,
 schema_bridge_usage:true,event13_scoped_rls_policy:true,
 password_not_expired:true,rolconnlimit:1,
 rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,
 rolreplication:false,has_role_membership:false,schema_bridge_create:false,
 schema_public_create:false,events_table_select:false,events_table_insert:false,
 events_table_update:false,events_table_delete:false,events_table_truncate:false,
 events_table_references:false,events_table_trigger:false,
 events_any_column_select:false,events_any_column_update:false,
 events_any_column_references:false,
 actual_insert_columns:['event_id','job_id','kind','payload','sender']
});
const client=(value=valid())=>({
 query:async(sql)=>{assert.equal(sql,SQL);return {rowCount:1,rows:[value]}}
});

test('exact short-lived direct-TLS writer role source precheck never authorizes event13 or claim',async()=>{
 const r=await verify(client());
 assert.equal(r.kind,'B00106_EVENT13_FUTURE_WRITER_PRINCIPAL_SOURCE_PRECHECK');
 assert.equal(r.exactWriterRole,ROLE);
 assert.deepEqual([...r.allowedInsertColumns],COLUMNS);
 for(const field of ['realClientCreatedOrAuthenticatedByThisModule','event13SignedByThisModule','event13Inserted','independentOsCustodianAuthenticated','independentReaderVerified','ownerApprovalRecorded','grantsClaim','grantsWorker','grantsAck'])assert.equal(r[field],false);
 assert.match(r.releaseDecision,/^NO_GO_/);
});
test('role may never be fabricated by SET ROLE or service root',async()=>{
 for(const patch of [{current_role:'postgres'},{login_role:'postgres'},
   {current_role:'ai_task_b00106_observer_dev'},
   {login_role:'ai_task_b00106_v2_owner_issuer_dev'}]){
   await assert.rejects(verify(client({...valid(),...patch})),/EXACT_DIRECT_LOGIN_REQUIRED/);
 }
});
test('TLS, login, RLS and policy must all be valid',async()=>{
 for(const f of ['ssl_active','rolcanlogin','events_rls_enabled','schema_bridge_usage','event13_scoped_rls_policy']){
  const x=valid();x[f]=false;
  await assert.rejects(verify(client(x)),/TLS_OR_MINIMUM_DB_RLS_NOT_AUTHENTICATED/);
 }
});
test('expiring direct-login is mandatory; dormant NOLOGIN state must fail',async()=>{
 for(const change of [{transaction_read_only:'on'},{rolconnlimit:0},
   {rolconnlimit:-1},{password_not_expired:false},{password_not_expired:null}]){
  await assert.rejects(verify(client({...valid(),...change})),/ACTIVE_SCOPED_TTL_LOGIN_REQUIRED/);
 }
});
test('all extra table, schema, membership, superuser and column mutation grants fail',async()=>{
 const negative=[
 'rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication',
 'has_role_membership','schema_bridge_create','schema_public_create',
 'events_table_select','events_table_insert','events_table_update','events_table_delete',
 'events_table_truncate','events_table_references','events_table_trigger',
 'events_any_column_select','events_any_column_update','events_any_column_references'];
 for(const field of negative){
  const x=valid();x[field]=true;
  await assert.rejects(verify(client(x)),/EXCESS_PRIVILEGE_OR_ROLE_MEMBERSHIP/,field);
 }
});
test('only exactly five event13 INSERT columns are accepted',async()=>{
 for(const cols of [
  COLUMNS.slice(0,4),[...COLUMNS,'id'],[...COLUMNS,'received_at'],
  [...COLUMNS].reverse(),[...COLUMNS,'id','received_at'],null
 ]){
  const x=valid();x.actual_insert_columns=cols;
  await assert.rejects(verify(client(x)),/EXACT_FIVE_INSERT_COLUMNS_ONLY/);
 }
});
test('missing, duplicate, malformed DB principal and missing client are rejected',async()=>{
 await assert.rejects(verify(null),/DB_CLIENT_REQUIRED/);
 await assert.rejects(verify({query:async()=>({rowCount:0,rows:[]})}),/UNIQUE_ROLE_NOT_VERIFIED/);
 await assert.rejects(verify({query:async()=>({rowCount:2,rows:[valid(),valid()]})}),/UNIQUE_ROLE_NOT_VERIFIED/);
 await assert.rejects(verify({query:async()=>null}),/UNIQUE_ROLE_NOT_VERIFIED/);
});
test('no live DML, DEFAULT privileges or impersonation in source principal audit',()=>{
 assert.match(SQL,/current_user AS current_role,session_user AS login_role/);
 assert.match(SQL,/rolvaliduntil IS NOT NULL AND r\.rolvaliduntil > clock_timestamp\(\)/);
 assert.match(SQL,/pg_stat_ssl/);
 assert.match(SQL,/pg_auth_members/);
 assert.match(SQL,/has_column_privilege\(current_user,attrelid,attnum,'INSERT'\)/);
 assert.match(SQL,/b00106_v2_custodian_event13_insert_dev/);
 for(const bad of [/\bINSERT INTO\b/i,/\bUPDATE\s+ai_task_bridge\.job_events\b/i,/\bDELETE FROM\b/i,
  /\bSET ROLE\b/i,/\bGRANT\b/i,/\bSECURITY DEFINER\b/i,/\bRETURNING\b/i]){
  assert.doesNotMatch(SQL,bad);
 }
});
