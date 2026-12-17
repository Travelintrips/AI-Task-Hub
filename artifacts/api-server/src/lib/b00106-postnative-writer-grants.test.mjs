import test from 'node:test';
import assert from 'node:assert/strict';
import {
 b00106ForbiddenWriterGrantFields,b00106ForbiddenWriterGrantSQL,
 b00106WriterHasNoExcessGrants,
 b00106RequiredWriterColumnAuditFields,b00106RequiredWriterColumnAuditSQL,
 b00106WriterHasExactUpdateColumns
} from './b00106-postnative-writer-grants.mjs';
import {B00106_RESULT_WRITER_PRINCIPAL_SQL}
 from './b00106-postnative-failure-once.mjs';
import {B00106_ACK_WRITER_PRINCIPAL_SQL}
 from './b00106-postnative-ack-once.mjs';

const table=Object.freeze({
 batches:'public.autonomous_batches',
 batch_jobs:'public.autonomous_batch_jobs',
 bridge_jobs:'ai_task_bridge.jobs',
 events:'ai_task_bridge.job_events'
});
for(const [kind,sql] of [
 ['failure',B00106_RESULT_WRITER_PRINCIPAL_SQL],
 ['ack',B00106_ACK_WRITER_PRINCIPAL_SQL]
]){
 test(kind+' writer SQL audits membership, all four tables, column-only grants and MAINTAIN',()=>{
  const fields=b00106ForbiddenWriterGrantFields(kind);
  assert.ok(fields.length>25);
  assert.equal(new Set(fields).size,fields.length);
  assert.match(sql,/FROM pg_catalog.pg_roles r WHERE r.rolname=current_user/);
  assert.match(sql,/pg_catalog.pg_auth_members/);
  for(const [alias,name] of Object.entries(table)){
   assert.ok(fields.includes(alias+'_maintain'));
   assert.ok(fields.includes(alias+'_references'));
   assert.ok(fields.includes(alias+'_column_references'));
   for(const p of ['MAINTAIN','REFERENCES','TRIGGER']){
    const col=alias+'_'+p.toLowerCase();
    assert.match(sql,new RegExp('has_table_privilege\\(current_user,'+
      "'"+name.replaceAll('.','\\.')+"','"+p+"'\\) AS "+col));
   }
  }
  const grantSql=b00106ForbiddenWriterGrantSQL(kind);
  assert.ok(sql.includes(grantSql.trim()));
  assert.ok(fields.includes('has_role_membership'));
  const updates=b00106RequiredWriterColumnAuditFields(kind);
  const sqlUpdates=b00106RequiredWriterColumnAuditSQL(kind);
  assert.ok(updates.length>0);
  for(const field of updates){
   assert.match(sql,new RegExp(field));
   assert.match(sqlUpdates,new RegExp(field));
  }
  assert.match(sqlUpdates,/has_column_privilege/);
 });
 test(kind+' writer denies every privilege even if table-level legacy checks are green',()=>{
  const flags=b00106ForbiddenWriterGrantFields(kind);
  const role=Object.fromEntries(flags.map(k=>[k,false]));
  assert.equal(b00106WriterHasNoExcessGrants(role,kind),true);
  for(const key of flags){
   assert.equal(b00106WriterHasNoExcessGrants({...role,[key]:true},kind),false,key);
   const missing={...role};delete missing[key];
   assert.equal(b00106WriterHasNoExcessGrants(missing,kind),false,key+' missing');
  }
  assert.equal(b00106WriterHasNoExcessGrants(null,kind),false);
 });
}
test('failure permits only its intended INSERT/UPDATE table privileges',()=>{
 const f=b00106ForbiddenWriterGrantFields('failure');
 assert.ok(!f.includes('bridge_jobs_update'));
 assert.ok(!f.includes('events_insert'));
 assert.ok(!f.includes('batch_jobs_update'));
 assert.ok(f.includes('events_column_update'));
 assert.ok(f.includes('batches_column_update'));
 assert.ok(f.includes('batch_jobs_column_insert'));
});
test('ack denies batch-job UPDATE while allowing bridge-job UPDATE and event INSERT',()=>{
 const f=b00106ForbiddenWriterGrantFields('ack');
 assert.ok(f.includes('batch_jobs_update'));
 assert.ok(f.includes('batch_jobs_column_update'));
 assert.ok(!f.includes('bridge_jobs_update'));
 assert.ok(!f.includes('events_insert'));
 assert.ok(f.includes('events_column_update'));
});

// Explicit mutation allowlist: an inherited table-level UPDATE or a newly
// granted column cannot silently expand the writer's authority.
for(const kind of ['failure','ack']){
 test(kind+' denies a missing/false exact UPDATE-column audit',()=>{
  const fields=b00106RequiredWriterColumnAuditFields(kind);
  const role=Object.fromEntries(fields.map(k=>[k,true]));
  assert.equal(b00106WriterHasExactUpdateColumns(role,kind),true);
  for(const field of fields){
   assert.equal(b00106WriterHasExactUpdateColumns({...role,[field]:false},kind),
    false,field);
   const missing={...role};delete missing[field];
   assert.equal(b00106WriterHasExactUpdateColumns(missing,kind),false,field+' missing');
  }
  assert.equal(b00106WriterHasExactUpdateColumns({},kind),false);
 });
}
