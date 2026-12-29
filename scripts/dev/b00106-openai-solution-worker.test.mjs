import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdtemp,readFile,writeFile,rm,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {
  workerEnvironment,matchesExistingOpenAIModel,validateWorkerInstruction,pinnedWorkerSessionKey,captureNativeOnce,nativeRunner,
  windowsCommandLength,assertNativeArgumentBudget,runB006Worker,nativeLaunchArgs,nativeLaunchEnvironment,G3_NATIVE_PROFILE,verifyG3GatewayConfig,verifyNativeByteEvidence,
} from './b00106-openai-solution-worker.mjs';
import {
  B006_SOURCE_FILES,B006_MINIMUM_SECONDS,sourceManifest,workerInstruction,
} from './b00106-openai-solution-orchestration.mjs';
import {
  B006_WORKER,scopeFor,canonicalJson,evidenceHash,projectB006Native,
} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {
  CONFIG,fixtureNative,initialFixture,fixtureFailureProof,solverFixture,fixtureSolutionProof,
} from './b00106-evidence-fixture.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {makeSyntheticB00106AckFixture} from '../../artifacts/api-server/src/lib/b00106-postnative-independent-receiver-fixture.mjs';

// Synthetic receipts and fake processes only. No real OpenClaw, credentials, APIs or DELL filesystem.
const NOW=Date.now(),sourceCommit='6'.repeat(40);
const NODE='C:\\Users\\unit-only\\node\\node.exe';
const CLI='C:\\Users\\unit-only\\openclaw\\openclaw.mjs';
const rawUtf8=Buffer.from(JSON.stringify({kind:'ISOLATED_TEST_OUTPUT',text:'café — 中文 🧪 \uFEFF',ok:true})+'\n','utf8');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const clone=value=>structuredClone(value);
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const code=expected=>error=>error?.message===expected;

