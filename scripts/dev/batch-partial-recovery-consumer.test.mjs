import test from 'node:test';
import assert from 'node:assert/strict';
import { DELL_RECOVERY_WORKER, apiClient, executeRecovery, parseRecoveryReport, recoveryConfiguration, b00104ContinuationPlan } from './batch-partial-recovery-consumer.mjs';
import { B00104_BATCH_ID, readCheckpointProof } from '../../artifacts/api-server/src/lib/b00104-worker-evidence.mjs';
import { proofFixture,functionalFixture,receiptFixture } from './b00104-evidence-fixture.mjs';

const batchId='11111111-1111-4111-8111-111111111111';
const jobKey='B001-04';
const bridgeId='22222222-2222-4222-8222-222222222222';
const lease='33333333-3333-4333-8333-333333333333';
const runId='44444444-4444-4444-8444-444444444444';
const sessionId='55555555-5555-4555-8555-555555555555';
const receiptId='66666666-6666-4666-8666-666666666666';
const when=Date.parse('2026-12-01T00:00:00Z');
const callback='synthetic-linked-callback';
const config={owner:DELL_RECOVERY_WORKER};
function report(outcome='PASS') {
 return {status:'ok',runId,result:{payloads:[{text:JSON.stringify({outcome,summary:'Synthetic isolated worker report',evidence:['fixture-only:evidence-reference']})}],meta:{agentMeta:{terminalReceipt:{runId,turnId:runId,sessionId,terminalDisposition:'visible',rerouted:false,successfulToolNames:['fixture_test_tool']}}}}};
}
function fixture(options={}) {
 const calls=[];
 const preflight={batchId,scope:'CST-DEV-BATCH-RECOVERY-READ-ONLY',workerId:DELL_RECOVERY_WORKER,jobs:[{jobKey,batchStatus:'PARTIAL',recoveryEligible:true}]};
 const task={id:bridgeId,batch_id:batchId,job_key:jobKey,owner:DELL_RECOVERY_WORKER,status:'RUNNING',lease_token:lease,lease_until:new Date(when+600000).toISOString(),expected_callback_id:callback,title:'Synthetic resume',checkpoint:'continue from checkpoint two',evidence:['old evidence preserved']};
 options.preflight?.(preflight);options.task?.(task);
 const request=async(method,path,body,opts)=>{
  if(method==='GET'){calls.push({step:'preflight'});return preflight;}
  if(path.endsWith('/recovery-claim')){calls.push({step:'claim',body});return {accepted:true,scope:'CST-DEV-BATCH-RECOVERY',task};}
  assert.ok(path.endsWith('/recovery-result'),'only scoped recovery result may be written');
  calls.push({step:'result',body,opts});
  return {accepted:true,status:'WAITING_FOR_ACK',receiptId,callbackId:callback};
 };
 const runOpenClaw=async(args)=>{
  if(args[0]==='agents'){calls.push({step:'agents'});return [{id:'gpt02-dev',model:'openai/existing-model'}];}
  calls.push({step:'execute',args,prompt:JSON.parse(args[args.indexOf('--message')+1])});
  return options.report??report();
 };
 return {calls,task,run:()=>executeRecovery({batchId,jobKey,config,request,runOpenClaw,now:()=>when})};
}

