import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {projectReplacementArchive,readReplacementArchive,readReplacementArchiveWithExpandedScope,
 readReplacementVisibility,REPLACEMENT_VISIBILITY_SQL,ARCHIVED_JOB_SQL,ARCHIVED_EVENTS_SQL}
 from './b00106-replacement-archive-reader.mjs';

const t='2026-12-17T13:06:40.000Z';
function rows(){
 const p={parentRowSha256:'p',historySha256:'h',oldFenceSha256:'f',predecessorAcceptanceSha256:'a',consentSha256:'private-binding'};
 const j={id:'archived',source:'OPENCLAW',idempotency_key:'old-key',external_id:'old-external',
  status:'FAILED',owner:'gpt02-dev',lease_fence_sha256:'hash',lease_token:'must-not-escape',
  lease_until:t,callback_absent:true,result_unverified:true,result_summary:'summary',
  job_digest:'job',active_sessions:0};
 const e={history_digest:'history',first_two_digest:'first-two',events:[
  {id:'reservation',kind:'B00106_SUCCESSOR_RESERVED',event_id:'reserve',sender:'producer',payload:p,received_at:t},
  {id:'claim',kind:'JOB_CLAIMED',event_id:'claimed:must-not-escape',sender:'worker',
   payload:{reservationReceiptId:'reservation',reservationSha256:evidenceHash(p),confirmationRecordSha256:'confirmation',
    candidateSha:'candidate',leaseFenceHash:'hash',initial:true},received_at:t},
  {id:'disposition',kind:'B00106_INITIAL_FAILURE_RECONCILED',event_id:'reconcile',sender:'reconciler',payload:{receipt:{hold:true}},received_at:t}
 ]};
 return {j,e};
}
test('projection preserves DB hashes and canonical timestamps, strips raw claim token and reservation payload',()=>{
 const {j,e}=rows(),before=structuredClone({j,e}),r=projectReplacementArchive(j,e,new Date(t));
 assert.equal(r.dbJobSha256,'job');assert.equal(r.dbHistorySha256,'history');
 assert.equal(r.dbFirstTwoEventsSha256,'first-two');assert.equal(r.eventCount,3);
 assert.equal(r.activeSessions,null);assert.equal(r.leaseUntil,t);assert.equal(r.observedAt,t);
 assert.equal(r.reservation.payloadSha256,evidenceHash(e.events[0].payload));
 assert.equal(r.claim.initial,true);assert.equal(r.disposition.payload.receipt.hold,true);
 assert.equal(JSON.stringify(r).includes('must-not-escape'),false);
 assert.equal(JSON.stringify(r).includes('private-binding'),false);
 assert.equal(Object.hasOwn(r,'independentDbAuthenticated'),false);
 assert.deepEqual({j,e},before);
});
test('projection rejects missing or extra event, invalid timestamp and missing payload',()=>{
 for(const change of [x=>x.e.events.pop(),x=>x.e.events.push(x.e.events[2]),
  x=>x.j.lease_until=null,x=>delete x.e.events[0].payload]){
  const x=rows();change(x);assert.throws(()=>projectReplacementArchive(x.j,x.e,t),/B00106_REPLACEMENT_READER_/);
 }
});
test('projection propagates adverse job state and never asserts visibility of archived sessions',()=>{
 const {j,e}=rows();j.callback_absent=false;j.result_unverified=false;j.active_sessions=1;j.status='RUNNING';
 const r=projectReplacementArchive(j,e,t);
 assert.equal(r.callbackAbsent,false);assert.equal(r.resultUnverified,false);assert.equal(r.activeSessions,null);
 assert.equal(r.status,'RUNNING');
});
test('fixed read expressions pin archived identity and detect a fourth event',()=>{
 assert.match(ARCHIVED_JOB_SQL,/j.id=\$1::uuid/);
 assert.doesNotMatch(ARCHIVED_JOB_SQL,/ai_task_bridge.sessions/);
 assert.match(ARCHIVED_JOB_SQL,/j.idempotency_key=\$2/);
 assert.match(ARCHIVED_JOB_SQL,/j.callback_id IS NULL AND j.callback_received_at IS NULL/);
 assert.match(ARCHIVED_EVENTS_SQL,/ORDER BY received_at,id LIMIT 4/);
 assert.match(ARCHIVED_EVENTS_SQL,/ORDER BY received_at,id LIMIT 2/);
 for(const s of [ARCHIVED_JOB_SQL,ARCHIVED_EVENTS_SQL])
  assert.doesNotMatch(s,/\b(?:INSERT|UPDATE|DELETE|TRUNCATE|FOR UPDATE|FOR SHARE)\b/i);
});
test('no injection of caller client, target, scope or authority',async()=>{
 await assert.rejects(readReplacementArchive({client:{}}),/NO_CALLER_INPUT/);
 await assert.rejects(readReplacementArchiveWithExpandedScope({client:{}}),/NO_CALLER_INPUT/);
 await assert.rejects(readReplacementArchiveWithExpandedScope(),/DEFAULT_OFF/);
});
test('fixed visibility query is count-only, collision aware, and rejects invalid values',async()=>{
 assert.match(REPLACEMENT_VISIBILITY_SQL,/count\(job_id\)::int/);
 assert.match(REPLACEMENT_VISIBILITY_SQL,/id=\$2::uuid OR/);
 assert.match(REPLACEMENT_VISIBILITY_SQL,/source='OPENCLAW' AND idempotency_key=\$3/);
 assert.match(REPLACEMENT_VISIBILITY_SQL,/external_id=\$4/);
 assert.match(REPLACEMENT_VISIBILITY_SQL,/event_id=\$5/);
 assert.doesNotMatch(REPLACEMENT_VISIBILITY_SQL,/\b(?:INSERT|UPDATE|DELETE|TRUNCATE|FOR UPDATE)\b/i);
 const good={archived_sessions:0,replacement_sessions:0,replacement_jobs:0,replacement_reservations:0};
 const client={async query(sql,params){
  assert.equal(sql,REPLACEMENT_VISIBILITY_SQL);
  assert.equal(params.length,5);
  assert.equal(params[0],'279452c5-0ba9-4ddc-8666-b4bd6aa58819');
  assert.equal(params[1],'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a');
  return {rowCount:1,rows:[good]};
 }};
 assert.deepEqual(await readReplacementVisibility(client),good);
 for(const bad of [{...good,archived_sessions:null},{...good,replacement_jobs:'0'},
  {...good,replacement_reservations:-1},{...good,unexpected:0}]){
  await assert.rejects(readReplacementVisibility({query:async()=>({rowCount:1,rows:[bad]})}),/VISIBILITY_COUNT_INVALID/);
 }
});
test('real CLI default off, refuses test context and extra arguments before connection',()=>{
 const path=fileURLToPath(new URL('./b00106-replacement-archive-reader.mjs',import.meta.url));
 const on={APP_ENV:'development',NODE_ENV:'development',
  B00106_REPLACEMENT_ARCHIVE_READ_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true'};
 for(const [env,args] of [[{},[]],[{...on,NODE_TEST_CONTEXT:'child-v8'},[]],
  [{...on,B00106_ARCHIVAL_DISPOSITION_FIXTURE:'true'},[]],[on,['unexpected']]]){
  const r=spawnSync(process.execPath,[path,...args],{env,encoding:'utf8',timeout:5000});
  assert.equal(r.status,2);assert.equal(r.stdout,'');
  assert.equal(r.stderr.trim(),'B00106_REPLACEMENT_ARCHIVE_READBACK_NO_GO');
 }
});

import {UNIT,checkReplacementWindow,requireOneShotEnvironment,requireBoundedObserverRole,
 BOUNDED_ROLE_SQL,projectOneShotReport} from './b00106-replacement-observer-window.mjs';
const now=Date.parse('2026-12-18T01:00:00.000Z');
const manifest={kind:'B00106_EXPIRED_INITIAL_REVIEWED_SOURCE',reviewHead:'a'.repeat(40),reviewMerge:'b'.repeat(40),treeSha:'c'.repeat(40)};
const w={kind:'B00106_REPLACEMENT_OBSERVER_WINDOW_V1',environment:'CST-DEV',
 projectRef:'xssrfshdrtdfupgqwfdw',archiveId:'279452c5-0ba9-4ddc-8666-b4bd6aa58819',
 policySha256:'50799eca5c94d6e666ba2f66182da393cfebf996426999b604a04fc7702d9385',
 scopeSha256:'0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae',unit:UNIT,
 windowId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',issuedAt:new Date(now-1000).toISOString(),
 expiresAt:new Date(now+179000).toISOString(),reviewPr:469,sourceManifest:manifest,sourceManifestSha256:evidenceHash(manifest)};
const on={APP_ENV:'development',NODE_ENV:'development',PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',
 B00106_REPLACEMENT_ONESHOT_ENABLED:'true',B00106_REPLACEMENT_ARCHIVE_READ_ENABLED:'true',
 B00106_REPLACEMENT_SCOPE_READ_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true',
 AI_TASK_DEV_B00106_WORKER_EXECUTE:'false',AI_TASK_DEV_B00106_EXECUTE:'false',
 AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:'false',
 B00106_SUCCESSOR_COORDINATOR_ENABLED:'false',B00106_SUCCESSOR_RECEIVER_EXECUTE:'false'};
test('one-shot window is exact, project-bound, non-reusable by arbitrary inputs and at most 180 seconds',()=>{
 assert.doesNotThrow(()=>checkReplacementWindow(w,now));
 for(const delta of [{projectRef:'prod'},{archiveId:'other'},{unit:'b00106-recovery-checkpoint.service'},
  {reviewPr:468},{scopeSha256:'0'.repeat(64)},{policySha256:'0'.repeat(64)},{sourceManifestSha256:'0'.repeat(64)},
  {windowId:'invalid'},{issuedAt:new Date(now+1000).toISOString()},{expiresAt:new Date(now).toISOString()},
  {expiresAt:new Date(now+179001).toISOString()},{extra:true}]){
  assert.throws(()=>checkReplacementWindow({...w,...delta},now),/B00106_REPLACEMENT_ONESHOT_/);
 }
});
test('one-shot requires explicit read-only isolated environment, refuses broad application credentials and execution flags',()=>{
 assert.doesNotThrow(()=>requireOneShotEnvironment(on));
 for(const delta of [{B00106_REPLACEMENT_ONESHOT_ENABLED:'false'},{AI_TASK_DEV_B00106_WORKER_EXECUTE:'true'},
  {B00106_SUCCESSOR_RECEIVER_EXECUTE:'true'},{CI:'true'},{NODE_TEST_CONTEXT:'child-v8'},
  {B00106_X_FIXTURE:'true'},{DATABASE_URL:'synthetic'},{NODE_OPTIONS:'--require synthetic'},{PGPASSWORD:'synthetic'}])
  assert.throws(()=>requireOneShotEnvironment({...on,...delta}),/B00106_REPLACEMENT_ONESHOT_/);
});
test('one-shot role guard pins authenticated login, bounded expiry, exact connection limit and read-only isolation',async()=>{
 assert.doesNotMatch(BOUNDED_ROLE_SQL,/\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP)\b/i);
 const role={actor:'ai_task_b00106_observer_dev',login:'ai_task_b00106_observer_dev',ro:'on',
  isolation:'repeatable read',one_connection:true,bounded:true};
 const client=r=>({query:async(sql,args)=>{assert.equal(sql,BOUNDED_ROLE_SQL);
  assert.deepEqual(args,[w.expiresAt,w.issuedAt]);return {rowCount:1,rows:[r]}}});
 await requireBoundedObserverRole(client(role),w);
 for(const delta of [{actor:'postgres'},{login:'postgres'},{ro:'off'},{isolation:'read committed'},
  {one_connection:false},{bounded:false},{bounded:null}])
  await assert.rejects(requireBoundedObserverRole(client({...role,...delta}),w),/EXACT_BOUNDED_OBSERVER_ROLE_REQUIRED/);
});
test('one-shot report is passive, fresh, scoped and strips arbitrary result data',()=>{
 const positives=['readOnly','observerTransportAuthenticated','archiveReadbackVerified','independentDbAuthenticated',
  'scopePolicyVerified','databaseFenceVerified','archivedSessionsVerified','replacementAbsenceVerified'];
 const negatives=['archivedNativeOriginAuthenticated','oldWorkerExclusionVerified','authorityAuthenticated',
  'grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'];
 const hashes=['archivalReceiptSha256','archivedJobSha256','archivedHistorySha256','originalEventsSha256',
  'parentRowSha256','parentHistorySha256','parentFenceSha256','predecessorAcceptanceSha256'];
 const r={kind:'B00106_REPLACEMENT_ARCHIVE_READ_ONLY_RESULT',archivedSuccessorId:w.archiveId,
  archivalReceiptId:w.windowId,observedAt:w.issuedAt,releaseDecision:'NO_GO',rawSecret:'never-output',
  ...Object.fromEntries(positives.map(k=>[k,true])),...Object.fromEntries(negatives.map(k=>[k,false])),
  ...Object.fromEntries(hashes.map(k=>[k,'d'.repeat(64)]))};
 const p=projectOneShotReport(r,w,now);
 assert.equal(p.releaseDecision,'NO_GO');assert.equal(p.grantsExecution,false);
 assert.equal(p.scopePolicySha256,w.policySha256);assert.equal(p.sourceCommit,manifest.reviewHead);
 assert.equal(JSON.stringify(p).includes('never-output'),false);
 for(const delta of [{grantsReservation:true},{oldWorkerExclusionVerified:true},{replacementAbsenceVerified:false},
  {observedAt:new Date(now+1).toISOString()},{releaseDecision:'GO'},{archivalReceiptSha256:'invalid'}])
  assert.throws(()=>projectOneShotReport({...r,...delta},w,now),/B00106_REPLACEMENT_ONESHOT_/);
 assert.throws(()=>projectOneShotReport(r,w,now+180000),/WINDOW_CLOSED/);
});
test('one-shot CLI default OFF, cannot enter through an arbitrary host/source or synthetic test context',()=>{
 const path=fileURLToPath(new URL('./b00106-replacement-observer-once.mjs',import.meta.url));
 for(const [env,args] of [[{},[]],[on,[]],[{...on,NODE_TEST_CONTEXT:'child-v8'},[]],[on,['unexpected']]]){
  const r=spawnSync(process.execPath,[path,...args],{env,encoding:'utf8',timeout:5000});
  assert.equal(r.status,2);assert.equal(r.stdout,'');
  assert.equal(r.stderr.trim(),'B00106_REPLACEMENT_ONESHOT_NO_GO');
 }
});