function instruction(phase='initial') {
  const scope=scopeFor(randomUUID()),config={...CONFIG,node:NODE};
  const task={id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,lease_token:randomUUID(),
    lease_until:new Date(NOW+900000).toISOString()};
  const manifest=sourceManifest(sourceCommit,Object.fromEntries(B006_SOURCE_FILES.map(path=>[path,'synthetic source bytes: '+path])));
  // Fixtures are deliberately synthetic; the worker tests never present them as live evidence.
  const initial=initialFixture({scope,config,task,issuedAt:new Date().toISOString()});
  const failureProof=fixtureFailureProof(initial),solver=solverFixture(failureProof,{config});
  const solutionProof=fixtureSolutionProof(solver,failureProof);
  return workerInstruction({phase,scope,config,manifest,task,failureProof,solutionProof,now:NOW});
}
function validate(value,options={}) {
  return validateWorkerInstruction(value,{phase:value.phase,operationId:value.operationId,sourceCommit,now:NOW,...options});
}
function resealRelease(value) {
  const {releaseHash,...unsigned}=value.release;
  value.release={...unsigned,releaseHash:evidenceHash(unsigned)};
}
class FakeChild extends EventEmitter {
  stdout=new PassThrough();
  stderr=new PassThrough();
  kills=0;
  kill(){this.kills++;return true;}
}
function fakeRunner(env={},act=()=>{}) {
  const child=new FakeChild(),calls=[];
  const run=nativeRunner({node:NODE,cli:CLI,env,spawnImpl:(executable,args,options)=>{
    calls.push({executable,args,options});
    queueMicrotask(()=>act(child));
    return child;
  }});
  return {run,child,calls};
}
async function captureFixture(t) {
  const directory=await mkdtemp(join(tmpdir(),'b00106-worker-test-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  return {
    intentPath:join(directory,'intent.json'),rawPath:join(directory,'native.stdout.json'),capturePath:join(directory,'capture.json'),
    intent:{kind:'B00106_NATIVE_ONCE_INTENT',phase:'initial',operationId:randomUUID(),sourceCommit,
      instructionHash:'a'.repeat(64),releaseHash:'b'.repeat(64)},
  };
}

test('child environment preserves only provider keys and standard Windows environment, stripping service/session/config authority',()=>{
  const permitted={
    OPENAI_API_KEY:'synthetic-existing-provider',OPENAI_ORG_ID:'synthetic-org',
    OPENAI_ORGANIZATION:'synthetic-organization',OPENAI_PROJECT_ID:'synthetic-project',
    Path:'C:\\unit\\bin',PATHEXT:'.EXE;.CMD',SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',
    COMSPEC:'C:\\Windows\\System32\\cmd.exe',USERPROFILE:'C:\\Users\\unit-only',HOMEDRIVE:'C:',HOMEPATH:'\\Users\\unit-only',
    APPDATA:'C:\\unit\\roaming',LOCALAPPDATA:'C:\\unit\\local',TEMP:'C:\\unit\\temp',TMP:'C:\\unit\\temp',
    LANG:'en_US.UTF-8',TZ:'UTC',
  };
  const denied={
    AI_TASK_BRIDGE_TOKEN:'synthetic-producer',AI_TASK_RECEIVER_TOKEN:'synthetic-receiver',
    AI_TASK_DEV_B00106_WORKER_EXECUTE:'true',SUPABASE_SERVICE_ROLE_KEY:'synthetic-db',
    SUPABASE_URL_DEV:'https://invalid.example',DATABASE_URL:'synthetic-db-url',PGPASSWORD:'synthetic-password',
    SESSION_JWT:'synthetic-session',session_jwt:'synthetic-session-case',AUTHORIZATION:'Bearer synthetic-owner',
    Authorization:'Bearer synthetic-owner-case',COOKIE:'synthetic-cookie',BEARER_TOKEN:'synthetic-bearer',
    OPENAI_BASE_URL:'https://invalid.example',OPENAI_MODEL:'synthetic-override',openai_api_key:'synthetic-noncanonical-key',
    OPENCLAW_STATE_DIR:'C:\\unit\\override',OPENCLAW_CONFIG_PATH:'C:\\unit\\config.json',OpenClaw_Config_Path:'C:\\unit\\other.json',
    OPENCLAW_CLI_PATH:CLI,NODE_OPTIONS:'--require synthetic-preload.js',NODE_PATH:'C:\\unit\\preload',
  };
  const input={...permitted,...denied},before=clone(input),output=workerEnvironment(input);
  assert.deepEqual(output,permitted);
  assert.deepEqual(input,before,'filter must not mutate the parent environment');
  for(const key of Object.keys(denied))assert.equal(Object.hasOwn(output,key),false,key);
});

test('G3 only pins the isolated profile for list and gateway native execution without inherited provider keys',async()=>{
  const id=generation3Identity().operationId,legacy=randomUUID(),home=String.raw`C:\Users\user`;
  const env={USERPROFILE:home,PATH:'C:\\unit',OPENAI_API_KEY:'synthetic-main',OPENAI_ORG_ID:'synthetic-org',OPENCLAW_STATE_DIR:'wrong',OPENCLAW_CONFIG_PATH:'wrong',OPENCLAW_PROFILE:'wrong',OPENCLAW_GATEWAY_URL:'wrong',AI_TASK_BRIDGE_TOKEN:'wrong'};
  const list=['agents','list','--json'];
  const agent=['agent','--agent',B006_WORKER,'--session-key','synthetic-g3','--message','{"fixture":true}','--timeout','300','--json'];
  assert.deepEqual(nativeLaunchArgs(CLI,list,id),[CLI,'--profile',G3_NATIVE_PROFILE,...list]);
  assert.deepEqual(nativeLaunchArgs(CLI,agent,id),[CLI,'--profile',G3_NATIVE_PROFILE,...agent]);
  assert.deepEqual(nativeLaunchArgs(CLI,list,id.toUpperCase()),[CLI,'--profile',G3_NATIVE_PROFILE,...list]);
  assert.deepEqual(nativeLaunchArgs(CLI,agent,legacy),[CLI,...agent]);
  assert.deepEqual(nativeLaunchEnvironment(env,id),{USERPROFILE:home,PATH:'C:\\unit'});
  assert.equal(nativeLaunchEnvironment(env,legacy).OPENAI_API_KEY,'synthetic-main');
  assert.throws(()=>nativeLaunchEnvironment({...env,USERPROFILE:'C:\\Users\\other'},id),code('B00106_G3_NATIVE_HOME_REQUIRED'));
  for(const args of [['agent','--agent','other'],['agents','list','--json','--profile','wrong'],[...agent,'--deliver']]){
    assert.throws(()=>nativeLaunchArgs(CLI,args,id),code('B00106_G3_NATIVE_SCOPE_REQUIRED'));
  }
  const child=new FakeChild(),calls=[];
  const run=nativeRunner({node:NODE,cli:CLI,env,operationId:id,spawnImpl:(executable,args,options)=>{
    calls.push({executable,args,options});queueMicrotask(()=>{child.stdout.write(rawUtf8);child.emit('close',0)});return child;
  }});
  const result=await run(agent);
  assert.equal(result.exitCode,0);assert.deepEqual(calls[0].args,nativeLaunchArgs(CLI,agent,id));
  assert.deepEqual(calls[0].options.env,nativeLaunchEnvironment(env,id));
  assert.throws(()=>assertNativeArgumentBudget(NODE,nativeLaunchArgs(CLI,[...agent.slice(0,6),'x'.repeat(30000),...agent.slice(7)],id)),code('B00106_NATIVE_ARGUMENT_LIMIT_RECONCILE'));
});

test('G3 isolated gateway config fails closed outside the confirmed local scope',()=>{
  const valid={gateway:{mode:'local',bind:'loopback',port:19331,auth:{mode:'token'},tailscale:{mode:'off'}},cron:{enabled:false}};
  verifyG3GatewayConfig(valid);
  for(const patch of [{port:18789},{bind:'lan'},{mode:'remote'},{auth:{mode:'none'}},{tailscale:{mode:'serve'}},{remote:{url:'ws://example.invalid'}}]){
    assert.throws(()=>verifyG3GatewayConfig({...valid,gateway:{...valid.gateway,...patch}}),code('B00106_G3_NATIVE_GATEWAY_SCOPE_REQUIRED'));
  }
  for(const patch of [{channels:{}},{cron:{enabled:true}},{cron:undefined}]){
    assert.throws(()=>verifyG3GatewayConfig({...valid,...patch}),code('B00106_G3_NATIVE_GATEWAY_SCOPE_REQUIRED'));
  }
});

test('existing OpenAI agent configuration accepts only the exact model and a bounded OpenAI profile qualifier',()=>{
  const model='gpt-6-astra',base='openai/'+model;
  for(const value of [base,base+'@openai:existing-profile',base+'@openai:synthetic.profile+dev@example.invalid',
    base+'@openai:'+'a'.repeat(120),base+'@openai:a@'+'b'.repeat(120)])
    assert.equal(matchesExistingOpenAIModel(value,model),true,value);
  for(const value of [
    undefined,null,{},42,'',model,'anthropic/'+model,'openai-codex/'+model,'OpenAI/'+model,
    'openai/gpt-6-astra-other','openai/GPT-6-ASTRA','prefix-'+base,base+'-suffix',
    base+'@openai:',base+'@anthropic:profile',base+'@OpenAI:profile',base+'@openai: profile',
    base+'@openai:profile/path',base+'@openai:profile:extra',base+'@openai:https://example.invalid',
    base+'@openai:a@b@example.invalid',base+'@openai:profile?model=other',
    base+'@openai:'+'a'.repeat(121),base+'@openai:a@'+'b'.repeat(121),
    ' '+base,base+' ',base+'\n',base+'@openai:profile\n',base+'@openai:pro\tfile',
  ])assert.equal(matchesExistingOpenAIModel(value,model),false,String(value));
  for(const invalidModel of [undefined,null,42,'','gpt-6-astra@openai:profile','gpt-6-astra/other',' gpt-6-astra','gpt-codex'])
    assert.equal(matchesExistingOpenAIModel(base,invalidModel),false,String(invalidModel));
});

test('profile-qualified configuration does not relax exact native requested, effective or response model evidence',()=>{
  const native=fixtureNative({kind:'ISOLATED_TEST_OUTPUT'},'initial');
  assert.equal(projectB006Native(native,'initial',CONFIG).result.meta.agentMeta.model,CONFIG.model);
  const qualified=CONFIG.model+'@openai:synthetic.profile@example.invalid';
  for(const mutate of [
    meta=>{meta.model=qualified;},
    meta=>{meta.terminalReceipt.requested.model=qualified;},
    meta=>{meta.terminalReceipt.effective.model=qualified;},
    meta=>{meta.terminalReceipt.effective.responseModel=qualified;},
  ]) {
    const changed=clone(native);mutate(changed.result.meta.agentMeta);
    assert.throws(()=>projectB006Native(changed,'initial',CONFIG),code('B00106_EXISTING_OPENAI_PROVENANCE_REQUIRED'));
  }
});

test('worker default-off and exact opt-in checks reject before filesystem or native invocation',async()=>{
  let calls=0;
  const base={phase:'initial',operationId:randomUUID(),sourceCommit,platform:'win32',
    runNative:async()=>{calls++;assert.fail('native must remain disabled');}};
  for(const flag of [undefined,'false','TRUE','1',true]) {
    const env=flag===undefined?{}:{AI_TASK_DEV_B00106_WORKER_EXECUTE:flag};
    await assert.rejects(runB006Worker({...base,env}),code('B00106_WORKER_EXECUTION_DISABLED'));
  }
  await assert.rejects(runB006Worker({...base,platform:'linux',env:{AI_TASK_DEV_B00106_WORKER_EXECUTE:'true'}}),
    code('B00106_WORKER_EXECUTION_DISABLED'));
  // A real boolean opt-in is not accepted; the exact launch string advances only to scope validation.
  await assert.rejects(runB006Worker({...base,phase:'unsupported',env:{AI_TASK_DEV_B00106_WORKER_EXECUTE:'true'}}),
    code('B00106_WORKER_SCOPE_REQUIRED'));
  assert.equal(calls,0);
});

test('all phase instructions enforce exact release context and remaining-lease boundaries',()=>{
  for(const phase of ['initial','solve','execute']) {
    const value=instruction(phase),boundary=NOW+(900-B006_MINIMUM_SECONDS[phase])*1000;
    assert.equal(validate(value),value);
    assert.equal(validate(value,{now:boundary}),value);
    assert.throws(()=>validate(value,{now:boundary+1}),code('B00106_INSUFFICIENT_LEASE_BUDGET_RECONCILE'));
    const tampered=clone(value);tampered.release.releaseHash='0'.repeat(64);
    assert.throws(()=>validate(tampered),code('B00106_RELEASE_CONTEXT_INVALID'));
    const future=clone(value);future.release.issuedAt=new Date(NOW+5001).toISOString();resealRelease(future);
    assert.throws(()=>validate(future),code('B00106_INSUFFICIENT_LEASE_BUDGET_RECONCILE'));
  }
});

test('post-native worker now accepts the coordinator generation-specific solve and execute sessions ONLY for sealed real-shaped evidence',()=>{
 const data=makeSyntheticB00106AckFixture();
 const scope=scopeFor(B006_RECLAIM_BRIDGE),config={...data.config};
 const sourceCommit=POSTNATIVE_SOURCE;
 const task={id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,
  lease_token:randomUUID(),lease_until:new Date(NOW+900000).toISOString()};
 const manifest=sourceManifest(sourceCommit,Object.fromEntries(
  B006_SOURCE_FILES.map(path=>[path,'synthetic source bytes: '+path])));
 for(const phase of ['solve','execute']){
  const value=workerInstruction({phase,scope,config,manifest,task,
   failureProof:data.args.preflight.proofs.failure,
   solutionProof:data.args.preflight.proofs.solution,now:NOW});
  const expected='batch-'+scope.batchId+'-'+scope.jobKey+'-'+phase+
   '-signed-postnative-'+data.args.preflight.proofs.failure.generationId;
  assert.equal(value.openClaw.sessionKey,expected);
  assert.equal(pinnedWorkerSessionKey(value,{phase,operationId:scope.operationId,sourceCommit}),expected);
  assert.equal(validateWorkerInstruction(value,{phase,operationId:scope.operationId,
   sourceCommit,now:NOW}),value);
  const badLegacy=clone(value);badLegacy.openClaw.sessionKey=
   'batch-'+scope.batchId+'-'+scope.jobKey+'-'+phase;
  assert.throws(()=>validateWorkerInstruction(badLegacy,{phase,
   operationId:scope.operationId,sourceCommit,now:NOW}),
   code('B00106_WORKER_INSTRUCTION_INVALID'));
  for(const mutate of [
   v=>{v.failureProof.generationId=randomUUID();},
   v=>{v.failureProof.anchorSha256='f'.repeat(64);},
   v=>{v.failureProof.proofHash='f'.repeat(64);},
   v=>{v.failureProof.native.runId=POSTNATIVE_RUN;},
   v=>{v.failureProof.originalNativeRunId=randomUUID();},
   v=>{v.openClaw.sessionKey+='-other';},
   v=>{v.config.sourceCommit='6'.repeat(40);}
  ]){const changed=clone(value);mutate(changed);
   assert.throws(()=>validateWorkerInstruction(changed,{phase,
    operationId:scope.operationId,sourceCommit,now:NOW}));
  }
  if(phase==='execute'){
   const swapped=clone(value);swapped.solutionProof.failureProofHash='f'.repeat(64);
   assert.throws(()=>validateWorkerInstruction(swapped,{phase,
    operationId:scope.operationId,sourceCommit,now:NOW}),
    code('B00106_POSTNATIVE_SOLUTION_PROOF_UNVERIFIED'));
  }
 }
});
test('wrong operation, source, agent, session, native timeout and missing explicit release language fail closed',()=>{
  const value=instruction();
  for(const mutate of [
    v=>{v.operationId=randomUUID();},v=>{v.config.sourceCommit='7'.repeat(40);},
    v=>{v.openClaw.agent='other';},v=>{v.openClaw.sessionKey+='-other';},v=>{v.openClaw.timeoutSeconds=301;},
  ]) {
    const changed=clone(value);mutate(changed);
    assert.throws(()=>validateWorkerInstruction(changed,{phase:'initial',operationId:value.operationId,sourceCommit,now:NOW}),
      code('B00106_WORKER_INSTRUCTION_INVALID'));
  }
  const unauthorized=clone(value);unauthorized.instructions[0]='Wait for an unconfirmed future release.';
  assert.throws(()=>validate(unauthorized),code('B00106_EXPLICIT_RELEASE_REQUIRED'));
});

test('pinned source plan and fixed commands cannot be substituted; solver receives no executable',()=>{
  for(const mutate of [
    v=>{v.sourcePlan.sourceRoot='C:\\unit\\wrong';},
    v=>{v.sourcePlan.manifestPath+='-other';},
    v=>{v.sourcePlan.manifest.sourceCommit='7'.repeat(40);},
    v=>{v.sourcePlan.manifest.files.reverse();},
    v=>{v.sourcePlan.manifest.files[0].sha256='invalid';},
    v=>{v.sourcePlan.manifestSha256='0'.repeat(64);},
  ]) {
    const value=instruction();mutate(value);
    assert.throws(()=>validate(value),code('B00106_WORKER_SOURCE_INVALID'));
  }
  for(const phase of ['initial','execute']) {
    const value=instruction(phase);value.command.args.push('--another-command');
    assert.throws(()=>validate(value),code('B00106_FIXED_COMMAND_REQUIRED'));
  }
  const solver=instruction('solve');solver.command={executable:NODE,args:[],cwd:'C:\\unit'};
  assert.throws(()=>validate(solver),code('B00106_SOLVER_COMMAND_DENIED'));
});

test('native child uses sanitized explicit environment and preserves UTF-8 bytes across every byte boundary',async()=>{
  const env={PATH:'C:\\unit\\bin',USERPROFILE:'C:\\Users\\unit-only',OPENAI_API_KEY:'synthetic-existing-provider',
    SESSION_JWT:'synthetic-session',AUTHORIZATION:'Bearer synthetic-owner',OPENCLAW_CONFIG_PATH:'C:\\unit\\override.json'};
  const h=fakeRunner(env,child=>{
    for(let offset=0;offset<rawUtf8.length;offset++)child.stdout.write(rawUtf8.subarray(offset,offset+1));
    child.stderr.write('synthetic-private-diagnostic-must-not-escape');
    child.emit('close',0);
  });
  const args=['agent','--agent','gpt02-dev','--message','synthetic instruction','--timeout','300','--json'];
  const result=await h.run(args);
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].executable,NODE);
  assert.deepEqual(h.calls[0].args,[CLI,...args]);
  assert.deepEqual(h.calls[0].options.env,{PATH:env.PATH,USERPROFILE:env.USERPROFILE,OPENAI_API_KEY:env.OPENAI_API_KEY});
  assert.equal(h.calls[0].options.shell,false);
  assert.equal(h.calls[0].options.windowsHide,true);
  assert.deepEqual(h.calls[0].options.stdio,['ignore','pipe','pipe']);
  assert.equal(result.exitCode,0);
  assert.equal(result.uncertain,false);
  assert.ok(Buffer.isBuffer(result.stdout));
  assert.deepEqual(result.stdout,rawUtf8);
  assert.equal(digest(result.stdout),digest(rawUtf8));
  assert.equal(JSON.parse(result.stdout.toString()).text,'café — 中文 🧪 \uFEFF');
  assert.equal(JSON.stringify(result).includes('synthetic-private-diagnostic'),false);
});

