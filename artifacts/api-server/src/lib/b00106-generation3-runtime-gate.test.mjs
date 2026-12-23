import test from 'node:test';
import assert from 'node:assert/strict';
import {G3_RUNTIME_LEGACY_OFF,generation3ReviewedBuild,generation3RuntimeConfigured,generation3RootObserverConfigured,isGeneration3RuntimeEnabled,generation3RuntimeSettings} from './b00106-generation3-runtime-gate.mjs';
import {successorReleaseConfigured} from './b00106-successor-runtime-gate.mjs';
const now=Date.parse('2026-12-22T15:00:00.000Z');
const e={...Object.fromEntries(G3_RUNTIME_LEGACY_OFF.map(k=>[k,'false'])),NODE_ENV:'development',APP_ENV:'development',
 PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',AI_TASK_DEV_B00106_ADMIN_HOLD:'true',
 B00106_GENERATION3_RUNTIME_ENABLED:'true',B00106_GENERATION3_OBSERVER_ENABLED:'false',B00106_GENERATION3_RESERVATION_ENABLED:'true',
 B00106_GENERATION3_EXECUTION_ENABLED:'true',B00106_GENERATION3_RECEIVER_ENABLED:'true',B00106_GITHUB_APP_REVIEW_AUTH_ENABLED:'true',
 AI_TASK_BRIDGE_TOKEN:'a'.repeat(32),AI_TASK_BRIDGE_ACK_TOKEN:'b'.repeat(32),
 B00106_GENERATION3_RUNTIME_REVIEW_PR:'559',B00106_GENERATION3_RUNTIME_REVIEW_HEAD:'1'.repeat(40),B00106_GENERATION3_RUNTIME_REVIEW_MERGE:'2'.repeat(40),
 B00106_GENERATION3_RELEASE_ID:'generation3-r1',B00106_GENERATION3_OPENAI_MODEL:'gpt-6-astra',B00106_GENERATION3_NODE_BIN:String.raw`C:\Program Files\nodejs\node.exe`,
 B00106_GENERATION3_CONSENT_DEPLOYED_SHA:'4'.repeat(40),B00106_GENERATION3_CONSENT_PR:'560',B00106_GENERATION3_CONSENT_HEAD:'3'.repeat(40),B00106_GENERATION3_CONSENT_BASE_SHA:'2'.repeat(40),
 B00106_GENERATION3_CONSENT_DEADLINE:new Date(now+14400000).toISOString()};
test('G3 runtime is separate from observer and all legacy/global execution lanes',()=>{
 assert.equal(generation3RuntimeConfigured(e,now),true);
 for(const k of G3_RUNTIME_LEGACY_OFF)assert.equal(generation3RuntimeConfigured({...e,[k]:'true'},now),false,k);
 for(const patch of [{APP_ENV:'production'},{NODE_TEST_CONTEXT:'child-v8'},{B00106_GENERATION3_OBSERVER_ENABLED:'true'},
  {B00106_GENERATION3_RESERVATION_ENABLED:'false'},{B00106_GENERATION3_OPENAI_MODEL:'codex'},{B00106_GENERATION3_NODE_BIN:'node'},{B00106_GENERATION3_EXECUTION_ENABLED:'false'},
  {B00106_GENERATION3_RECEIVER_ENABLED:'false'},{AI_TASK_BRIDGE_ACK_TOKEN:e.AI_TASK_BRIDGE_TOKEN},{B00106_GENERATION3_LIFECYCLE_FIXTURE:'false'}])
  assert.equal(generation3RuntimeConfigured({...e,...patch},now),false);
 assert.equal(successorReleaseConfigured(e),false);
});
test('G3 never reuses old code/consent review, wrong HEAD or oversized window; expiry blocks mutation',()=>{
 for(const patch of [{B00106_GENERATION3_RUNTIME_REVIEW_PR:'555'},{B00106_GENERATION3_CONSENT_PR:'549'},
  {B00106_GENERATION3_CONSENT_PR:'559'},{B00106_GENERATION3_CONSENT_HEAD:e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD},
  {B00106_GENERATION3_CONSENT_DEADLINE:new Date(now+14400001).toISOString()}])assert.equal(generation3RuntimeConfigured({...e,...patch},now),false);
 const expired={...e,B00106_GENERATION3_CONSENT_DEADLINE:new Date(now).toISOString()};
 assert.equal(generation3RuntimeConfigured(expired,now),false);
 assert.equal(generation3RuntimeConfigured(expired,now,true),true); // distinct readback only
 assert.equal(isGeneration3RuntimeEnabled(),false);
 assert.throws(()=>generation3RuntimeSettings(),/DEFAULT_OFF/);
});

