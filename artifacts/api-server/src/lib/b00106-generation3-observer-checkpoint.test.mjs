import test from 'node:test';
import assert from 'node:assert/strict';
import {G3_OBSERVER_REQUIRED_OFF,generation3ObserverConfigured,generation3ObserverReviewSettings,successorReleaseConfigured,isB00106Generation3ObserverEnabled} from './b00106-successor-runtime-gate.mjs';
import {inspectGeneration3ObserverCheckpoint} from './b00106-generation3-observer-checkpoint.mjs';
import {readB00106Generation3Disposition,requireB00106Generation3Disposition} from './b00106-successor-checkpoint-client.mjs';
import {createGeneration3ObserverHandler} from './b00106-generation3-observer-runtime.mjs';
const h='a'.repeat(64),head='1'.repeat(40),merge='2'.repeat(40),now=Date.parse('2026-12-22T14:00:00.000Z');
const env={...Object.fromEntries(G3_OBSERVER_REQUIRED_OFF.map(k=>[k,'false'])),NODE_ENV:'development',APP_ENV:'development',
 B00106_GENERATION3_OBSERVER_ENABLED:'true',B00106_GITHUB_APP_REVIEW_AUTH_ENABLED:'true',AI_TASK_DEV_B00106_ADMIN_HOLD:'true',
 B00106_GENERATION3_REVIEW_PR:'555',B00106_GENERATION3_REVIEW_HEAD:head,B00106_GENERATION3_REVIEW_MERGE:merge};
const settings={prNumber:555,candidateSha:head,expectedMergeSha:merge};
const p={kind:'B00106_GENERATION3_DISPOSITION_DB_PROJECTION_V1',environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',generation:3,
 parentId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',priorId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',nextId:'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',
 priorStatus:'FAILED',priorEventCount:3,priorSessionCount:0,priorReservationReceiptId:'7699bebd-b27e-4a11-96bd-37bc9094021f',
 priorRefreshProofSha256:'19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a',priorApprovalPr:549,dispositionEventId:'ec7dd1f7-556d-4acb-abba-6f5dce6255d9',
 dispositionSha256:h,legacyLedgerSha256:'87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe',priorConsumptionCount:1,
 nextLedgerRowCount:0,nextCollisionCount:0,nextReservationEventCount:0,nextSessionCount:0,callbackAbsent:true,resultVerifiedAbsent:true,parentStatus:'BLOCKED',batchB006:'PENDING',batchB007:'PENDING',
 parentHistorySha256:'f5a21f41c732fcf66403e08c1ae83b3e9796fab0305cb98600b5929c2d230cf5',archiveHistorySha256:h,archivedJobSha256:h,
 predecessorAcceptanceSha256:'ff2f1939a1892525823dee4e92e1f44a31111a06f509bf12fa8e7602192ffab6',leaseExpiresAt:'2026-12-22T12:16:17.265Z',
 observedAt:new Date(now-50).toISOString(),scopePolicyVerified:true,independentDbAuthenticated:true,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
 databaseFenceVerified:true,candidateSha:head,mergeSha:merge,reviewEvidenceSha256:h,reviewVerified:true};
test('G3 observer scope demands all OFF, exact DEV and merged PR, no fixture or legacy fallback',()=>{
 assert.equal(generation3ObserverConfigured(env),true);
 assert.deepEqual(generation3ObserverReviewSettings(env),settings);
 for(const k of G3_OBSERVER_REQUIRED_OFF){assert.equal(generation3ObserverConfigured({...env,[k]:'true'}),false,k);assert.equal(generation3ObserverConfigured({...env,[k]:undefined}),false,k)}
 for(const patch of [{NODE_ENV:'production'},{APP_ENV:'production'},{NODE_TEST_CONTEXT:'child-v8'}, {B00106_GENERATION3_OBSERVER_ENABLED:'false'},
  {B00106_GENERATION3_REVIEW_PR:'549'},{B00106_GENERATION3_REVIEW_MERGE:head},{B00106_GENERATION3_LIFECYCLE_FIXTURE:'false'}])assert.equal(generation3ObserverConfigured({...env,...patch}),false);
 assert.equal(successorReleaseConfigured({...env,B00106_SUCCESSOR_RELEASE_ENABLED:'true'}),false);
 assert.equal(isB00106Generation3ObserverEnabled(),false);
});
test('G3 readback binds fixed incident, scoped authenticated projection, exact SHA/review and 5s clock without grant',()=>{
 const result=inspectGeneration3ObserverCheckpoint(p,settings,h,now);
 assert.ok(Object.isFrozen(result));assert.notEqual(result,p);
 for(const patch of [{priorApprovalPr:550},{nextLedgerRowCount:1},{priorStatus:'RUNNING'},{priorSessionCount:1},{nextCollisionCount:1},{nextSessionCount:1},{parentStatus:'RUNNING'},{batchB007:'PASS'},
  {priorEventCount:2},{candidateSha:merge},{reviewEvidenceSha256:'f'.repeat(64)},{legacyLedgerSha256:h},{databaseFenceVerified:false},{independentDbAuthenticated:false},
  {grantsReservation:true},{grantsClaim:true},{observedAt:new Date(now-5001).toISOString()},{observedAt:new Date(now+1).toISOString()},{extra:true}])
  assert.throws(()=>inspectGeneration3ObserverCheckpoint({...p,...patch},settings,h,now),/PROJECTION/);
 assert.throws(()=>inspectGeneration3ObserverCheckpoint(p,{...settings,prNumber:549},h,now),/PROJECTION/);
 assert.throws(()=>requireB00106Generation3Disposition(result,now),/AUTHENTICATED_OBSERVER_REQUIRED/);
});
test('G3 socket and mounted HTTP observer default OFF, caller proof cannot enter',async()=>{
 await assert.rejects(readB00106Generation3Disposition(),/OBSERVER_DEFAULT_OFF/);
 await assert.rejects(readB00106Generation3Disposition(p),/OBSERVER_DEFAULT_OFF/);
 let got;const res={set(){},status(n){got=n;return this},json(v){return v}};
 const out=await createGeneration3ObserverHandler()({method:'GET',headers:{},query:{}},res);
 assert.equal(got,404);assert.equal(out.error,'B00106_GENERATION3_OBSERVER_DEFAULT_OFF');
});