test('native output limit permits exactly one MiB and reconciles the next byte without accepting a later close',async()=>{
  const boundary=Buffer.alloc(1048576,0x61);
  const exact=fakeRunner({},child=>{child.stdout.write(boundary);child.emit('close',0);});
  const valid=await exact.run(['agents','list','--json']);
  assert.equal(valid.uncertain,false);assert.equal(valid.stdout.length,1048576);assert.equal(exact.child.kills,0);
  const over=fakeRunner({},child=>{child.stdout.write(boundary);child.stdout.write(Buffer.from('!'));child.emit('close',0);});
  const rejected=await over.run(['agents','list','--json']);
  assert.equal(rejected.uncertain,true);assert.equal(rejected.exitCode,null);
  assert.equal(rejected.reason,'B00106_NATIVE_OUTPUT_LIMIT_RECONCILE');assert.equal(over.child.kills,1);
  assert.equal(rejected.stdout.length,1048577,'preserve actual bytes already observed when the limit was exceeded');
});

test('native error and watchdog preserve observed bytes and remain uncertain after late child completion',async t=>{
  const errored=fakeRunner({},child=>{child.stdout.write('partial');child.emit('error',Error('synthetic-private-error'));child.emit('close',0);});
  const error=await errored.run(['agents','list','--json']);
  assert.equal(error.reason,'B00106_NATIVE_PROCESS_UNCERTAIN');assert.equal(error.uncertain,true);
  assert.equal(error.exitCode,null);assert.equal(error.stdout.toString(),'partial');
  assert.equal(JSON.stringify(error).includes('synthetic-private-error'),false);
  t.mock.timers.enable({apis:['setTimeout']});
  const hanging=fakeRunner({},()=>{});let settled=false;
  const promise=hanging.run(['agent','--timeout','300']).then(value=>{settled=true;return value;});
  hanging.child.stdout.write(rawUtf8);
  t.mock.timers.tick(319999);await Promise.resolve();assert.equal(settled,false);assert.equal(hanging.child.kills,0);
  t.mock.timers.tick(1);
  const timeout=await promise;hanging.child.emit('close',0);
  assert.equal(timeout.reason,'B00106_NATIVE_TIMEOUT_RECONCILE');assert.equal(timeout.uncertain,true);
  assert.equal(timeout.exitCode,null);assert.equal(hanging.child.kills,1);assert.deepEqual(timeout.stdout,rawUtf8);
});