test('claims before execution, preserves checkpoint and callback, returns only WAITING_FOR_ACK',async()=>{
 const f=fixture();const result=await f.run();
 assert.deepEqual(f.calls.map(c=>c.step),['preflight','agents','claim','execute','result']);
 const execution=f.calls.find(c=>c.step==='execute');
 assert.equal(execution.prompt.checkpoint,f.task.checkpoint);assert.deepEqual(execution.prompt.existingEvidence,f.task.evidence);
 assert.equal(execution.prompt.bridgeJobId,bridgeId);assert.equal(execution.prompt.callbackId,callback);
 const sent=f.calls.find(c=>c.step==='result');assert.equal(sent.body.callbackId,callback);assert.equal(sent.body.leaseToken,lease);
 assert.equal(sent.body.eventId,'recovery-result:'+runId);assert.equal(sent.opts.retryResult,true);
 assert.equal(JSON.parse(sent.body.resultSummary).openclawRunId,runId);
 assert.equal(result.status,'WAITING_FOR_ACK');assert.equal(result.receiverAckRequired,true);
});
test('VPS-bound recovery credential fails before claim and before OpenClaw',async()=>{
 const f=fixture({preflight:p=>p.workerId='openclaw-vps-main-recovery'});
 await assert.rejects(f.run,/RECOVERY_WORKER_IDENTITY_NOT_AUTHORIZED/);assert.deepEqual(f.calls.map(c=>c.step),['preflight']);
});
for(const status of ['PENDING','PASS','FAILED','BLOCKED'])test(status+' never enters the PARTIAL recovery runner',async()=>{
 const f=fixture({preflight:p=>p.jobs[0].batchStatus=status});await assert.rejects(f.run,/RECOVERY_NOT_ELIGIBLE/);
 assert.equal(f.calls.length,1);
});
test('active lease or ambiguous preflight does not claim',async()=>{
 const active=fixture({preflight:p=>p.jobs[0].recoveryEligible=false});await assert.rejects(active.run,/RECOVERY_NOT_ELIGIBLE/);
 const duplicate=fixture({preflight:p=>p.jobs.push({...p.jobs[0]})});await assert.rejects(duplicate.run,/RECOVERY_NOT_ELIGIBLE/);
 assert.equal(active.calls.length,1);assert.equal(duplicate.calls.length,1);
});
test('missing linked callback fails before executing OpenClaw',async()=>{
 const f=fixture({task:t=>delete t.expected_callback_id});await assert.rejects(f.run,/INVALID_RECOVERY_CLAIM_RECEIPT/);
 assert.deepEqual(f.calls.map(c=>c.step),['preflight','agents','claim']);
});
test('short or expired lease fails before executing OpenClaw',async()=>{
 const f=fixture({task:t=>t.lease_until=new Date(when+30000).toISOString()});await assert.rejects(f.run,/INVALID_RECOVERY_CLAIM_RECEIPT/);
 assert.ok(!f.calls.some(c=>c.step==='execute'));
});
for(const outcome of ['PARTIAL','BLOCKED','FAILED'])test(outcome+' worker report cannot submit a successful bridge result',async()=>{
 const f=fixture({report:report(outcome)});const result=await f.run();assert.equal(result.recorded,false);assert.equal(result.leaseClaimed,true);
 assert.equal(result.workerOutcome,outcome);assert.ok(!f.calls.some(c=>c.step==='result'));
});
test('narrative PASS without a terminal receipt cannot submit a result',async()=>{
 const r=report();delete r.result.meta;
 const f=fixture({report:r});await assert.rejects(f.run,/OPENCLAW_WORKER_RECEIPT_REQUIRED/);assert.ok(!f.calls.some(c=>c.step==='result'));
});
test('run identity mismatch and no successful tools fail closed',()=>{
 const wrong=report();wrong.result.meta.agentMeta.terminalReceipt.runId=sessionId;
 assert.throws(()=>parseRecoveryReport(wrong),/OPENCLAW_WORKER_RECEIPT_REQUIRED/);
 const empty=report();empty.result.meta.agentMeta.terminalReceipt.successfulToolNames=[];
 assert.throws(()=>parseRecoveryReport(empty),/OPENCLAW_WORKER_RECEIPT_REQUIRED/);
});
test('unstructured prose is not interpreted as a successful outcome',()=>{
 const r=report();r.result.payloads[0].text='PASS, everything done';
 assert.throws(()=>parseRecoveryReport(r),/STRUCTURED_WORKER_OUTCOME_REQUIRED/);
});
test('configuration requires dedicated DELL scope and authorized DEV destination',()=>{
 const env={NODE_ENV:'development',AI_TASK_DEV_RECOVERY_EXECUTE:'true',AI_TASK_DEV_RECOVERY_RESULT_APPROVED:'true',AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:batchId,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:DELL_RECOVERY_WORKER,AI_TASK_DEV_BATCH_RECOVERY_TOKEN:'synthetic-dedicated-recovery-token-never-real',OPENCLAW_NODE_BIN:'/synthetic/node',OPENCLAW_CLI_PATH:'/synthetic/openclaw',AI_TASK_DEV_BRIDGE_BASE_URL:'https://dev-ai-task.cstlogistic.co.id'};
 assert.equal(recoveryConfiguration(env,batchId,jobKey).owner,DELL_RECOVERY_WORKER);
 assert.throws(()=>recoveryConfiguration({...env,AI_TASK_DEV_RECOVERY_RESULT_APPROVED:undefined},batchId,jobKey),/INDEPENDENT_RESULT_APPROVAL_REQUIRED/);
 assert.throws(()=>recoveryConfiguration({...env,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:'openclaw-vps-main-recovery'},batchId,jobKey),/DELL_RECOVERY_SCOPE_NOT_CONFIGURED/);
 assert.throws(()=>recoveryConfiguration({...env,AI_TASK_DEV_BRIDGE_BASE_URL:'https://ai-task.cstlogistic.co.id'},batchId,jobKey),/RECOVERY_ENDPOINT_NOT_AUTHORIZED/);
 assert.throws(()=>recoveryConfiguration({...env,AI_TASK_BRIDGE_TOKEN:env.AI_TASK_DEV_BATCH_RECOVERY_TOKEN},batchId,jobKey),/DEDICATED_RECOVERY_CREDENTIAL_REQUIRED/);
 assert.throws(()=>recoveryConfiguration({...env,NODE_ENV:'production'},batchId,jobKey),/RECOVERY_EXECUTION_NOT_ENABLED/);
});

