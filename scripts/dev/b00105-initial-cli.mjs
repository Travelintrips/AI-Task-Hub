#!/usr/bin/env node
// Proposed VPS-only adapter. No runtime operation occurs on import.
import { constants } from 'node:fs';
import { lstat,open,rename,unlink,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { randomUUID,createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createInitialOrchestration,initialSourcePlan,B005_SOURCE_FILES } from './b00105-initial-orchestration.mjs';
import { canonicalJson,evidenceHash } from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';

export const B005_RUNTIME_DIRECTORY='/etc/ai-task/b00105-initial-20261203';
export const B005_CANONICAL_ENV='/etc/ai-task/development.env';
const checkout=fileURLToPath(new URL('../../',import.meta.url));
const fail=code=>{throw Error(code);};
const stages=new Set(['show-plan','register','dispatch','claim','fail']);
export function parseInitialStage(args){
  if(args.length!==1||!stages.has(args[0]))fail('B00105_CLI_STAGE_REQUIRED');
  return args[0];
}
export function requireLocalExecution(stage,environment){
  if(stage!=='show-plan'&&environment.AI_TASK_DEV_B00105_INITIAL_EXECUTE!=='true')fail('B00105_INITIAL_EXECUTION_DISABLED');
}
const envKeys=new Set(['NODE_ENV','APP_ENV','AI_TASK_BRIDGE_TOKEN','AI_TASK_DEV_BATCH_RECOVERY_ENABLED',
  'AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID','AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID',
  'AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED','AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID']);
export function selectCanonicalEnvironment(text,localEnvironment){
  const selected={};
  for(const line of text.split(/\r?\n/)){
    const found=/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=(.*)$/.exec(line);
    if(!found||!envKeys.has(found[1]))continue;
    const [,key,raw]=found;
    if(Object.hasOwn(selected,key))fail('B00105_ENV_DUPLICATE_KEY');
    let value=raw.trim();
    if(value.startsWith('"')||value.startsWith("'")){
      if(value.length<2||value.at(-1)!==value[0])fail('B00105_ENV_LITERAL_INVALID');
      value=value.slice(1,-1);
    }
    if(/[\0\r\n]/.test(value))fail('B00105_ENV_LITERAL_INVALID');
    selected[key]=value; // literal only: no shell, eval, interpolation or dotenv expansion.
  }
  selected.AI_TASK_DEV_B00105_INITIAL_EXECUTE=localEnvironment.AI_TASK_DEV_B00105_INITIAL_EXECUTE;
  return selected;
}
async function assertDirectory(path,mode,owner={uid:0,gid:0}){
  const st=await lstat(path);
  if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==owner.uid||st.gid!==owner.gid||
    (mode===undefined?(st.mode&0o022)!==0:(st.mode&0o7777)!==mode))fail('B00105_PROTECTED_DIRECTORY_REQUIRED');
}
function validFile(st,owner={uid:0,gid:0}){
  return st.isFile()&&Number(st.uid)===owner.uid&&Number(st.gid)===owner.gid&&(Number(st.mode)&0o7777)===0o600&&Number(st.nlink)===1;
}
export async function readProtectedFile(path,maxBytes=1048576,owner={uid:0,gid:0},{inspect=lstat,openFile=open}={}){
  if(!Number.isInteger(maxBytes)||maxBytes<1||maxBytes>1048576)fail('B00105_READ_BOUND_REQUIRED');
  const same=(a,b)=>['dev','ino','mode','nlink','uid','gid','size','mtimeNs','ctimeNs'].every(key=>a[key]===b[key]);
  let handle,identifiedOnce=false;
  try{
    const identified=await inspect(path,{bigint:true});identifiedOnce=true;
    if(!validFile(identified,owner)||identified.size>BigInt(maxBytes))fail('B00105_PROTECTED_FILE_REQUIRED');
    handle=await openFile(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const before=await handle.stat({bigint:true});
    if(!validFile(before,owner)||!same(identified,before))fail('B00105_PROTECTED_FILE_CHANGED');
    const buffer=Buffer.alloc(maxBytes+1);let used=0;
    while(used<buffer.length){
      const {bytesRead}=await handle.read(buffer,used,buffer.length-used,null);
      if(!bytesRead)break;
      used+=bytesRead;
    }
    if(used>maxBytes)fail('B00105_PROTECTED_FILE_REQUIRED');
    const after=await handle.stat({bigint:true}),current=await inspect(path,{bigint:true});
    if(!validFile(after,owner)||!validFile(current,owner)||!same(before,after)||!same(before,current)||used!==Number(before.size))fail('B00105_PROTECTED_FILE_CHANGED');
    const bytes=buffer.subarray(0,used),text=bytes.toString('utf8');
    if(!Buffer.from(text,'utf8').equals(bytes))fail('B00105_PROTECTED_FILE_REQUIRED');
    return text;
  }catch(error){
    if(identifiedOnce&&error?.code==='ENOENT')fail('B00105_PROTECTED_FILE_CHANGED');
    throw error;
  }finally{await handle?.close();}
}
function parseJson(text){
  try{return JSON.parse(text);}catch{fail('B00105_INPUT_JSON_INVALID');}
}
// Unit tests pass isolated root-owned temporary directories directly to this adapter.
// Actual CLI has no directory/env-file/URL arguments and uses only fixed constants.
export async function openPrivateStore(directory,{owner={uid:0,gid:0}}={}){
  await assertDirectory(directory,0o700,owner);
  const resolveName=name=>{
    if(!/^[a-z][a-z0-9-]*\.json$/.test(name))fail('B00105_PRIVATE_FILENAME_INVALID');
    return join(directory,name);
  };
  async function syncDirectory(){
    const handle=await open(directory,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
    try{await handle.sync();}finally{await handle.close();}
  }
  async function readEntry(name){
    try{return {found:true,value:parseJson(await readProtectedFile(resolveName(name),1048576,owner))};}
    catch(e){if(e.code==='ENOENT')return {found:false};throw e;}
  }
  async function read(name){const entry=await readEntry(name);return entry.found?entry.value:null;}
  async function write(name,value){
    const target=resolveName(name),temp=join(directory,'.'+name+'.'+randomUUID()+'.tmp');
    const bytes=canonicalJson(value)+'\n';
    if(Buffer.byteLength(bytes)>1048576)fail('B00105_PRIVATE_STATE_TOO_LARGE');
    try{
      const existing=await lstat(target).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
      if(existing&&!validFile(existing,owner))fail('B00105_PROTECTED_FILE_REQUIRED');
      const handle=await open(temp,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
      try{if(!validFile(await handle.stat(),owner))fail('B00105_PROTECTED_FILE_REQUIRED');await handle.writeFile(bytes,'utf8');await handle.sync();}
      finally{await handle.close();}
      await rename(temp,target);await syncDirectory();
    }finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
  }
  async function withLock(action){
    const path=join(directory,'coordinator.lock');
    let handle;
    try{handle=await open(path,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);}
    catch{fail('B00105_COORDINATOR_LOCK_RECONCILE');}
    const original=await handle.stat();
    try{
      if(!validFile(original,owner))fail('B00105_PROTECTED_FILE_REQUIRED');
      await handle.writeFile(JSON.stringify({pid:process.pid,createdAt:new Date().toISOString()})+'\n');await handle.sync();await syncDirectory();
      return await action();
    }finally{
      await handle.close();
      const current=await lstat(path);
      if(!validFile(current,owner)||current.ino!==original.ino||current.dev!==original.dev)fail('B00105_COORDINATOR_LOCK_RECONCILE');
      await unlink(path);await syncDirectory();
    }
  }
  return {read,readEntry,write,withLock,readState:()=>read('state.json'),writeState:state=>write('state.json',state)};
}
export async function assertApprovedCheckout(plan,{git=execFileSync,readSource=readFile}={}){
  try{
    const options={cwd:checkout,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000};
    if(git('git',['rev-parse','HEAD'],options).trim()!==plan.sourceCommit)fail('B00105_REVIEWED_CHECKOUT_REQUIRED');
    const owned=['scripts/dev/b00105-initial-orchestration.mjs','scripts/dev/b00105-initial-cli.mjs',...B005_SOURCE_FILES];
    git('git',['ls-files','--error-unmatch','--',...owned],options);
    git('git',['diff','--quiet','HEAD','--',...owned],options);
    for(const item of plan.manifest.files){
      const bytes=Buffer.from(await readSource(join(checkout,item.path)));
      const gitBlob=createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
      if(!B005_SOURCE_FILES.includes(item.path)||createHash('sha256').update(bytes).digest('hex')!==item.sha256||gitBlob!==item.gitBlob)fail('B00105_REVIEWED_CHECKOUT_REQUIRED');
    }
  }catch{fail('B00105_REVIEWED_CHECKOUT_REQUIRED');}
}
// Called only inside the coordinator lock. Artifacts are immutable; replay repairs absence, never mismatch.
export async function materializeInitialResult(store,stage,result){
  const preserve=async(name,value)=>{
    const entry=await store.readEntry(name);
    if(entry.found){
      if(canonicalJson(entry.value)!==canonicalJson(value))fail('B00105_PRIVATE_ARTIFACT_MISMATCH');
      return;
    }
    await store.write(name,value);
    const saved=await store.readEntry(name);
    if(!saved.found||canonicalJson(saved.value)!==canonicalJson(value))fail('B00105_PRIVATE_ARTIFACT_UNCONFIRMED');
  };
  if(result.phase1||result.phase1Materialization){
    if(stage!=='claim'||(result.phase1&&result.phase1Materialization))fail('B00105_HANDOFF_STAGE_MISMATCH');
    const original=result.phase1?result:result.phase1Materialization;
    if(original.stage!=='NORMAL_LEASE_HELD'||!original.phase1)fail('B00105_HANDOFF_STAGE_MISMATCH');
    await preserve('claim-result.json',original);
    await preserve('phase1-instruction.json',original.phase1);
    const {phase1,phase1Materialization,...safe}=result;
    return {...safe,phase1InstructionPath:join(B005_RUNTIME_DIRECTORY,'phase1-instruction.json')};
  }
  if(result.ownerCheckpointInput){
    if(stage!=='fail')fail('B00105_HANDOFF_STAGE_MISMATCH');
    await preserve('fail-result.json',result);
    await preserve('owner-checkpoint-input.json',result.ownerCheckpointInput);
    const {ownerCheckpointInput,...safe}=result;
    return {...safe,ownerCheckpointPath:join(B005_RUNTIME_DIRECTORY,'owner-checkpoint-input.json')};
  }
  await store.write(stage+'-result.json',result);
  return result;
}
export async function runInitialCli(args,localEnvironment=process.env){
  const stage=parseInitialStage(args);requireLocalExecution(stage,localEnvironment);
  if(process.platform!=='linux'||process.getuid?.()!==0)fail('B00105_VPS_ROOT_CONTEXT_REQUIRED');
  await assertDirectory('/etc');await assertDirectory('/etc/ai-task');
  const store=await openPrivateStore(B005_RUNTIME_DIRECTORY);
  const rawPlan=await store.read('approved-source-plan.json'),plan=initialSourcePlan(rawPlan??{});
  if(canonicalJson(rawPlan)!==canonicalJson(plan))fail('B00105_APPROVED_SOURCE_PLAN_REQUIRED');
  await assertApprovedCheckout(plan);
  if(stage==='show-plan')return {stage:'SOURCE_PLAN_ONLY',plan};
  return store.withLock(async()=>{
    // Read only this fixed canonical env. Keep selected values in this process.
    const env=selectCanonicalEnvironment(await readProtectedFile(B005_CANONICAL_ENV,262144),localEnvironment);
    const coordinator=createInitialOrchestration({env,plan,readPrivateState:store.readState,writePrivateState:store.writeState});
    let result;
    if(stage==='register')result=await coordinator.register();
    if(stage==='dispatch')result=await coordinator.dispatch(await store.read('owner-link-readback.json'));
    if(stage==='claim')result=await coordinator.claim();
    if(stage==='fail'){
      const nativeBytes=await readProtectedFile(join(B005_RUNTIME_DIRECTORY,'native-worker-run.json'));
      const observation=await store.read('observed-evidence.json');
      if(!observation||Object.keys(observation).some(k=>!['path','exitCode','secondAttemptAbsent','nativeReceiptSha256'].includes(k))||
        observation.nativeReceiptSha256!==evidenceHash(nativeBytes))fail('B00105_OBSERVED_NATIVE_FILE_REQUIRED');
      const artifactBytes=await readProtectedFile(join(B005_RUNTIME_DIRECTORY,'attempt1.json'),32768);
      result=await coordinator.reportFailure({workerRun:parseJson(nativeBytes),observedEvidence:{...observation,bytes:artifactBytes}});
    }
    return materializeInitialResult(store,stage,result);
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  runInitialCli(process.argv.slice(2)).then(result=>console.log(JSON.stringify(result))).catch(error=>{
    console.error(JSON.stringify({status:'B00105_INITIAL_BLOCKED',
      error:/^B00105_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00105_LOCAL_IO_OR_DELIVERY_RECONCILE'}));
    process.exitCode=1;
  });
}