test('Windows argument accounting includes quoting, trailing backslashes, UTF-16 and the exact command budget',()=>{
  assert.equal(windowsCommandLength('node.exe',[]),9);
  assert.equal(windowsCommandLength('node.exe',['plain']),15);
  assert.equal(windowsCommandLength('node.exe',['a b']),15);
  assert.equal(windowsCommandLength('node.exe',['a"b']),16);
  assert.equal(windowsCommandLength('node.exe',['a b\\']),17);
  assert.equal(windowsCommandLength('node.exe',['😀']),12);
  assert.equal(windowsCommandLength('node.exe',['😀 x']),16);
  assert.doesNotThrow(()=>assertNativeArgumentBudget('node.exe',['a'.repeat(29990)]));
  assert.throws(()=>assertNativeArgumentBudget('node.exe',['a'.repeat(29991)]),code('B00106_NATIVE_ARGUMENT_LIMIT_RECONCILE'));
  assert.throws(()=>assertNativeArgumentBudget('node.exe',['"'.repeat(16000)]),code('B00106_NATIVE_ARGUMENT_LIMIT_RECONCILE'));
  assert.throws(()=>assertNativeArgumentBudget('node.exe',['a\0b']),code('B00106_NATIVE_ARGUMENT_INVALID'));
  assert.throws(()=>assertNativeArgumentBudget('node.exe',[{value:'invalid'}]),code('B00106_NATIVE_ARGUMENT_INVALID'));
  assert.throws(()=>assertNativeArgumentBudget('node.exe',null),code('B00106_NATIVE_ARGUMENT_LIMIT_RECONCILE'));
});