for (const status of [301,302,401,403,409]) test('HTTP '+status+' with HTML/empty body never retries or follows redirects',async()=>{
 let attempts=0,bodyParsed=false;
 const request=apiClient({base:'https://dev-ai-task.cstlogistic.co.id',token:'synthetic-only'},{
  fetchImpl:async(url,options)=>{attempts++;assert.equal(options.redirect,'manual');return {ok:false,status,json:async()=>{bodyParsed=true;throw new SyntaxError('HTML fixture');}};},
  sleep:async()=>assert.fail('permission denial or redirect must not sleep/retry')
 });
 await assert.rejects(()=>request('POST','/synthetic-result',{eventId:'fixture'},{retryResult:true}),new RegExp('RECOVERY_HTTP_'+status));
 assert.equal(attempts,1);assert.equal(bodyParsed,false);
});
test('transient result transport retries exact bytes at most three times',async()=>{
 const bodies=[],delays=[];
 const request=apiClient({base:'https://dev-ai-task.cstlogistic.co.id',token:'synthetic-only'},{
  fetchImpl:async(url,options)=>{bodies.push(options.body);return bodies.length<3?{ok:false,status:503}:{ok:true,status:200,json:async()=>({accepted:true})};},
  sleep:async ms=>{delays.push(ms);}
 });
 const result=await request('POST','/synthetic-result',{eventId:'same-event',resultSummary:'same-payload'},{retryResult:true});
 assert.equal(result.accepted,true);assert.equal(bodies.length,3);assert.equal(new Set(bodies).size,1);assert.deepEqual(delays,[1000,2000]);
});
test('an uncertain claim is never retried automatically',async()=>{
 let attempts=0;
 const request=apiClient({base:'https://dev-ai-task.cstlogistic.co.id',token:'synthetic-only'},{
  fetchImpl:async()=>{attempts++;throw new TypeError('network fixture');},
  sleep:async()=>assert.fail('claim must not retry')
 });
 await assert.rejects(()=>request('POST','/synthetic-claim',{leaseSeconds:600}),/network fixture/);
 assert.equal(attempts,1);
});


