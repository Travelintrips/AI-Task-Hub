// Network-free tests. All positive reviews are on dummy identifiers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {createHash,randomBytes} from 'node:crypto';
import {inspect,checkReading} from './b00106-review-447.mjs';
import {checkRuntime,inReadOnly} from './b00106-review-447-reader.mjs';
import {inspectArchivalReviewStatement} from './b00106-archival-admin-authority.mjs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

const script=new URL('./b00106-review-447.mjs',import.meta.url);
const reader=new URL('./b00106-review-447-reader.mjs',import.meta.url);
const source=readFileSync(script,'utf8'),readerCode=readFileSync(reader,'utf8');
const scope=JSON.parse(readFileSync(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url)));
const proposal=JSON.parse(readFileSync(new URL('../../docs/ops/b00106-archival-policy-proposal.json',import.meta.url)));
const head='7a7cca9f6d397b8bedb8810de13cc4ebebdd2c96',base='ff55d9e1c5904970835a324a87e2694899ee1060';
const repo={full_name:'Travelintrips/AI-Task-Hub'},me={id:731,login:'test-person',type:'User'};
const now='2026-12-16T11:04:05.000Z';
const item={id:7,state:'APPROVED',commit_id:head,body:'',user:me,author_association:'COLLABORATOR',submitted_at:now};
const empty={id:6,state:'APPROVED',commit_id:head,body:'',user:me,author_association:'COLLABORATOR',submitted_at:now};
const names=['AI Task DEV test, typecheck, build','B00106 actual Linux OS and PostgreSQL 17 composition'];
function prData(){
 return structuredClone({pr:{number:447,state:'open',merged:false,draft:false,base:{ref:'develop',repo,sha:base},
  head:{repo,sha:head},user:{login:'Travelintrips'}},reviews:[empty,item],
  checks:{total_count:2,check_runs:names.map((name,i)=>({name,head_sha:head,app:{slug:'github-actions'},
  status:'completed',conclusion:'success',details_url:'https://github.com/Travelintrips/AI-Task-Hub/actions/runs/1/job/'+(i+1)}))}});
}
const expected={policySha256:evidenceHash(proposal),scopeSha256:evidenceHash(scope),successorId:scope.successorId,
 archiveFileSha256:scope.initialArchiveFileSha256,journalFileSha256:scope.coordinatorJournalFileSha256,
 jobSha256:scope.expectedJobSha256,eventsSha256:scope.expectedEventsSha256,confirmationRecordSha256:scope.originalConfirmationRecordSha256};
const nonce='e'.repeat(64);
function reading(){
 return {version:1,nonce,examinerId:String(me.id),head,observed:now,environment:'CST-DEV',decision:'HOLD',
  status:'RUNNING',expired:true,eventCount:2,archiveCount:8,...expected};
}
const flags={APP_ENV:'development',NODE_ENV:'development',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true',
 B00106_REVIEW_447_READ_ONLY:'true',B00106_REVIEW_447_EXAMINER_ID:String(me.id),PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',
 B00106_SUCCESSOR_REVIEW_PR:'438',B00106_SUCCESSOR_REVIEW_MERGE:scope.originalMergeSha,
 B00106_SUCCESSOR_REVIEW_HEAD:scope.originalCandidateSha,AI_TASK_DEV_B00106_WORKER_EXECUTE:'false',
 AI_TASK_DEV_B00106_EXECUTE:'false',AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',
 B00106_SUCCESSOR_COORDINATOR_ENABLED:'false',B00106_SUCCESSOR_RECEIVER_EXECUTE:'false',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:'false'};

