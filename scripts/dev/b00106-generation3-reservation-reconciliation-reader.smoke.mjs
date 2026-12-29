import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const base='scripts/dev/b00106-generation3-reservation-reconciliation-reader';
const sample=vm.runInNewContext(readFileSync(base+'.test.mjs','utf8').split("test('historical")[0].split('const now=')[1].replace(/^/,'const now=')+'sample');
const now=Date.parse(sample.observedAt);
class Clock extends Date{constructor(t=now){super(t)}static now(){return now}}
let trace=[],fail='',drift=0;
const repo={full_name:'Travelintrips/AI-Task-Hub'};
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const env={APP_ENV:'development',NODE_ENV:'development',PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',AI_TASK_DEV_B00106_ADMIN_HOLD:'true',B00106_INCIDENT_589_READ_ONLY:'true',B00106_GITHUB_APP_REVIEW_AUTH_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true',INCIDENT_HEAD:'4ed4df693b11a95454bd4d4e3c35c6d812e01ab9',INCIDENT_PR:'598'};
for(const k of ['AI_DISPATCHER_ENABLED','AI_DEV_SAFE_WORKERS_ENABLED','AI_PRODUCTION_WORKERS_ALLOWED','B00106_GENERATION3_RUNTIME_ENABLED','B00106_GENERATION3_EXECUTION_ENABLED','B00106_GENERATION3_RECEIVER_ENABLED','B00106_GENERATION3_RESERVATION_ENABLED'])env[k]='false';
const pr={number:598,user:{login:'Travelintrips'},draft:false,state:'open',merged:false,changed_files:8,base:{repo,ref:'develop',sha:sample.merge},head:{repo,ref:'review/b00106-589-integrate-597',sha:env.INCIDENT_HEAD}};
const a={state:'APPROVED',user:{id:343134351,login:'bizportal',type:'User'},commit_id:env.INCIDENT_HEAD,submitted_at:sample.observedAt,author_association:'COLLABORATOR'};
const files=[base+'.mjs',base+'.test.mjs','docs/ops/b00106-589-reconciliation.json',...[".github/workflows/b00106-reservation-reconciliation.yml", "scripts/dev/b00106-generation3-reservation-reconciliation-pg17.sh", "scripts/dev/b00106-generation3-reservation-reconciliation.mjs", "scripts/dev/b00106-generation3-reservation-reconciliation.test.mjs", "scripts/dev/b00106-generation3-reservation-reconciliation-reader.smoke.mjs"]].map(filename=>{const b=readFileSync(filename);return {filename,status:'added',sha:createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')}});
const context=vm.createContext({URL,Date:Clock,AbortSignal,process:{platform:'linux',geteuid:()=>0,env},
 fetch:async(url,o)=>{
 assert.equal(o.redirect,'error');
 return {ok:true,headers:{get:()=>null},json:()=>url.endsWith('/598')?pr:url.includes('/reviews?')?[a]:url.includes('/files?')?files:url.endsWith('/587')?{head:{sha:sample.approvalHead},base:{sha:sample.base}}:url.endsWith('/589')?{number:589,merged:true,draft:false,base:{ref:'develop',sha:sample.base,repo},head:{repo,sha:sample.head},merge_commit_sha:sample.merge}:url.endsWith('develop')?{commit:{sha:++drift===2&&fail==='branch'?'bad':sample.merge}}:{}};
 }});
const mocks={reconcileExistingReservationInTransaction:async c=>{
 await c.query('SELECT');
 return {decision:'HOLD',remainingAttempts:0,successorId:sample.id,reservationSha256:sample.reservation,
 observedAt:sample.observedAt,finalAckVerified:false,externalEffectsExcluded:false,grantsClaim:false,
 grantsReservation:false,grantsExecution:false,grantsResult:false,grantsAck:fail==='grant',commitOutcome:'UNDETERMINED'};
},join,readFileSync,createHash:alg=>({update:key=>sample.hashes[key]?{digest:()=>sample.hashes[key]}:createHash(alg).update(key)}),execFileSync:(cmd,args)=>args[0]==='inspect'?JSON.stringify(['AI_TASK_DEV_B00106_ADMIN_HOLD=true','B00106_GENERATION3_RUNTIME_ENABLED=false']):sample.build+'\n',
 generation3RootObserverConfigured:()=>true,generation3ContinuationRenewalSettings:()=>sample,
 inspectGeneration3ContinuationRenewal:()=>{},readIndependentDevHoldReview:()=>({reviewer:'bizportal'}),
 readB00106GithubAppReviewToken:()=>true,readSuccessorRootProtectedFile:path=>path.endsWith('custody.json')?Buffer.from('{}\n'):path.split('/').pop(),SUCCESSOR_ACTIVATION_ROOT:'/fake',
 inspectIndependentDevMergeChecks:()=>{},canonicalJson:JSON.stringify,inspectGeneration3RecoveryCustody:()=>({}),generation3Identity:()=>({bridgeJobId:sample.id}),
 readGeneration3ConsumptionInTransaction:()=>({receiptId:'1b0c7f86-eb73-483d-8542-992b9f0f8ea8',replacementId:sample.id}),
 requireParentDatabaseFence:()=>{},G3_STATE_SQL:'SELECT',
 connectAuthenticatedB00106ObserverClient:()=>({query:sql=>{if(sql.includes('pg_roles'))return {rowCount:1,rows:[{name:'ai_task_b00106_observer_dev',ro:'on',expiry:new Date('2026-12-24T17:00:00Z')}]};trace.push(sql);if(sql==='SELECT'&&fail==='query')throw Error('query');
 return {rowCount:1,rows:[{id:sample.id,identityCount:1,observedAt:new Clock(),status:'RUNNING',eventCount:2}]}},end:()=>trace.push('end')})};
const dep=new vm.SyntheticModule(Object.keys(mocks),function(){for(const [k,v] of Object.entries(mocks))this.setExport(k,v)},{context});
await dep.link(()=>{});await dep.evaluate();
const m=new vm.SourceTextModule(readFileSync(base+'.mjs','utf8'),{context,initializeImportMeta:m=>m.url=pathToFileURL(base+'.mjs').href,importModuleDynamically:()=>dep});
await m.link(()=>dep);await m.evaluate();
for(fail of ['','query','branch','grant']){
 trace=[];drift=0;
 const p=m.namespace.readIncident589();
 if(fail)await assert.rejects(p);else assert.equal((await p).reconciliation.commitOutcome,'UNDETERMINED');
 assert.deepEqual(trace,['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY','SELECT','ROLLBACK','end']);
 console.log('PASS',fail||'snapshot');
}