const approvedNode='C:\\Program Files\\nodejs\\node.exe',approvedCommit='c'.repeat(40);
const approvedRoot='C:\\Users\\user\\AppData\\Local\\AI-Core\\b00104-source\\'+approvedCommit;
test('canonical B004 configuration requires the approved versioned source location and full commit',()=>{
 const env={NODE_ENV:'development',AI_TASK_DEV_RECOVERY_EXECUTE:'true',AI_TASK_DEV_RECOVERY_RESULT_APPROVED:'true',
  AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:B00104_BATCH_ID,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:DELL_RECOVERY_WORKER,
  AI_TASK_DEV_BATCH_RECOVERY_TOKEN:'synthetic-continuation-token-never-real-20261203',
  OPENCLAW_NODE_BIN:approvedNode,OPENCLAW_CLI_PATH:'C:\\fixture\\openclaw.mjs',AI_TASK_DEV_BRIDGE_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',
  AI_TASK_DEV_RECOVERY_SOURCE_ROOT:approvedRoot,AI_TASK_DEV_RECOVERY_SOURCE_COMMIT:approvedCommit};
 for(const changes of [
  {AI_TASK_DEV_RECOVERY_SOURCE_ROOT:undefined},{AI_TASK_DEV_RECOVERY_SOURCE_COMMIT:undefined},
  {AI_TASK_DEV_RECOVERY_SOURCE_COMMIT:'main'},{AI_TASK_DEV_RECOVERY_SOURCE_COMMIT:'d'.repeat(40)},
  {AI_TASK_DEV_RECOVERY_SOURCE_ROOT:'C:\\Windows\\'+approvedCommit},
  {AI_TASK_DEV_RECOVERY_SOURCE_ROOT:approvedRoot+'\\..\\other'},
  {OPENCLAW_NODE_BIN:'node.exe'}
 ])assert.throws(()=>recoveryConfiguration({...env,...changes},B00104_BATCH_ID,jobKey),/APPROVED_CONTINUATION_REQUIRED/);
 const actual=recoveryConfiguration(env,B00104_BATCH_ID,jobKey).continuationPlan;
 assert.equal(actual.sourceRoot,approvedRoot);assert.equal(actual.sourceCommit,approvedCommit);
 assert.equal(actual.manifest,approvedRoot+'\\source-manifest.json');
 assert.deepEqual(actual.command,{executable:approvedNode,args:['--test','scripts/dev/batch-partial-recovery-consumer.test.mjs','artifacts/api-server/tests/b00104-worker-evidence.test.mjs'],cwd:approvedRoot});
 assert.equal(new Set(actual.requiredFiles).size,5);
});
function controlledConsumerFixture({outputCommit=approvedCommit,editConfig}={}) {
 const f=proofFixture(),scope=f.scope,proof=readCheckpointProof([JSON.stringify(f.proof)],scope),calls=[];
 const native=functionalFixture(proof,scope),payload=JSON.parse(native.result.payloads[0].text);
 payload.sourceCommit=outputCommit;native.result.payloads[0].text=JSON.stringify(payload);
 const config={owner:DELL_RECOVERY_WORKER,node:approvedNode,continuationPlan:b00104ContinuationPlan({...scope,node:approvedNode,sourceRoot:approvedRoot,sourceCommit:approvedCommit})};
 editConfig?.(config);
 const task={id:scope.bridgeJobId,batch_id:scope.batchId,job_key:scope.jobKey,owner:DELL_RECOVERY_WORKER,status:'RUNNING',
  lease_token:lease,lease_until:new Date(when+600000).toISOString(),expected_callback_id:scope.callbackId,evidence:[JSON.stringify(f.proof)]};
 const run=()=>executeRecovery({batchId:scope.batchId,jobKey:scope.jobKey,config,now:()=>when,
  request:async(method,path,body)=>{
   if(method==='GET'){calls.push({step:'preflight'});return {batchId:scope.batchId,workerId:DELL_RECOVERY_WORKER,scope:'CST-DEV-BATCH-RECOVERY-READ-ONLY',jobs:[{jobKey:scope.jobKey,batchStatus:'PARTIAL',recoveryEligible:true}]};}
   if(path.endsWith('/recovery-claim')){calls.push({step:'claim'});return {accepted:true,scope:'CST-DEV-BATCH-RECOVERY',task};}
   assert.ok(path.endsWith('/recovery-result'));calls.push({step:'result',body});return {accepted:true,status:'WAITING_FOR_ACK',callbackId:scope.callbackId,receiptId};
  },
  runOpenClaw:async args=>{if(args[0]==='agents'){calls.push({step:'agents'});return [{id:'gpt02-dev',model:'openai/fixture'}];}
   calls.push({step:'worker',prompt:JSON.parse(args[args.indexOf('--message')+1])});return native;},
  recordNativeReceipt:async value=>{calls.push({step:'native-file'});return receiptFixture(value);}
 });
 return {run,calls};
}
test('missing or wrong-scope continuation plans fail before network, claim or worker execution',async()=>{
 for(const editConfig of [c=>delete c.continuationPlan,c=>c.continuationPlan.jobKey='B001-05',c=>c.continuationPlan.batchId=batchId]){
  const f=controlledConsumerFixture({editConfig});await assert.rejects(f.run,/CONTINUATION_SCOPE_MISMATCH/);assert.deepEqual(f.calls,[]);
 }
});
test('B004 prompt carries fixed approved paths, manifest and command; worker result must report that exact source',async()=>{
 const f=controlledConsumerFixture({editConfig:c=>c.continuationPlan.command.args=['arbitrary-unapproved-command']});await f.run();
 const prompt=f.calls.find(c=>c.step==='worker').prompt,plan=prompt.continuationPlan;
 assert.equal(plan.sourceCommit,approvedCommit);assert.equal(plan.sourceRoot,approvedRoot);
 assert.deepEqual(plan.command.args,['--test','scripts/dev/batch-partial-recovery-consumer.test.mjs','artifacts/api-server/tests/b00104-worker-evidence.test.mjs']);
 assert.equal(prompt.functionalResultContract.sourceCommit,approvedCommit);assert.equal(prompt.functionalResultContract.initialSourceCommit,'a'.repeat(40));
 assert.equal(JSON.parse(f.calls.find(c=>c.step==='result').body.resultSummary).sourceCommit,approvedCommit);
 assert.ok(!JSON.stringify(prompt).includes(lease));
});
test('valid native PASS from another commit is rejected before native receipt storage or result submission',async()=>{
 const f=controlledConsumerFixture({outputCommit:'d'.repeat(40)});
 await assert.rejects(f.run,/B00104_CONTINUATION_SOURCE_MISMATCH/);
 assert.deepEqual(f.calls.map(c=>c.step),['preflight','agents','claim','worker']);
});