test('root observer is independent: exact scope without producer, receiver or writer credentials',()=>{
 const {AI_TASK_BRIDGE_TOKEN,AI_TASK_BRIDGE_ACK_TOKEN,...base}=e;
 const root={...base,B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true'};
 assert.equal(generation3RootObserverConfigured(root,now),true);
 assert.equal(generation3RuntimeConfigured(root,now),false);
 assert.equal(generation3RootObserverConfigured({...root,AI_TASK_BRIDGE_TOKEN},now),false);
 assert.equal(generation3RootObserverConfigured({...root,AI_TASK_BRIDGE_ACK_TOKEN},now),false);
 for(const k of ['SUPABASE_DATABASE_URL','SUPABASE_DATABASE_URL_DEV','DATABASE_URL','DATABASE_URL_DEV'])assert.equal(generation3RootObserverConfigured({...root,[k]:'fixture'},now),false);
 for(const k of ['B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED','B00106_LINUX_FIXED_DB_ADAPTER_ENABLED'])assert.equal(generation3RootObserverConfigured({...root,[k]:'false'},now),false);
 for(const k of G3_RUNTIME_LEGACY_OFF)assert.equal(generation3RootObserverConfigured({...root,[k]:'true'},now),false);
 const expired={...root,B00106_GENERATION3_CONSENT_DEADLINE:new Date(now).toISOString()};
 assert.equal(generation3RootObserverConfigured(expired,now),false);
 assert.equal(generation3RootObserverConfigured(expired,now,true),true);
 assert.equal(generation3RootObserverConfigured(e,now),false);
});

test('G3 continuation selects distinct exact reviewed build without substituting native source or extending consent',async()=>{
 const {G3_REPAIR:r}=await import('./b00106-generation3-repair.mjs');
 const {generation3NativeConfig}=await import('./b00106-generation3-runtime-gate.mjs');
 const at=Date.parse(r.deadline)-600000;
 const repair={...e,B00106_GENERATION3_RUNTIME_REVIEW_PR:String(r.priorPr),B00106_GENERATION3_RUNTIME_REVIEW_HEAD:r.priorHead,
  B00106_GENERATION3_RUNTIME_REVIEW_MERGE:r.priorMerge,B00106_GENERATION3_CONSENT_PR:String(r.consentPr),
  B00106_GENERATION3_CONSENT_HEAD:r.consentHead,B00106_GENERATION3_CONSENT_BASE_SHA:r.priorMerge,
  B00106_GENERATION3_CONSENT_DEPLOYED_SHA:r.priorDeployed,B00106_GENERATION3_CONSENT_DEADLINE:r.deadline,
  B00106_GENERATION3_REPAIR_REVIEW_PR:String(r.repairPr),B00106_GENERATION3_REPAIR_REVIEW_HEAD:'5'.repeat(40),B00106_GENERATION3_REPAIR_REVIEW_MERGE:'6'.repeat(40)};
 const selected={...repair,B00106_GENERATION3_CONTINUATION_REVIEW_PR:'574',B00106_GENERATION3_CONTINUATION_REVIEW_HEAD:'7'.repeat(40),B00106_GENERATION3_CONTINUATION_REVIEW_MERGE:'8'.repeat(40)};
 assert.equal(generation3ReviewedBuild(repair),'6'.repeat(40));
 assert.equal(generation3ReviewedBuild(selected),'8'.repeat(40));
 assert.equal(generation3NativeConfig(selected).sourceCommit,r.priorHead);
 assert.equal(generation3RuntimeConfigured(selected,at),true);
 assert.equal(generation3RuntimeConfigured(selected,Date.parse(r.deadline)),false);
 for(const patch of [{B00106_GENERATION3_CONTINUATION_REVIEW_MERGE:undefined},{B00106_GENERATION3_CONTINUATION_REVIEW_MERGE:'6'.repeat(40)},
  {B00106_GENERATION3_REPAIR_REVIEW_HEAD:undefined},{B00106_GENERATION3_CONSENT_DEADLINE:new Date(at+3600000).toISOString()}]){
  assert.equal(generation3ReviewedBuild({...selected,...patch}),null);
  assert.equal(generation3RuntimeConfigured({...selected,...patch},at),false);
 }
});

test('renewal configuration selects only exact forward release with reservation OFF and fresh authorization window',async()=>{
 const {G3_REPAIR:r}=await import('./b00106-generation3-repair.mjs');
 const {generation3RenewalActionAllowed}=await import('./b00106-generation3-runtime.mjs');
 const at=Date.parse('2026-12-23T15:00:00.000Z');
 const cfg={...e,B00106_GENERATION3_RESERVATION_ENABLED:'false',B00106_GENERATION3_RUNTIME_REVIEW_PR:String(r.priorPr),
 B00106_GENERATION3_RUNTIME_REVIEW_HEAD:r.priorHead,B00106_GENERATION3_RUNTIME_REVIEW_MERGE:r.priorMerge,
 B00106_GENERATION3_CONSENT_PR:String(r.consentPr),B00106_GENERATION3_CONSENT_HEAD:r.consentHead,
 B00106_GENERATION3_CONSENT_BASE_SHA:r.priorMerge,B00106_GENERATION3_CONSENT_DEPLOYED_SHA:r.priorDeployed,
 B00106_GENERATION3_CONSENT_DEADLINE:r.deadline,B00106_GENERATION3_REPAIR_REVIEW_PR:String(r.repairPr),
 B00106_GENERATION3_REPAIR_REVIEW_HEAD:'5'.repeat(40),B00106_GENERATION3_REPAIR_REVIEW_MERGE:'6'.repeat(40),
 B00106_GENERATION3_CONTINUATION_REVIEW_PR:'574',B00106_GENERATION3_CONTINUATION_REVIEW_HEAD:'9d2e56791cd4286fe483b491f9ebae2f3ad3e084',
 B00106_GENERATION3_CONTINUATION_REVIEW_MERGE:'9816e9d72b9813dc452719fbd2d628a772f7415e',
 B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_PR:'575',B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_HEAD:'a'.repeat(40),
 B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_MERGE:'b'.repeat(40),B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_PR:'576',
 B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_HEAD:'c'.repeat(40),B00106_GENERATION3_CONTINUATION_RENEWAL_DEADLINE:new Date(at+3600000).toISOString()};
 assert.equal(generation3ReviewedBuild(cfg),'b'.repeat(40));
 assert.equal(generation3RuntimeConfigured(cfg,at),true); // configuration only, no authority
 assert.equal(generation3RuntimeConfigured(cfg,Date.parse(cfg.B00106_GENERATION3_CONTINUATION_RENEWAL_DEADLINE)),false);
 for(const bad of [{B00106_GENERATION3_RESERVATION_ENABLED:'true'},{B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_HEAD:undefined},
 {B00106_GENERATION3_CONSENT_DEADLINE:cfg.B00106_GENERATION3_CONTINUATION_RENEWAL_DEADLINE},{APP_ENV:'production'}])
  assert.equal(generation3RuntimeConfigured({...cfg,...bad},at),false);
 for(const bad of ['reserve','claim-initial','unknown'])assert.equal(generation3RenewalActionAllowed(bad),false);
 assert.equal(generation3RenewalActionAllowed('continue-native-noeffect'),true);
});
