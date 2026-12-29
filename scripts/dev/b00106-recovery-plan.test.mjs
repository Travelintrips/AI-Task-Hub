// Dry tests use synthetic input, no real logins, storage or application startup.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ACTION, PLAN, ORIGIN, planConfigured, planFor, readPlan, recordPlanOnce,
  validPlanInput} from '../../artifacts/api-server/src/lib/b00106-recovery-plan.ts';
import {parsePlanResponse} from '../../artifacts/ai-task-center/src/lib/b00106-recovery-plan.ts';
const owner={id:'test-owner',companyId:null,role:'super_admin'};
const {after,requestId}=planFor(owner);
const off=['AI_TASK_DEV_B00106_WORKER_EXECUTE','AI_TASK_DEV_B00106_EXECUTE',
 'AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','B00106_SUCCESSOR_COORDINATOR_ENABLED',
 'B00106_SUCCESSOR_RECEIVER_EXECUTE','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'];
const config={APP_ENV:'development',NODE_ENV:'development',B00106_RECOVERY_PLAN_ENABLED:'true',
 PUBLIC_APP_BASE_URL:ORIGIN,SUPABASE_URL_DEV:'https://xssrfshdrtdfupgqwfdw.supabase.co',
 SUPABASE_DATABASE_URL_DEV:'postgresql://db.xssrfshdrtdfupgqwfdw.supabase.co:5432/postgres',
 ...Object.fromEntries(off.map(k=>[k,'false']))};
const candidate={action:ACTION,requestId,googleAccessToken:'synthetic-unit-input-only'};
const row={after,id:8,createdAt:new Date('2026-12-16T18:45:00.000Z')};
const source=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');

test('one exact DEV proposal, pinned documents and no runtime grants',()=>{
 const parsed=JSON.parse(after);
 const h=x=>createHash('sha256').update(x).digest('hex');
 const scope=JSON.parse(source('docs/ops/b00106-expired-initial-reconciliation-scope.json'));
 const canonical=x=>x&&typeof x==='object'?Array.isArray(x)?x.map(canonical):
   Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
 assert.equal(h(JSON.stringify(canonical(scope))),PLAN.scopeSha256);
 assert.equal(scope.successorId,PLAN.successorId);
 assert.equal(h(source('docs/ops/b00106-review-policy-v3-provider-neutral.md')),parsed.policy);
 assert.equal(parsed.decision,'HOLD');
 for(const k of ['grantsLedgerWrite','grantsExecution','grantsClaim','grantsAck','grantsResult',
 'liveApplyAuthorized','nativeOriginAuthenticated'])assert.equal(parsed[k],false);
 assert.doesNotMatch(after,/test-owner|googleAccessToken|synthetic-unit-input-only/);
});
test('feature OFF by default, operator and execution boundaries explicit',()=>{
 assert.equal(planConfigured(config),true);
 assert.equal(planConfigured({}),false);
 for(const key of Object.keys(config))assert.equal(planConfigured({...config,[key]:undefined}),false,key);
 for(const key of [...off,'B00106_EXPIRED_INITIAL_ADMIN_ENABLED','B00106_ARCHIVAL_ADMIN_APPLY_ENABLED'])
   assert.equal(planConfigured({...config,[key]:'true'}),false,key);
 for(const changes of [{APP_ENV:'production'},{NODE_ENV:'production'},{CI:'true'},{DB_SSL:'false'},
   {SUPABASE_URL_DEV:'https://different.invalid'},{PUBLIC_APP_BASE_URL:ORIGIN+'.invalid'},
   {SUPABASE_DATABASE_URL_DEV:'postgres://db.different.invalid/postgres'},
   {SUPABASE_DATABASE_URL_DEV:config.SUPABASE_DATABASE_URL_DEV+'?host=elsewhere'}])
   assert.equal(planConfigured({...config,...changes}),false);
});
test('reject untrusted role, company, authority claims and unrelated action',()=>{
 assert.deepEqual(planFor({...owner}),{after,requestId});
 assert.notEqual(planFor({...owner,id:'other'}).requestId,requestId);
 for(const v of [{role:'staff'},{companyId:'7'},{id:''}])assert.throws(()=>planFor({...owner,...v}));
 assert.ok(validPlanInput(candidate,requestId,requestId));
 for(const v of [{requestId:'other'},{action:'RUN'},{grantsAck:true},{role:'super_admin'},
  {googleAccessToken:''},{successorId:'different'},{approved:true}])
  assert.equal(validPlanInput({...candidate,...v},requestId,requestId),false);
 assert.equal(validPlanInput(candidate,requestId,'changed'),false);
});
test('readback requires exact plan, unique committed ID and date',async()=>{
 assert.equal(readPlan([],after),null);
 for(const rows of [[row,row],[{...row,after:'changed'}],[{...row,id:0}],[{...row,createdAt:new Date(NaN)}]])
   assert.throws(()=>readPlan(rows,after));
 for(const rows of [[],[row,row],[{...row,id:7}],[{...row,createdAt:new Date(0)}]])
   await assert.rejects(recordPlanOnce(after,{commitOnce:async()=>row,readCommitted:async()=>rows}));
});
test('unknown result does not trigger any second write',async()=>{
 let calls=0;
 await assert.rejects(recordPlanOnce(after,{commitOnce:async()=>{calls++;throw Error('unknown')},
 readCommitted:async()=>[row]}));
 assert.equal(calls,1);
});
test('one committed plan is bound to the response understood by the actual app',async()=>{
 const recordedAt=await recordPlanOnce(after,{commitOnce:async payload=>{assert.equal(payload,after);return row},
   readCommitted:async()=>[row]});
 const res=Response.json({...PLAN,requestId,recordedAt});
 assert.deepEqual(await parsePlanResponse(res,requestId),{requestId,recordedAt:row.createdAt.toISOString()});
});
test('plan route uses existing active Owner check, serialization and audit append only',()=>{
 const route=source('artifacts/api-server/src/routes/b00106-recovery-plan.ts');
 const auth=source('artifacts/api-server/src/routes/auth.ts');
 assert.match(auth,/attachRecoveryPlanRoutes\(router,[\s\S]*?verifyB00106HttpOwner\([\s\S]*?identityScope: "B00106_RECOVERY_PLAN"/);
 assert.match(route,/pg_advisory_xact_lock/);
 assert.match(route,/req\.get\("origin"\) !== ORIGIN/);
 assert.match(route,/req\.get\("sec-fetch-site"\) !== "same-origin"/);
 assert.match(route,/\.post\(route\+"\/approve",requireAuth/);
 assert.match(route,/\.insert\(auditLogsTable\)/);
 assert.doesNotMatch(route,/\.update\(|\.delete\(|writeFile|ai_task_bridge|\.issueOtp|\.sendMail/);
});
