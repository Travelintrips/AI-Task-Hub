#!/usr/bin/env node
// VPS-only B006 coordinator adapter. Default off. DELL and receiver authority remain separate.
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {openPrivateStore,readProtectedFile} from './b00105-initial-cli.mjs';
import {b006Admission,canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_SOURCE_FILES,sourcePlan,producerClient,createB006Coordinator,receiverAck} from './b00106-openai-solution-orchestration.mjs';

export const B006_RUNTIME_DIRECTORY='/etc/ai-task/b00106-openai-solution';
export const B006_CANONICAL_ENV='/etc/ai-task/development.env';
export const B006_OWNED_RUNTIME_FILES=Object.freeze([...B006_SOURCE_FILES,
  'scripts/dev/b00106-openai-solution-orchestration.mjs','scripts/dev/b00106-openai-solution-cli.mjs',
  'artifacts/api-server/src/routes/b00106-openai-solution.ts','artifacts/api-server/src/routes/job-bridge.ts','artifacts/api-server/src/routes/autonomous-batches.ts',
  'scripts/dev/b00105-initial-cli.mjs','scripts/dev/b00105-initial-orchestration.mjs',
  'artifacts/api-server/src/lib/b00105-failed-recovery.mjs','artifacts/api-server/src/lib/b00104-worker-evidence.mjs']);