test('two approvals without evidence count only as technical review',()=>{
 assert.deepEqual(inspect(prData()),{approved:true,existing:null,author:'Travelintrips'});
});
for(const [name,change] of Object.entries({
 head:d=>d.pr.head.sha=base,base:d=>d.pr.base.sha=head,target:d=>d.pr.base.ref='main',
 automaticMerge:d=>d.pr.auto_merge={enabled_by:{}},draft:d=>d.pr.draft=true,
 objection:d=>d.reviews.push({...item,id:9,state:'CHANGES_REQUESTED',user:{...me,login:'someone-else'}}),
 missingCheck:d=>d.checks.check_runs.pop(),duplicateCheck:d=>d.checks.check_runs[1]=d.checks.check_runs[0],
 staleCheck:d=>d.checks.check_runs[0].head_sha=base,failure:d=>d.checks.check_runs[0].conclusion='failure',
 incomplete:d=>d.reviews=Array(100).fill(item)
}))test('reject '+name,()=>{const d=prData();change(d);assert.throws(()=>inspect(d))});
test('all pinned comparison values match the actual contract, without creating a real review',()=>{
 assert.deepEqual(checkReading(reading(),nonce,me.id,Date.parse(now)),expected);
 for(const v of Object.values(expected))assert(!source.includes(v));
});
for(const [key,value] of Object.entries({nonce:'f'.repeat(64),examinerId:'5',head:base,version:2,decision:'PASS',
 status:'FAILED',expired:false,environment:'PROD',eventCount:3,archiveCount:7,extra:true,
 observed:'2026-12-16T11:04:07.000Z',...Object.fromEntries(Object.keys(expected).map(k=>[k,'mismatch']))}))
 test('reject data drift '+key,()=>assert.throws(()=>checkReading({...reading(),[key]:value},nonce,me.id,Date.parse(now))));
