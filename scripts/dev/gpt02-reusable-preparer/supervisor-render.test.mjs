import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  renderReusableRelockSupervisor, OLD_BODY_SHA256, NEW_BODY_SHA256,
} from './supervisor-render.mjs';

const baseline = await readFile(new URL('../task189-release/gpt02_issue159_relock_catalog_supervisor.mjs', import.meta.url), 'utf8');
const sql = await readFile(new URL('./relock.sql.in', import.meta.url), 'utf8');
const source = renderReusableRelockSupervisor(baseline, sql);
let dir, candidate, original;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'gpt02-relock-offline-'));
  const files = [join(dir,'candidate.mjs'), join(dir,'baseline.mjs')];
  await writeFile(files[0], source);
  await writeFile(files[1], baseline);
  candidate = await import(pathToFileURL(files[0]));
  original = await import(pathToFileURL(files[1]));
});
after(async () => { if(dir) await rm(dir,{recursive:true,force:true}); });

test('deterministic exact change; legacy source remains untouched', () => {
  assert.equal(source,baseline.replace(OLD_BODY_SHA256,NEW_BODY_SHA256)
    .replace("typeof row?.canary_active!=='boolean' ||","row?.canary_active!==false ||"));
  assert.equal(source.includes(OLD_BODY_SHA256),false);
  assert.equal(renderReusableRelockSupervisor(baseline,sql),source);
  assert.deepEqual(candidate.RELOCK_TERMINATION_BUDGET,original.RELOCK_TERMINATION_BUDGET);
});

test('rejects baseline drift, even whitespace drift', () => {
  assert.throws(()=>renderReusableRelockSupervisor(baseline+'\n',sql), /BASELINE_MISMATCH/);
});
test('rejects fixture drift, even outside the body', () => {
  assert.throws(()=>renderReusableRelockSupervisor(baseline,sql+'\n'), /FIXTURE_MISMATCH/);
});

const locked = {role_locked:true,sessions_terminated:1,sessions_remaining:0,canary_active:false,operational_active:false};
const active = {role_locked:false,sessions_terminated:0,sessions_remaining:1,canary_active:false,operational_active:true};
function client({authorized=true, row=locked, count=1}={}) {
  const calls=[];
  return {calls,query:async q=>{
    calls.push(q);
    if(calls.length===1)return {rows:[{authorized}]};
    if(calls.length===2)return {rows:Array.from({length:count},()=>row)};
    throw Error('unexpected query');
  }};
}

test('catalog identity, ACL, pin and timeouts remain exact; locked result accepted', async () => {
  const c=client();
  const outcome=await candidate.relockTask183WithExistingAuditor(c);
  assert.equal(c.calls.length,2);
  assert.ok(c.calls[0].text.includes(NEW_BODY_SHA256));
  assert.ok(!c.calls[0].text.includes(OLD_BODY_SHA256));
  for (const guard of ["session_user='dev_gpt02_relock_catalog_auditor'","p.prosecdef","pg_catalog.pg_get_userbyid(p.proowner)='postgres'","p.proconfig=ARRAY['search_path=pg_catalog']","p.proacl::text='{postgres=X/postgres,dev_gpt02_relock_catalog_auditor=X/postgres}'","pg_catalog.has_schema_privilege","pg_catalog.has_function_privilege"])
    assert.ok(c.calls[0].text.includes(guard),guard);
  assert.equal(c.calls[0].query_timeout,2500);
  assert.equal(c.calls[1].query_timeout,8000);
  assert.equal(outcome.roleLocked,true);
  assert.equal(outcome.dispatchPermitted,false);
  assert.equal(outcome.preparationAttempted,false);
});
test('unverified or non-boolean catalog scope never invokes relock', async () => {
  for (const authorized of [false,null,0,'true']) {
    const c=client({authorized});
    await assert.rejects(candidate.relockTask183WithExistingAuditor(c), /UNVERIFIED_SCOPE_OR_GRANT/);
    assert.equal(c.calls.length,1);
  }
});
test('stable operational window accepted without dispatch authority', async () => {
  const r=await candidate.relockTask183WithExistingAuditor(client({row:active}));
  assert.equal(r.operationalActive,true);
  assert.equal(r.canaryActive,false);
  assert.equal(r.dispatchPermitted,false);
});
test('rejects canary, invalid active state, partial relock and unknown row', async () => {
  for (const row of [
    {...active,canary_active:true,operational_active:false},
    {...active,canary_active:null},
    {...active,operational_active:false},
    {...active,sessions_terminated:1},
    {...active,sessions_remaining:2},
    {...locked,sessions_remaining:1},
    {...locked,operational_active:true},
    null,
  ]) await assert.rejects(candidate.relockTask183WithExistingAuditor(client({row})), /UNTRUSTED_RESULT/);
  for(const count of [0,2]) await assert.rejects(candidate.relockTask183WithExistingAuditor(client({count})), /UNTRUSTED_RESULT/);
});
test('default opt-out does not call new lane; retains legacy result',async()=>{
  const c=client();
  const result=await candidate.runCombinedRelockLanes(c,{runLegacy:async()=>({legacy:true})});
  assert.equal(result.legacy,true);
  assert.equal(result.task183RelockEnabled,false);
  assert.equal(c.calls.length,0);
});
test('old lane still runs if new lane fails; new lane runs if old lane fails',async()=>{
  let legacy=0;
  const rejected=client({authorized:false});
  await assert.rejects(candidate.runCombinedRelockLanes(rejected,{task183Enabled:true,runLegacy:async()=>{legacy++;}}), /TASK183_LANE_FAILED/);
  assert.equal(legacy,1);
  assert.equal(rejected.calls.length,1);
  const accepted=client();
  await assert.rejects(candidate.runCombinedRelockLanes(accepted,{task183Enabled:true,runLegacy:async()=>{throw Error('fixture failure');}}), /LEGACY_LANE_FAILED/);
  assert.equal(accepted.calls.length,2);
});
