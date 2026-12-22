import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {projectReplacementArchive,readReplacementArchive,readReplacementArchiveWithExpandedScope,
 readReplacementVisibility,REPLACEMENT_VISIBILITY_SQL,ARCHIVED_JOB_SQL,ARCHIVED_EVENTS_SQL,
 inspectR11CustodyRenewalPair,inspectPinnedR11CustodyRenewal,inspectReplacementAdministrativeExclusion,inspectReplacementHistoricalExclusion,readReplacementBlockedReservation,classifyReplacementBlockedVisibility}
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

test('BLOCKED reservation uses historical custody, never fresh execution exclusion',async()=>{
 const id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',old='279452c5-0ba9-4ddc-8666-b4bd6aa58819',h=x=>x.repeat(64);
 const rootPlan={successorId:id,candidateSha:'a'.repeat(40),mergeSha:'b'.repeat(40),configSha256:h('c'),exclusionSha256:h('d')};
 const archiveFacts={archivedSuccessorId:old,archivalReceiptSha256:h('e'),archivedJobSha256:h('f'),archivedHistorySha256:h('1')};
 const receipt={kind:'B00106_REPLACEMENT_ADMINISTRATIVE_EXCLUSION_V1',version:1,environment:'CST-DEV',host:'DELL',
  archivedSuccessorId:old,replacementId:id,candidateSha:rootPlan.candidateSha,mergeSha:rootPlan.mergeSha,
  configSha256:rootPlan.configSha256,legacyExclusionSha256:rootPlan.exclusionSha256,
  archivalReceiptSha256:archiveFacts.archivalReceiptSha256,archivedJobSha256:archiveFacts.archivedJobSha256,archivedHistorySha256:archiveFacts.archivedHistorySha256,
  observedAt:t,observationId:'fixture-readback-1',scope:'MANAGED_ARCHIVED_SUCCESSOR_ONLY',
  managedOldProcessCount:0,managedOldServiceCount:0,managedOldExecutionTaskCount:0,oldAdmissionRevoked:true,
  protectedArchiveAclVerified:true,independentAdministratorReadback:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const now=Date.parse(t)+3601000,input={receipt,rootPlan,archiveFacts,now};
 assert.throws(()=>inspectReplacementAdministrativeExclusion(input),/ARCHIVED_SUCCESSOR_EXCLUSION_REQUIRED/);
 const a=inspectReplacementHistoricalExclusion(input);
 assert.equal(a.exclusionSha256,inspectReplacementAdministrativeExclusion({...input,now:Date.parse(t)}).exclusionSha256);
 for(const key of ['grantsClaim','grantsExecution','grantsAck'])assert.equal(a[key],false);
 for(const change of [{oldAdmissionRevoked:false},{archivedJobSha256:h('2')},{grantsClaim:true},{managedOldProcessCount:1},{observedAt:new Date(now+6000).toISOString()}])
  assert.throws(()=>inspectReplacementHistoricalExclusion({...input,receipt:{...receipt,...change}}),/ARCHIVED_SUCCESSOR_EXCLUSION_REQUIRED/);
 await assert.rejects(readReplacementBlockedReservation({}),/NO_CALLER_INPUT/);
 await assert.rejects(readReplacementBlockedReservation(),/OPERATIONAL_PREFLIGHT_DEFAULT_OFF/);
});
test('reservation collision domain distinguishes absence and single pair, never uncertain state',()=>{
 const zero={archived_sessions:0,replacement_sessions:0,replacement_jobs:0,replacement_reservations:0};
 assert.equal(classifyReplacementBlockedVisibility(zero),'ABSENT');
 assert.equal(classifyReplacementBlockedVisibility({...zero,replacement_jobs:1,replacement_reservations:1}),'PRESENT');
 for(const change of [{replacement_jobs:1},{replacement_reservations:1},{replacement_jobs:2,replacement_reservations:1},
  {archived_sessions:1},{replacement_sessions:1},{replacement_jobs:'0'}])
  assert.throws(()=>classifyReplacementBlockedVisibility({...zero,...change}),/REPLACEMENT_COLLISION_OR_SESSION/);
});

test('R11 custody renewal is read-only, newer, fresh, and cannot change archived scope',()=>{
 const a={kind:'B00106_DELL_R11_ADMIN_INDEPENDENT_READONLY',observedAtUtc:'2026-12-22T10:38:19.2204040Z',
  archivedSuccessorId:'279452c5-0ba9-4ddc-8666-b4bd6aa58819',managedOldProcessCount:0,managedOldServiceCount:0,managedOldExecutionTaskCount:0,
  elevatedAdministratorTokenObserved:true,legacySourcePathAbsent:true,protectedArchiveAclVerified:true,programDataParentSafe:true,
  archiveManifestPinned:true,retirementManifestPinned:true,noPersistentChanges:true,grantsClaim:false,grantsExecution:false,grantsAck:false,releaseDecision:'NO_GO'};
 const b={...a,kind:'B00106_DELL_R11_RENEWAL_ADMIN_INDEPENDENT_READONLY',observedAtUtc:'2026-12-22T11:18:25.6710495Z'};
 const input={original:Buffer.from(JSON.stringify(a)),renewal:Buffer.from(JSON.stringify(b)),
  receiptObservedAt:'2026-12-22T10:38:19.220Z',now:Date.parse('2026-12-22T11:40:00Z')};
 assert.deepEqual(inspectR11CustodyRenewalPair(input),{observedAt:'2026-12-22T11:18:25.671Z',grantsClaim:false,grantsExecution:false,grantsAck:false});
 for(const delta of [{managedOldProcessCount:1},{grantsAck:true},{archiveManifestPinned:false},{observedAtUtc:a.observedAtUtc},{extra:true}]){
  assert.throws(()=>inspectR11CustodyRenewalPair({...input,renewal:Buffer.from(JSON.stringify({...b,...delta}))}),/R11_CUSTODY_RENEWAL_INVALID/);
 }
 for(const time of ['2026-12-22T11:00:00Z','2026-12-22T12:18:26Z']){
  assert.throws(()=>inspectR11CustodyRenewalPair({...input,now:Date.parse(time)}),/R11_CUSTODY_RENEWAL_INVALID/);
 }
 assert.throws(()=>inspectPinnedR11CustodyRenewal(input),/R11_CUSTODY_PIN/);
});
