import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runDedicatedRelock,validateDedicatedCredential,REUSABLE_RELOCK_BODY_SHA256,main} from './relock-only.mjs';
const active={role_locked:false,sessions_terminated:0,sessions_remaining:1,canary_active:false,operational_active:true};
const locked={role_locked:true,sessions_terminated:1,sessions_remaining:0,canary_active:false,operational_active:false};
function mock(authorized=true,row=locked){
 const calls=[];return {calls,query:async q=>{calls.push(q);return {rows:[calls.length===1?{authorized}:row]}}};
}
test('independent relock performs only exact pinned catalog and one guard query',async()=>{
 const c=mock();const r=await runDedicatedRelock(c);
 assert.equal(c.calls.length,2);
 const sql=c.calls[0].text;
 for(const clause of [REUSABLE_RELOCK_BODY_SHA256,"current_user=session_user","r.rolconnlimit=1","r.rolvaliduntil>clock_timestamp()","p.proacl::text","pg_catalog.has_any_column_privilege","reader_consumption_persisted(name,text,text,uuid,uuid,uuid,uuid,text)","scoped_reader_fully_locked(name)"])
  assert.ok(sql.includes(clause),clause);
 assert.equal(c.calls[1].text,'SELECT role_locked,sessions_terminated,sessions_remaining,canary_active,operational_active FROM gpt02_guard.relock_task183_preparer()');
 assert.equal(r.roleLocked,true);assert.equal(r.dispatchPermitted,false);assert.equal(r.finalAckVerified,false);
 assert.ok(!c.calls.some(q=>q.text.includes('relock_expired_phase_')||q.text.includes('relock_reader_phase_')));
});
test('rejects unknown catalog scope without invoking guard',async()=>{
 for(const v of [false,0,'true',null]){const c=mock(v);await assert.rejects(runDedicatedRelock(c),/SCOPE_NOT_VERIFIED/);assert.equal(c.calls.length,1)}
});
test('valid operational window accepted but no signing, dispatch or execution',async()=>{
 const r=await runDedicatedRelock(mock(true,active));assert.equal(r.operationalActive,true);assert.equal(r.signingPermitted,false);assert.equal(r.prepared,false);
});
test('rejects canary, invalid lock/remaining, unsafe termination count and partial window',async()=>{
 for(const row of [{...active,canary_active:true},{...locked,sessions_remaining:1},{...active,sessions_terminated:1},{...active,operational_active:false},{...locked,sessions_terminated:1001},null])
  await assert.rejects(runDedicatedRelock(mock(true,row)),/RESULT_INVALID/);
});
test('reject wrong endpoint/role/TLS or fake CA before connection',()=>{
 const c={host:'db.xssrfshdrtdfupgqwfdw.supabase.co',projectRef:'xssrfshdrtdfupgqwfdw',database:'postgres',user:'dev_gpt02_relock_catalog_auditor',port:5432,sslMode:'verify-full',password:'x'.repeat(48)};
 for(const change of [{host:'other'},{user:'postgres'},{sslMode:'require'},{port:6543},{projectRef:'other'}])assert.throws(()=>validateDedicatedCredential({...c,...change},''),/CREDENTIAL_SCOPE_INVALID/);
 assert.throws(()=>validateDedicatedCredential(c,'not a cert'),/CA_PIN_INVALID/);
});
test('unit is default disabled, distinct and never calls existing maintenance timer',async()=>{
 const service=await readFile(new URL('./gpt02-reusable-preparer-relock.service.in',import.meta.url),'utf8'),timer=await readFile(new URL('./gpt02-reusable-preparer-relock.timer.in',import.meta.url),'utf8');
 assert.ok(service.includes('GPT02_REUSABLE_RELOCK_ENABLED=false'));
 assert.ok(service.includes('TimeoutStartSec=45s'));assert.ok(timer.includes('OnUnitInactiveSec=15s'));
 assert.ok(!service.includes('gpt02_relock_maintenance_executor'));assert.ok(timer.includes('Unit=gpt02-reusable-preparer-relock.service'));
 assert.equal(await main({NODE_ENV:'development',APP_ENV:'development',GPT02_REUSABLE_RELOCK_ENABLED:'false'}),3);
});