test('oversized native arguments and invalid runtime locations fail before any fake spawn',async()=>{
  const h=fakeRunner();
  await assert.rejects(h.run(['agent','--message','a'.repeat(30000),'--timeout','300']),code('B00106_NATIVE_ARGUMENT_LIMIT_RECONCILE'));
  assert.equal(h.calls.length,0);
  const spawnImpl=()=>assert.fail('invalid runtime must not spawn');
  for(const runtime of [{node:'node.exe',cli:CLI},{node:NODE,cli:'openclaw.mjs'},{node:NODE,cli:'C:\\unit\\other.py'}])
    assert.throws(()=>nativeRunner({...runtime,env:{},spawnImpl}),code('B00106_EXISTING_OPENCLAW_RUNTIME_REQUIRED'));
});

test('capture persists exact raw bytes and hashes once; a verified replay reads cache without invoking native again',async t=>{
  const files=await captureFixture(t);let calls=0;
  const invoke=async()=>{calls++;return {exitCode:0,uncertain:false,stdout:rawUtf8};};
  const first=await captureNativeOnce({...files,invoke});
  const before=await lstat(files.rawPath),raw=await readFile(files.rawPath),stored=JSON.parse(await readFile(files.capturePath,'utf8'));
  assert.equal(first.cached,false);assert.deepEqual(raw,rawUtf8);assert.equal(stored.stdoutSha256,digest(rawUtf8));
  const replay=await captureNativeOnce({...files,invoke});
  assert.equal(replay.cached,true);assert.deepEqual(replay.stdout,rawUtf8);assert.equal(calls,1);
  assert.equal((await lstat(files.rawPath)).mtimeMs,before.mtimeMs);
  assert.equal((await readFile(files.intentPath,'utf8')),canonicalJson(files.intent)+'\n');
});