const checkout=fileURLToPath(new URL('../../',import.meta.url));
const stages=new Set(['show-plan','inspect','register','dispatch','initial','observe-initial','solve','observe-solve','execute','observe-execute','receiver-verify']);
const fail=code=>{throw Error(code);};
export function parseB006Stage(args) {
  if(args.length!==1||!stages.has(args[0]))fail('B00106_CLI_STAGE_REQUIRED');return args[0];
}
export function requireExecution(stage,env) {
  if(!['show-plan','inspect'].includes(stage)&&env.AI_TASK_DEV_B00106_EXECUTE!=='true')fail('B00106_EXECUTION_DISABLED');
}
export function selectEnvironment(text,launch) {
  const keys=new Set(['NODE_ENV','APP_ENV','AI_TASK_BRIDGE_TOKEN','AI_TASK_DEV_B00106_ENABLED','AI_TASK_DEV_B00106_PROJECT_REF','AI_TASK_DEV_B00106_RELEASE_ID','AI_TASK_DEV_B00106_SOURCE_COMMIT','AI_TASK_DEV_B00106_OPENAI_MODEL','AI_TASK_DEV_B00106_NODE_BIN']);
  const env={},seen=new Set();
  for(const line of text.split(/\r?\n/)) {
    const match=/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=([\s\S]*)$/.exec(line);if(!match||!keys.has(match[1]))continue;
    if(seen.has(match[1]))fail('B00106_ENV_DUPLICATE_KEY');seen.add(match[1]);
    if(/[\0\r\n]/.test(match[2]))fail('B00106_ENV_INTERPOLATION_DENIED');
    let value=match[2].trim();
    if(['"',"'"].includes(value[0])||['"',"'"].includes(value.at(-1))){
      if(value.length<2||value[0]!==value.at(-1))fail('B00106_ENV_UNMATCHED_QUOTE');value=value.slice(1,-1);
    }
    if(value.includes('\0')||value.includes('\r')||value.includes('\n')||/\$\{|\$\(|`/.test(value))fail('B00106_ENV_INTERPOLATION_DENIED');env[match[1]]=value;
  }
  env.AI_TASK_DEV_B00106_EXECUTE=launch.AI_TASK_DEV_B00106_EXECUTE;
  return env;
}
export async function preserve(store,name,value) {
  const previous=await store.readEntry(name);
  if(previous.found){if(canonicalJson(previous.value)!==canonicalJson(value))fail('B00106_HANDOFF_IMMUTABLE_CONFLICT');return;}
  await store.write(name,value);
}
export async function assertSource(config,manifest,{git=execFileSync,read=readFile}={}) {
  sourcePlan(config,manifest);
  try{
    const options={cwd:checkout,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000};
    if(git('git',['rev-parse','HEAD'],options).trim()!==config.sourceCommit||git('git',['status','--porcelain','--untracked-files=no'],options).trim())fail('B00106_EXACT_CLEAN_SOURCE_REQUIRED');
    const tracked=git('git',['ls-files','--error-unmatch','--',...B006_OWNED_RUNTIME_FILES],options).trim().split('\n').sort();
    if(tracked.join('|')!==[...B006_OWNED_RUNTIME_FILES].sort().join('|'))fail('B00106_EXACT_TRACKED_SOURCE_REQUIRED');
    for(const path of B006_OWNED_RUNTIME_FILES){
      const expected=git('git',['show','HEAD:'+path],{...options,encoding:null}),actual=await read(join(checkout,path));
      if(!Buffer.from(actual).equals(Buffer.from(expected)))fail('B00106_HEAD_BYTES_MISMATCH');
    }
    for(const path of B006_SOURCE_FILES){const entry=manifest.files.find(f=>f.path===path);if(evidenceHash(await read(join(checkout,path)))!==entry.sha256)fail('B00106_EXACT_CLEAN_SOURCE_REQUIRED');}
  }catch(error){if(/^B00106_/.test(error?.message??''))throw error;fail('B00106_EXACT_CLEAN_SOURCE_REQUIRED');}
}
function redactOutcome(value) {
  if(value?.pending)return value;
  if(value?.waiting)return value;
  return {recorded:value?.recorded??value?.accepted??value?.observed??value?.confirmed??false,
    ...(value?.status?{status:value.status}:{}),...(value?.phase?{phase:value.phase}:{}),...(value?.runId?{runId:value.runId}:{}),
    ...(value?.proof?{proofHash:value.proof.proofHash}:{}),...(value?.task?.id?{bridgeJobId:value.task.id}:{}),...(value?.steps?{steps:value.steps}:{})};
}
export async function runB006Cli(args,launch=process.env) {
  const stage=parseB006Stage(args);requireExecution(stage,launch);
  if(process.platform!=='linux'||process.getuid?.()!==0)fail('B00106_VPS_CONTEXT_REQUIRED');
  const store=await openPrivateStore(B006_RUNTIME_DIRECTORY);
  const entry=await store.readEntry('plan.json');if(!entry.found||!entry.value||typeof entry.value!=='object')fail('B00106_RELEASE_PLAN_REQUIRED');
  const {config,manifest}=entry.value;sourcePlan(config,manifest);await assertSource(config,manifest);
  if(stage==='show-plan')return {stage:'SOURCE_PLAN_ONLY',config,sourcePlan:sourcePlan(config,manifest)};
  let env;
  if(stage!=='inspect'&&stage!=='receiver-verify') {
    const bytes=await readProtectedFile(B006_CANONICAL_ENV);env=selectEnvironment(bytes,launch);
    if(canonicalJson(b006Admission(env))!==canonicalJson(config))fail('B00106_RELEASE_CONFIG_MISMATCH');
  }
  if(stage==='receiver-verify') {
    return store.withLock(async()=>{
      const preflight=await store.read('receiver-preflight.json'),observed=await store.read('receiver-observed.json'),identity=await store.read('receiver-identity.json');
      const ack=receiverAck({preflight,observed,receiver:identity?.receiver});await preserve(store,'receiver-ack-input.json',ack);
      return {stage:'RECEIVER_ACK_INPUT_VERIFIED',bridgeJobId:preflight.bridgeJobId,callbackId:ack.callbackId,eventId:ack.eventId,receiver:ack.receiver};
    });
  }
  const request=stage==='inspect'?()=>fail('B00106_INSPECT_MUTATION_DENIED'):producerClient(env,{getBridgeId:async()=>{
    const state=await store.readEntry('state.json');return state.found?state.value?.steps?.register?.result?.task?.id:null;
  }});
  const coordinator=createB006Coordinator({config,manifest,store,request,
    invokeWorker:async instruction=>{
      const name='handoff-'+instruction.phase+'.json';await preserve(store,name,instruction);
      return {pending:true,stage:'DELL_HANDOFF_READY',phase:instruction.phase,path:join(B006_RUNTIME_DIRECTORY,name),instructionHash:evidenceHash(canonicalJson(instruction)+'\n')};
    },
    observeWorker:()=>fail('B00106_EXPLICIT_OBSERVATION_REQUIRED'),
    stageSolutionFile:async value=>{
      await preserve(store,'solution-handoff.json',value);
      const actual=await store.readEntry('solution-file-readback.json');if(!actual.found)fail('B00106_SOLUTION_FILE_READBACK_REQUIRED');return actual.value;
    },
    readSolutionFile:async()=>{const actual=await store.readEntry('solution-file-readback.json');return actual.found?actual.value:null;}
  });
  if(stage==='inspect')return {stage:'COORDINATOR_STATE',...await coordinator.inspect()};
  if(stage.startsWith('observe-')) {
    const phase=stage.slice('observe-'.length),observed=await store.readEntry('observed-'+phase+'.json');
    if(!observed.found)fail('B00106_OBSERVED_NATIVE_EVIDENCE_REQUIRED');return coordinator.observe(phase,observed.value);
  }
  try {
    const result=stage==='dispatch'?await coordinator.dispatch(await store.read('owner-link-readback.json')):await coordinator[stage]();
    return {stage,...redactOutcome(result)};
  } catch(error) {
    if(error?.message==='B00106_SOLUTION_FILE_READBACK_REQUIRED')return {stage:'SOLUTION_FILE_HANDOFF_READY',path:join(B006_RUNTIME_DIRECTORY,'solution-handoff.json'),next:'Stage these exact bytes and record an independent file readback; do not rerun the solver.'};
    throw error;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await runB006Cli(process.argv.slice(2))));}
  catch(error){console.error(JSON.stringify({status:'B00106_COORDINATOR_RECONCILIATION_REQUIRED',error:/^B00106_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00106_COORDINATOR_UNCERTAIN'}));process.exitCode=2;}
}