test('no replay of a previous reading',()=>assert.throws(()=>checkReading(reading(),nonce,me.id,Date.parse(now)+15001)));
test('all existing safeguards must stay in place',()=>{
 checkRuntime(flags);
 for(const k of Object.keys(flags))assert.throws(()=>checkRuntime({...flags,[k]:undefined}));
 for(const k of ['B00106_ARCHIVAL_ADMIN_ENABLED','B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED',
  'B00106_SUCCESSOR_DISPOSABLE_REGISTRY','B00106_ARCHIVAL_DISPOSITION_FIXTURE','NODE_TEST_CONTEXT','CI'])
  assert.throws(()=>checkRuntime({...flags,[k]:'true'}));
});
for(const failure of ['none','query','rollback','client','close'])test('read-only transaction and cleanup '+failure,async()=>{
 const calls=[];let listener;
 const c={on(event,f){listener=f},async end(){calls.push('end');if(failure==='close')throw Error()},
  async query(s){calls.push(s);if(s==='ROLLBACK'&&failure==='rollback')throw Error()}};
 const work=()=>inReadOnly(c,async x=>{await x.query('SELECT 1');if(failure==='client')listener();
  if(failure==='query')throw Error();return 1});
 if(failure==='none')assert.equal(await work(),1);else await assert.rejects(work);
 assert.deepEqual(calls,['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',"SET LOCAL TIME ZONE 'UTC'",'SELECT 1','ROLLBACK','end']);
});
test('CLI has no unattended review option or input file',()=>{
 for(const [file,args] of [[script,['--review']],[script,['--yes']],[script,['--file','example']],[reader,[]]]){
  const r=spawnSync(process.execPath,[fileURLToPath(file),...args],{env:{CI:'1'},encoding:'utf8',timeout:3000});
  assert.equal(r.status,1);assert.match(r.stdout+r.stderr,/HOLD/);
 }
});
test('server has no publication, shell, OTP issue or database mutation path',()=>{
 assert(!/child_process|connectSuccessorRuntimeWriter|\.query\(['"](?:INSERT|UPDATE|DELETE|COMMIT)|\bfetch\(|github\.com|SUPABASE_DATABASE_URL/.test(readerCode));
 assert(readerCode.includes('requireSuccessorObserverScope(client)')&&readerCode.includes('requireParentDatabaseFence(client)'));
});

// Execute the actual CLI control flow with synthetic pins, a sealed set of
// in-memory ports and no imports. Even an unexpected command cannot run.
const fake=Object.fromEntries(Object.keys(expected).map(k=>[k,'TEST-ONLY-'+k]));
const mockPins=Object.fromEntries(Object.entries(fake).map(([k,v])=>[k,evidenceHash(k+'|'+v)]));
const sandboxCode=source.slice(source.indexOf("const repo="),source.indexOf("if(process.argv[1]"))
 .replace(/const pins=Object\.freeze\(\{[\s\S]*?\}\);/,'const pins=Object.freeze('+JSON.stringify(mockPins)+');');
assert(sandboxCode.includes('const pins=Object.freeze('+JSON.stringify(mockPins)+');'));
const app=sandboxCode.replaceAll('export function','function')+'\nrun()';
async function simulate(mode='ok',previous=null){
 const d=prData(),calls=[],prompts=[],outputs=[],sent=[];
 if(previous)d.reviews.push(previous);
 let users=0,reads=0,passes=0;
 const reply=x=>JSON.stringify(x);
 const command=(bin,args,options)=>{
  calls.push(bin);
  if(bin==='ssh'){
   reads++;assert.equal(args.at(-1),'b00106-review-read');
   assert(!options.env.GH_TOKEN);assert(!options.env.GITHUB_TOKEN);
   assert.match(options.input,/^[0-9a-f]{64}\n$/);
   if(mode==='observerOff')throw Error('private');
   return reply({...reading(),...fake,nonce:options.input.trim(),observed:new Date().toISOString(),
    ...(reads===2&&mode==='drift'?{jobSha256:'changed'}:{})});
  }
  assert.equal(bin,'gh');
  const method=args[args.indexOf('--method')+1],path=args[args.indexOf('--method')+2];
  if(method==='POST'){
   assert.equal(path,'repos/Travelintrips/AI-Task-Hub/pulls/447/reviews');
   sent.push(JSON.parse(options.input));
   if(mode==='unknown')throw Error('private');
   return reply({...item,id:21,body:sent[0].body});
  }
  assert.equal(method,'GET');
  if(path==='user'){users++;return reply(mode==='author'?{...me,login:'Travelintrips'}:mode==='switch'&&users===2?{...me,id:55}:me)}
  if(path.endsWith('/permission'))return reply({user:me,permission:mode==='noAccess'?'none':'write'});
  if(path.endsWith('/pulls/447')){passes++;if(mode==='newHead'&&passes===2)d.pr.head.sha=base;return reply(d.pr)}
  if(path.endsWith('/reviews?per_page=100')){
   if(mode==='objection'&&passes===2)d.reviews.push({...item,id:23,state:'CHANGES_REQUESTED'});
   return reply(d.reviews);
  }
  if(path.includes('/check-runs?'))return reply(d.checks);
  throw Error('unexpected command');
 };
 const context={createHash,randomBytes,execFileSync:command,AbortSignal:{timeout:()=>undefined},
  process:{argv:['node','dummy',mode==='status'?'--status':'--review'],stdin:{isTTY:true},stdout:{isTTY:true},env:{GH_TOKEN:'not-sent'},geteuid:()=>1000},
  createInterface:()=>({question:async q=>{prompts.push(q);return mode==='cancel'?'':'SETUJU 447'},close(){}}),
  console:{log:x=>outputs.push(x)}};
 let error;
 try{await runInNewContext(app,context)}catch(e){error=e.message}
 assert(!outputs.join('').includes('private')&&!outputs.join('').includes('CST_B00106_ARCHIVAL_EVIDENCE_REVIEW_V1'));
 return {sent,reads,prompts,outputs,error};
}
for(const mode of ['author','switch','noAccess','observerOff','drift','newHead','objection','status','cancel']){
 test('zero submissions for '+mode,async()=>{
  const r=await simulate(mode);
  assert.equal(r.sent.length,0);if(['cancel','status'].includes(mode))assert(!r.error);else assert(r.error);
  if(['author','noAccess','status'].includes(mode))assert.equal(r.reads,0);
 });
}
test('explicit decision only, V1 schema and no repeat on next run',async()=>{
 const r=await simulate();
 assert.equal(r.error,undefined);assert.equal(r.sent.length,1);assert.equal(r.prompts.length,1);assert.equal(r.reads,2);
 const post=r.sent[0];assert.equal(post.commit_id,head);assert.equal(post.event,'APPROVE');
 const v=JSON.parse(post.body);
 assert.deepEqual(Object.keys(v).sort(),[...Object.keys(fake),'kind','decision','independentlyExaminedArchiveAndLedger',
  'nativeOriginAuthenticated','grantsAck','grantsExecution','grantsClaim','grantsResult'].sort());
 for(const k of Object.keys(fake))assert.equal(v[k],fake[k]);
 assert.equal(v.independentlyExaminedArchiveAndLedger,true);assert.equal(v.decision,'ACCEPT_ARCHIVAL_DISPOSITION_ONLY');
 for(const k of ['grantsClaim','grantsAck','grantsExecution','grantsResult','nativeOriginAuthenticated'])assert.equal(v[k],false);
 const record={...item,id:21,body:post.body};
 const next=await simulate('ok',record);assert.equal(next.prompts.length+next.sent.length+next.reads,0);
 assert.match(next.outputs.join(''),/sudah tercatat/);
 // A dummy acceptance never validates against actual production or DEV facts.
 assert.throws(()=>inspectArchivalReviewStatement({authority:{scope,approval:{reviewHead:head,issuedAt:now,
   reviewStatementSha256:evidenceHash(v)}},review:{reviewId:'21',headSha:head,state:'APPROVED',
   author:'Travelintrips',reviewer:me.login,reviewedAt:now},record}),/ARCHIVAL_EVIDENCE_REVIEW_REQUIRED/);
});
test('uncertain GitHub result is never retried',async()=>{
 const r=await simulate('unknown');assert.equal(r.sent.length,1);assert.match(r.error,/belum pasti/);
});

// Reader integration. All DB, clock, file and TLS ports below are in-memory.
// Synthetic inputs cannot be used by either the CLI or the GitHub validator.
const readerFlow=readerCode.slice(readerCode.indexOf('const role='),readerCode.indexOf('if(process.argv[1]'))
 .replaceAll('export function','function').replaceAll('export async function','async function')
 .replace(/const \{connectB00106ApprovalReader\}=await import\([^;]+\);/,'')
 .replace('807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa',evidenceHash('unit-ca'));
async function collect(mode){
 const parent='unit-parent',action='unit-action',journalState={steps:{failure:{error:'test-err',requestedAt:now}}};
 const config={sourceCommit:'sample-code'},plan={config,successorId:'sample-id',candidateSha:'sample-code',mergeSha:'sample-merge'};
 const parsed={native:{display:false},artifact:{exitCode:65}},observed={observation:{code:65}};
 const filesSha256=Object.fromEntries(Array.from({length:8},(_,i)=>['sample-'+i,evidenceHash(String(i))]));
 const packet={parsed,observed,filesSha256,bundleSha256:evidenceHash('archive')};
 const inputHash=evidenceHash({native:parsed.native,observation:observed.observation,leaseFenceHash:'test-fence'});
 journalState.steps.failure.inputHash=evidenceHash({inputHash,bundleSha256:packet.bundleSha256});
 const receipt={confirmed_at:new Date(now),job_id:parent,action,snapshot_sha256:'manifest',candidate_sha:'sample-code',
  ticket_sha256:'private-test-field'};
 const digest=evidenceHash({...receipt,confirmed_at:now});
 const s={environment:'CST-DEV',successorId:plan.successorId,originalCandidateSha:plan.candidateSha,originalMergeSha:plan.mergeSha,
  originalConfigSha256:evidenceHash(config),protectedPlanFileSha256:evidenceHash(JSON.stringify(plan)),
  coordinatorJournalFileSha256:evidenceHash(JSON.stringify(journalState)),initialArchiveFileSha256:evidenceHash('{}'),
  initialFilesSha256:filesSha256,initialBundleSha256:packet.bundleSha256,oldLeaseFenceSha256:'test-fence',
  failureIntentSha256:journalState.steps.failure.inputHash,failedRequestError:'test-err',failedRequestAt:now,
  originalAuthorizationManifestSha256:'manifest',originalConfirmationRecordSha256:digest};
 const policy={previousScopeSha256:evidenceHash(s),successorId:s.successorId,liveApplyAuthorized:false};
 const env={...flags,B00106_DB_CA_PEM:'-----BEGIN CERTIFICATE-----test',B00106_SUCCESSOR_REVIEW_HEAD:s.originalCandidateSha,B00106_SUCCESSOR_REVIEW_MERGE:s.originalMergeSha};
 const role='ai_task_b00106_owner_approval_reader_dev';
 const log=[];
 function db(type){
  return {on(){},connection:{stream:{authorized:true}},end(){log.push(type+'/end')},
   async query(sql,args){
    log.push(type+'/'+sql.split(' ')[0]);
    if(['BEGIN','SET','ROLLBACK'].includes(sql.split(' ')[0]))return;
    assert.match(sql,/^SELECT /);assert(!/\b(COMMIT|UPDATE|INSERT|DELETE|DROP|TRUNCATE TABLE)\b/i.test(sql.replaceAll(/'[^']*'/g,'')));
    if(type==='obs'){
     assert.equal(args[0],s.successorId);
     return {rowCount:1,rows:[{id:s.successorId,observed:new Date(now),job:'sample-job',events:'sample-events',
       status:'RUNNING',expired:true,count:2,confirmation:mode==='claimDrift'?'bad':digest}]};
    }
    if(sql.includes('FROM pg_roles'))return {rowCount:1,rows:[{actor:role,login:role,ro:true,rr:true,scoped:true,
      restricted:mode!=='rights',tls:mode!=='tls'}]};
    assert(sql.includes('b00106_recovery_otp_confirmations'));assert.equal(args[0],parent);assert.equal(args[1],action);
    return {rowCount:mode==='multiple'?2:1,rows:[{...receipt,...(mode==='ledgerDrift'?{ticket_sha256:'changed'}:{})}]};
   }};
 }
 let archives=0;
 const context={s,policy,process:{env},head,parent,SUCCESSOR_ACTION:action,root:'/unit',hash:evidenceHash,
  ACTUAL_SCOPE_SHA:evidenceHash(s),ARCHIVAL_POLICY_SHA:evidenceHash(policy),
  readSuccessorRootProtectedFile:async p=>{
   if(p.endsWith('plan.json'))return JSON.stringify(plan);
   if(p.endsWith('state.json'))return JSON.stringify(journalState);
   return (++archives===2&&mode==='archiveDrift')?'{"changed":true}':'{}';
  },
  X509Certificate:class{ca=true;verify(){return true}validFrom='2020-01-01';validTo='2099-01-01';raw='unit-ca'},
  inspectSuccessorNativePhase:()=>packet,connectAuthenticatedB00106ObserverClient:async()=>db('obs'),
  requireSuccessorObserverScope:async()=>{if(mode==='scope')throw Error('scope')},
  requireParentDatabaseFence:async()=>{if(mode==='fence')throw Error('fence')},
  compareSnapshot:r=>{if(!r.tls||!r.off)throw Error('guards')},
  connectB00106ApprovalReader:async()=>db('v4'),nonce};
 let output,error;
 try{output=await runInNewContext(readerFlow+'\nreadEvidence(nonce)',context)}catch(e){error=e.message}
 return {output,error,log};
}
test('two isolated readers close, only minimal facts leave the server',async()=>{
 const r=await collect('ok');
 assert.equal(r.error,undefined);
 assert.equal(r.output.decision,'HOLD');assert.equal(r.output.archiveCount,8);
 assert.equal(r.output.nonce,nonce);assert.equal(r.output.examinerId,String(me.id));
 assert(!/private-test-field|ticket_sha256|independentlyExamined|grants|APPROVE/.test(JSON.stringify(r.output)));
 assert.deepEqual(r.log,['obs/BEGIN','obs/SET','obs/SELECT','v4/BEGIN','v4/SET','v4/SELECT','v4/SELECT','v4/ROLLBACK','v4/end','obs/ROLLBACK','obs/end']);
});
for(const mode of ['scope','fence','claimDrift','multiple','ledgerDrift','archiveDrift','rights','tls']){
 test('reader returns nothing on '+mode,async()=>{
  const r=await collect(mode);assert(r.error);assert.equal(r.output,undefined);
  assert(r.log.includes('obs/ROLLBACK')&&r.log.includes('obs/end'));
  if(r.log.includes('v4/BEGIN'))assert(r.log.includes('v4/ROLLBACK')&&r.log.includes('v4/end'));
 });
}