test('an in-flight winner owns invocation; the same-intent loser reconciles rather than running a second native turn',async t=>{
  const files=await captureFixture(t),started=deferred(),complete=deferred();let calls=0;
  const invoke=async()=>{calls++;started.resolve();await complete.promise;return {exitCode:0,uncertain:false,stdout:rawUtf8};};
  const winner=captureNativeOnce({...files,invoke});
  await started.promise;
  await assert.rejects(captureNativeOnce({...files,invoke}),code('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE'));
  assert.equal(calls,1);
  complete.resolve();
  assert.equal((await winner).cached,false);
  assert.equal((await captureNativeOnce({...files,invoke})).cached,true);
  assert.equal(calls,1);
});

test('simultaneous O_EXCL contenders permit exactly one native invocation and preserve one intent',async t=>{
  const files=await captureFixture(t),started=deferred(),complete=deferred();let calls=0;
  const invoke=async()=>{calls++;started.resolve();await complete.promise;return {exitCode:0,uncertain:false,stdout:rawUtf8};};
  const results=Promise.allSettled([captureNativeOnce({...files,invoke}),captureNativeOnce({...files,invoke})]);
  await started.promise;complete.resolve();
  const outcomes=await results;
  assert.equal(calls,1);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled'&&!r.value.cached).length,1);
  for(const outcome of outcomes) {
    if(outcome.status==='fulfilled')assert.deepEqual(outcome.value.stdout,rawUtf8);
    // The losing reader can observe the winner's intent write in progress; either guard must fail closed.
    else assert.match(outcome.reason.message,/^B00106_(?:NATIVE_DELIVERY_UNCERTAIN_RECONCILE|WORKER_INTENT_MISMATCH|WORKER_FILE_CHANGED)$/);
  }
  assert.equal(await readFile(files.intentPath,'utf8'),canonicalJson(files.intent)+'\n');
  assert.deepEqual(await readFile(files.rawPath),rawUtf8);
});

