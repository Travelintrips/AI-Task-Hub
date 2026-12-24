import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectIncident589,readIncident589} from './b00106-generation3-reservation-reconciliation-reader.mjs';
const now=Date.parse('2026-12-24T14:30:00Z');
const previous='155d683503706e147cd6f927f48aa83e31e8b062';
const current='da85faf950d3a108f9e32ac3c8271ad8ec9d5ee5';
const sample={
 release:{prNumber:586,mergeSha:previous,candidateSha:'c7848d4cff46b1d38d4821f1c42c248304f64cbb'},
 prNumber:587,approvalHead:'fa584f7e9872d888051c17e7c73ff96ac6bf2902',deadline:'2026-12-24T13:00:00.000Z',
 base:previous,head:'964b407d2903497d149975e794e97dbff4e0a667',merge:current,develop:current,build:current,
 id:'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',reservation:'83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879',
 hashes:{
 'state.json':'f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836',
 'native-continuation-transport.json':'7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17',
 'native-continuation-transport-recovery.json':'996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0'},
 observedAt:new Date(now).toISOString()
};
test('historical consent remains spent',()=>{
 const p=inspectIncident589(sample,now);
 assert.equal(p.remainingAttempts,0);
 assert.equal(p.historicalMerge,previous);
 assert.equal(p.observedRelease,current);
 for(const k of ['Claim','Reservation','Execution','Result','Ack'])assert.equal(p['grants'+k],false);
});
for(const key of Object.keys(sample))test('reject drift '+key,()=>{
 assert.throws(()=>inspectIncident589({...sample,[key]:null},now));
});
for(const key of Object.keys(sample.hashes))test('reject journal drift '+key,()=>{
 assert.throws(()=>inspectIncident589({...sample,hashes:{...sample.hashes,[key]:'0'.repeat(64)}},now));
});
test('reject duplicate transport evidence',()=>assert.throws(()=>inspectIncident589({...sample,hashes:{...sample.hashes,extra:'copy'}},now)));
test('cannot rebind #587 to #589',()=>assert.throws(()=>inspectIncident589({...sample,release:{...sample.release,mergeSha:current}},now)));
for(const delta of [-1,15000,NaN])test('reject clock '+delta,()=>assert.throws(()=>inspectIncident589(sample,now+delta)));
import {inspectWindow,inspectApproval} from './b00106-generation3-reservation-reconciliation-reader.mjs';
const end=Date.parse('2026-12-24T17:00:00Z');
for(const at of [Date.parse(sample.deadline)-1,end,end+1])test('reject time outside four hours '+at,()=>assert.throws(()=>inspectIncident589({...sample,observedAt:new Date(at).toISOString()},at)));
const env={APP_ENV:'development',NODE_ENV:'development',PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',AI_TASK_DEV_B00106_ADMIN_HOLD:'true',B00106_INCIDENT_589_READ_ONLY:'true',B00106_GITHUB_APP_REVIEW_AUTH_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true',INCIDENT_HEAD:'b'.repeat(40),INCIDENT_PR:'598'};
for(const k of ['AI_DISPATCHER_ENABLED','AI_DEV_SAFE_WORKERS_ENABLED','AI_PRODUCTION_WORKERS_ALLOWED','B00106_GENERATION3_RUNTIME_ENABLED','B00106_GENERATION3_EXECUTION_ENABLED','B00106_GENERATION3_RECEIVER_ENABLED','B00106_GENERATION3_RESERVATION_ENABLED'])env[k]='false';
test('read only scope',()=>{inspectWindow(env,now);assert.throws(()=>inspectWindow(env,end));for(const k of Object.keys(env))assert.throws(()=>inspectWindow({...env,[k]:'invalid'},now));for(const k of ['DATABASE_URL','AI_TASK_BRIDGE_TOKEN','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED'])assert.throws(()=>inspectWindow({...env,[k]:'x'},now))});
const repo={full_name:'Travelintrips/AI-Task-Hub'};
const pr={user:{login:'Travelintrips'},draft:false,state:'open',merged:false,changed_files:8,base:{repo,ref:'develop',sha:current},head:{repo,ref:'review/b00106-589-integrate-597',sha:env.INCIDENT_HEAD}};
const a={state:'APPROVED',user:{id:343134351,login:'bizportal',type:'User'},commit_id:env.INCIDENT_HEAD,submitted_at:sample.observedAt,author_association:'COLLABORATOR'};
test('only independent exact head within window',()=>{
 const verify=(r,p=pr)=>inspectApproval(p,r,env.INCIDENT_HEAD,now);
 verify([a]);
 for(const r of [[],[{...a,commit_id:previous}],[{...a,submitted_at:'2026-12-24T12:55:12Z'}],[a,{...a,state:'DISMISSED'}],[a,{...a,state:'CHANGES_REQUESTED'}]])assert.throws(()=>verify(r));
 assert.throws(()=>verify([a],{...pr,user:a.user}));
});
test('no parameters or test-context live reads',async()=>{
 await assert.rejects(readIncident589(sample));
 await assert.rejects(readIncident589());
});