test('changed intent, incomplete prior capture and modified raw bytes cannot authorize a retry',async t=>{
  const files=await captureFixture(t);let calls=0;
  const invoke=async()=>{calls++;return {exitCode:0,uncertain:false,stdout:rawUtf8};};
  await writeFile(files.intentPath,canonicalJson(files.intent)+'\n');
  await assert.rejects(captureNativeOnce({...files,invoke}),code('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE'));
  assert.equal(calls,0);
  const fresh=await captureFixture(t);
  await captureNativeOnce({...fresh,invoke});
  await assert.rejects(captureNativeOnce({...fresh,intent:{...fresh.intent,sourceCommit:'7'.repeat(40)},invoke}),code('B00106_WORKER_INTENT_MISMATCH'));
  await writeFile(fresh.rawPath,Buffer.from('tampered'));
  await assert.rejects(captureNativeOnce({...fresh,invoke}),code('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE'));
  assert.equal(calls,1);
});

test('nonzero or uncertain native delivery is durably recorded and never retried as a fresh turn',async t=>{
  for(const capture of [
    {exitCode:1,uncertain:false,stdout:rawUtf8},
    {exitCode:null,uncertain:true,stdout:rawUtf8},
  ]) {
    const files=await captureFixture(t);let calls=0;
    const invoke=async()=>{calls++;return capture;};
    await assert.rejects(captureNativeOnce({...files,invoke}),code('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE'));
    assert.deepEqual(await readFile(files.rawPath),rawUtf8);
    const recorded=JSON.parse(await readFile(files.capturePath,'utf8'));
    assert.equal(recorded.exitCode,capture.exitCode);assert.equal(recorded.uncertain,capture.uncertain);
    await assert.rejects(captureNativeOnce({...files,invoke}),code('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE'));
    assert.equal(calls,1);
  }
});

test('distinct successor binds each native session to its exact new operation; old operation is denied before IO',async()=>{
 const scope=scopeFor(randomUUID()),config={...CONFIG,node:NODE};
 const task={id:scope.operationId,status:'RUNNING',owner:B006_WORKER,lease_token:randomUUID(),
  lease_until:new Date(NOW+900000).toISOString()};
 const manifest=sourceManifest(sourceCommit,Object.fromEntries(B006_SOURCE_FILES.map(path=>[path,'fixture-only '+path])));
 const first=initialFixture({scope,config,task,issuedAt:new Date(NOW).toISOString()});
 const failureProof=fixtureFailureProof(first),solutionProof=fixtureSolutionProof(solverFixture(failureProof,{config}),failureProof);
 const successorReservation={parentBridgeId:B006_RECLAIM_BRIDGE,successorId:scope.operationId,reservationSha256:'a'.repeat(64)};
 const keys=[];
 for(const phase of ['initial','solve','execute']){
  const args={config,manifest,scope,phase,task,failureProof,solutionProof,successorReservation,now:NOW};
  const i=workerInstruction(args);keys.push(i.openClaw.sessionKey);
  assert.equal(i.openClaw.sessionKey,'batch-'+scope.batchId+'-'+scope.jobKey+'-'+phase+'-successor-'+scope.operationId);
  assert.deepEqual(validate(i),i);
  for(const change of [
   v=>{v.successorReservation.parentBridgeId=randomUUID()},
   v=>{v.successorReservation.successorId=B006_RECLAIM_BRIDGE},
   v=>{v.successorReservation.reservationSha256='invalid'},
   v=>{delete v.successorReservation},
   v=>{v.openClaw.sessionKey='batch-'+scope.batchId+'-'+scope.jobKey+'-'+phase}
  ]){const v=clone(i);change(v);assert.throws(()=>validate(v),/B00106_/)}
 }
 assert.equal(new Set(keys).size,3);
 let nativeCalls=0;
 for(const operationId of [B006_RECLAIM_BRIDGE,B006_RECLAIM_BRIDGE.toUpperCase()]){
  await assert.rejects(runB006Worker({phase:'initial',operationId,sourceCommit,platform:'win32',
   env:{AI_TASK_DEV_B00106_WORKER_EXECUTE:'true'},runNative:async()=>{nativeCalls++;throw Error('unexpected native invocation')}}),code('B00106_RETIRED_OPERATION_NO_GO'));
 }
 assert.equal(nativeCalls,0);
});

// Regression for the actual G3 native prompt: no top-level sourceCommit exists.
test('native byte evidence serializes the pinned config commit and rejects divergent commit bindings',async()=>{
  const ins=instruction('initial');
  assert.equal(Object.hasOwn(ins,'sourceCommit'),false);
  const read=async path=>{
    if(path===ins.sourcePlan.manifestPath)return Buffer.from(canonicalJson(ins.sourcePlan.manifest)+'\n');
    const f=ins.sourcePlan.manifest.files.find(f=>path.replaceAll('\\','/').endsWith('/'+f.path));
    assert.ok(f);return Buffer.from('synthetic source bytes: '+f.path);
  };
  const evidence=await verifyNativeByteEvidence(ins,{read});
  const prompt=JSON.parse(JSON.stringify({...ins,byteEvidence:evidence}));
  assert.equal(prompt.byteEvidence.sourceCommit,sourceCommit);
  assert.equal(prompt.byteEvidence.sourceCommit,prompt.config.sourceCommit);
  assert.equal(prompt.byteEvidence.sourceCommit,prompt.release.sourceCommit);
  assert.equal(prompt.byteEvidence.sourceCommit,prompt.sourcePlan.manifest.sourceCommit);
  for(const bad of [{...ins,config:{...ins.config,sourceCommit:undefined}},
      {...ins,release:{...ins.release,sourceCommit:'a'.repeat(40)}},
      {...ins,sourcePlan:{...ins.sourcePlan,manifest:{...ins.sourcePlan.manifest,sourceCommit:'a'.repeat(40)}}}]){
    await assert.rejects(verifyNativeByteEvidence(bad,{read}),code('B00106_WORKER_SOURCE_COMMIT_MISMATCH'));
  }
});
