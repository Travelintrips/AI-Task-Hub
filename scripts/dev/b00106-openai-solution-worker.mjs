#!/usr/bin/env node
// DELL-only source candidate. Native calls are disabled unless explicitly enabled at launch.
// This process never loads producer, receiver, database, or Owner authority.
import {spawn} from 'node:child_process';
import {mkdir,lstat,open,readFile} from 'node:fs/promises';
import {join,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {B006_WORKER,B006_SOURCE,B006_EVIDENCE,scopeFor,validateRelease,evidenceHash,canonicalJson,projectB006Native,b006Command,findProof,requireB006ExecutableOperation,B006_RETIRED_OPERATION} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {readB00106PostnativeFailureContext} from '../../artifacts/api-server/src/lib/b00106-postnative-failure-adapter.mjs';

const FILES=['artifacts/api-server/src/lib/b00106-openai-solution.mjs','scripts/dev/b00106-qa-operation.mjs','scripts/dev/b00106-openai-solution-worker.mjs'];
const TIMEOUT={initial:300,solve:240,execute:300},BUDGET={initial:360,solve:300,execute:360};
const fail=code=>{throw Error(code);};
export function workerEnvironment(env) {
  const provider=new Set(['OPENAI_API_KEY','OPENAI_ORG_ID','OPENAI_ORGANIZATION','OPENAI_PROJECT_ID']);
  const system=new Set(['PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','USERPROFILE','HOMEDRIVE','HOMEPATH',
    'APPDATA','LOCALAPPDATA','TEMP','TMP','OS','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','LANG','LANGUAGE','LC_ALL','TZ']);
  // Positive selection also excludes unknown session headers, DB locators and Node/config overrides.
  return Object.fromEntries(Object.entries(env).filter(([key])=>provider.has(key)||system.has(key.toUpperCase())));
}
export function matchesExistingOpenAIModel(value,model) {
  if(typeof value!=='string'||typeof model!=='string'||!/^[a-z0-9._:-]{1,100}$/i.test(model)||/codex/i.test(model)||
      value!==value.trim()||value.length>400)return false;
  const expected='openai/'+model;
  if(value===expected)return true;
  // agents list may qualify the same model with its existing OpenAI auth-profile ID.
  // Only this config reference permits that suffix; actual native model metadata stays exact.
  const qualified=/^([^@]+)@openai:([a-zA-Z0-9][a-zA-Z0-9._+-]{0,119}(?:@[a-zA-Z0-9][a-zA-Z0-9.-]{0,119})?)$/.exec(value);
  return qualified!==null&&qualified[1]===expected;
}
export function pinnedWorkerSessionKey(value,{phase,operationId,sourceCommit}) {
  const scope=scopeFor(operationId);
  const base='batch-'+scope.batchId+'-'+scope.jobKey+'-'+phase;
  if(value?.successorReservation!==undefined){
   const r=value.successorReservation;
   if(!r||Object.keys(r).sort().join('|')!=='parentBridgeId|reservationSha256|successorId'||
    r.parentBridgeId!==B006_RETIRED_OPERATION||r.successorId!==scope.operationId||
    r.successorId.toLowerCase()===B006_RETIRED_OPERATION||!/^[a-f0-9]{64}$/.test(r.reservationSha256??''))
    fail('B00106_SUCCESSOR_SESSION_BINDING_REQUIRED');
   return base+'-successor-'+scope.operationId;
  }
  if(!['solve','execute'].includes(phase)||
     value?.failureProof?.kind!=='B00106_POSTNATIVE_FAILURE_PROOF')return base;
  // A new generation MUST NOT reuse the preexisting solver/execute session.
  // The generation ID must be from the complete canonical server-sealed
  // failure proof; model-provided ID/claims are not enough.
  if(sourceCommit!==POSTNATIVE_SOURCE||value.config?.sourceCommit!==POSTNATIVE_SOURCE)
    fail('B00106_POSTNATIVE_WORKER_SOURCE_NOT_REVIEWED');
  let proof;
  try{proof=readB00106PostnativeFailureContext({
    evidence:[JSON.stringify(value.failureProof)],scope,config:value.config
  });}
  catch{fail('B00106_POSTNATIVE_FAILURE_PROOF_UNVERIFIED');}
  if(phase==='execute'){
    let plan;
    try{plan=findProof([JSON.stringify(value.solutionProof)],
      'B00106_SOLUTION_PROOF',scope,value.config);}
    catch{fail('B00106_POSTNATIVE_SOLUTION_PROOF_UNVERIFIED');}
    if(plan.failureProofHash!==proof.proofHash||
       plan.native?.runId===proof.native.runId)
      fail('B00106_POSTNATIVE_SOLUTION_FAILURE_NOT_BOUND');
  }
  return base+'-signed-postnative-'+proof.generationId;
}
export function validateWorkerInstruction(value,{phase,operationId,sourceCommit,now=Date.now()}) {
  const scope=scopeFor(operationId);
  const sessionKey=pinnedWorkerSessionKey(value,{phase,operationId,sourceCommit});
  if(value?.kind!=='B00106_WORKER_INSTRUCTION'||value.version!==1||value.phase!==phase||!TIMEOUT[phase]||
      value.config?.sourceCommit!==sourceCommit||value.openClaw?.agent!==B006_WORKER||
      value.openClaw.sessionKey!==sessionKey||value.openClaw.timeoutSeconds!==TIMEOUT[phase]||
      Object.entries(scope).some(([key,wanted])=>value[key]!==wanted))fail('B00106_WORKER_INSTRUCTION_INVALID');
  validateRelease(value.release,scope,phase,value.config);
  if(Date.parse(value.release.leaseExpiresAt)-now<BUDGET[phase]*1000||Date.parse(value.release.issuedAt)>now+5000)fail('B00106_INSUFFICIENT_LEASE_BUDGET_RECONCILE');
  const p=value.sourcePlan;
  if(p?.sourceRoot!==B006_SOURCE+sourceCommit||p.manifestPath!==p.sourceRoot+'\\source-manifest.json'||
      p.manifest?.kind!=='B00106_SOURCE_MANIFEST'||p.manifest.sourceCommit!==sourceCommit||p.manifest.files?.length!==FILES.length||
      p.manifest.files.some((f,i)=>f.path!==FILES[i]||!/^[a-f0-9]{64}$/.test(f.sha256??''))||
      p.manifestSha256!==evidenceHash(canonicalJson(p.manifest)+'\n'))fail('B00106_WORKER_SOURCE_INVALID');
  if(phase!=='solve'&&canonicalJson(value.command)!==canonicalJson(b006Command({scope,sourceCommit,node:value.config.node,phase})))fail('B00106_FIXED_COMMAND_REQUIRED');
  if(phase==='solve'&&value.command!==null)fail('B00106_SOLVER_COMMAND_DENIED');
  if(!Array.isArray(value.instructions)||value.instructions.length<6||!value.instructions[0].includes('OTORISASI EKSEKUSI SUDAH AKTIF'))fail('B00106_EXPLICIT_RELEASE_REQUIRED');
  return value;
}
async function readBounded(path,max=262144,optional=false) {
  try{
    const before=await lstat(path);if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||before.size>max)fail('B00106_WORKER_FILE_UNSAFE');
    const handle=await open(path,'r');try{const opened=await handle.stat();if(opened.ino!==before.ino||opened.dev!==before.dev||opened.size!==before.size||opened.mtimeMs!==before.mtimeMs)fail('B00106_WORKER_FILE_CHANGED');
      const data=await handle.readFile(),after=await handle.stat();if(after.size!==opened.size||after.mtimeMs!==opened.mtimeMs)fail('B00106_WORKER_FILE_CHANGED');return data;
    }finally{await handle.close();}
  }catch(error){if(optional&&error.code==='ENOENT')return null;throw error;}
}
async function immutable(path,bytes) {
  const data=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);let handle;
  try{handle=await open(path,'wx',0o600);await handle.writeFile(data);await handle.sync();}
  catch(error){if(error.code!=='EEXIST')throw error;const previous=await readBounded(path,1048576);if(!previous.equals(data))fail('B00106_WORKER_IMMUTABLE_CONFLICT');}
  finally{if(handle)await handle.close();}
}
export async function captureNativeOnce({intentPath,rawPath,capturePath,intent,invoke}) {
  const intentBytes=canonicalJson(intent)+'\n';let handle,winner=false;
  try{handle=await open(intentPath,'wx',0o600);winner=true;await handle.writeFile(intentBytes);await handle.sync();}
  catch(error){if(error.code!=='EEXIST')throw error;}
  finally{if(handle)await handle.close();}
  if(!winner){
    const previous=await readBounded(intentPath,32768);if(previous.toString()!==intentBytes)fail('B00106_WORKER_INTENT_MISMATCH');
    const recorded=await readBounded(capturePath,32768,true),raw=await readBounded(rawPath,1048576,true);
    if(!recorded||!raw)fail('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE');
    let capture;try{capture=JSON.parse(recorded.toString());}catch{fail('B00106_NATIVE_CAPTURE_CORRUPT');}
    if(capture.exitCode!==0||capture.uncertain||capture.stdoutSha256!==evidenceHash(raw))fail('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE');
    return {...capture,stdout:raw,cached:true};
  }
  // Only the O_EXCL winner reaches invoke; identical EEXIST never authorizes another run.
  const capture=await invoke();
  await immutable(rawPath,capture.stdout);
  await immutable(capturePath,canonicalJson({...intent,kind:'B00106_NATIVE_CAPTURE',exitCode:capture.exitCode,uncertain:capture.uncertain,stdoutSha256:evidenceHash(capture.stdout)})+'\n');
  if(capture.exitCode!==0||capture.uncertain)fail('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE');
  return {...capture,cached:false};
}
export function nativeRunner({node,cli,env=process.env,spawnImpl=spawn}) {
  if(!/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(node??'')||!win32.isAbsolute(cli??'')||!/[\\/]openclaw[\\/]|[\\/]openclaw\.mjs$/i.test(cli)||!/[.]m?js$/i.test(cli))fail('B00106_EXISTING_OPENCLAW_RUNTIME_REQUIRED');
  return args=>new Promise((resolve,reject)=>{
    assertNativeArgumentBudget(node,[cli,...args]);
    const child=spawnImpl(node,[cli,...args],{env:workerEnvironment(env),shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
    const chunks=[];let byteCount=0,settled=false;
    const finish=(value)=>{if(settled)return;settled=true;clearTimeout(timer);resolve({...value,stdout:Buffer.concat(chunks,byteCount)});};
    const seconds=args[0]==='agent'?Number(args[args.indexOf('--timeout')+1])+20:30;
    const timer=setTimeout(()=>{child.kill();finish({exitCode:null,uncertain:true,reason:'B00106_NATIVE_TIMEOUT_RECONCILE'});},seconds*1000);
    child.stdout.on('data',chunk=>{if(settled)return;const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);chunks.push(bytes);byteCount+=bytes.length;
      if(byteCount>1048576){child.kill();finish({exitCode:null,uncertain:true,reason:'B00106_NATIVE_OUTPUT_LIMIT_RECONCILE'});}});
    child.stderr.resume(); // Diagnostics may contain runtime-private settings; never forward them.
    child.on('error',()=>finish({exitCode:null,uncertain:true,reason:'B00106_NATIVE_PROCESS_UNCERTAIN'}));
    child.on('close',exitCode=>finish({exitCode,uncertain:false}));
  });
}
export function windowsCommandLength(executable,args) {
  const quotedLength=value=>{
    if(typeof value!=='string'||value.includes('\0'))fail('B00106_NATIVE_ARGUMENT_INVALID');
    if(value&&!/[\s"]/.test(value))return value.length;
    let length=2,slashes=0;
    for(const char of value){if(char==='\\'){slashes++;continue;}length+=char==='"'?slashes*2+2:slashes+char.length;slashes=0;}
    return length+slashes*2;
  };
  return [executable,...args].reduce((total,arg)=>total+quotedLength(arg)+1,0);
}
export function assertNativeArgumentBudget(executable,args) {
  if(!Array.isArray(args)||windowsCommandLength(executable,args)>30000)fail('B00106_NATIVE_ARGUMENT_LIMIT_RECONCILE');
}
function nativeJson(bytes) {
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes)));}
  catch{fail('B00106_NATIVE_CAPTURE_NOT_JSON');}
}
// Byte evidence is produced by the deterministic DELL wrapper, never by model text.
export async function verifyNativeByteEvidence(instruction,{read=readBounded}={}) {
  const {sourcePlan,phase,release}=instruction;
  const manifestBytes=await read(sourcePlan.manifestPath);
  const manifestSha256=evidenceHash(manifestBytes);
  if(manifestSha256!==sourcePlan.manifestSha256||manifestBytes.toString()!==canonicalJson(sourcePlan.manifest)+'\n')fail('B00106_WORKER_MANIFEST_CHANGED');
  const files=[];
  for(const file of sourcePlan.manifest.files){
    const sha256=evidenceHash(await read(join(sourcePlan.sourceRoot,...file.path.split('/'))));
    if(sha256!==file.sha256)fail('B00106_WORKER_SOURCE_CHANGED');
    files.push({path:file.path,sha256});
  }
  let solution=null;
  if(phase==='execute'){
    const path=join(B006_EVIDENCE,instruction.operationId,'solution.json');
    const bytes=await read(path,32768),sha256=evidenceHash(bytes);
    if(sha256!==instruction.solutionProof.solutionHash||!bytes.equals(Buffer.from(instruction.solutionProof.solutionBytes,'utf8')))
      fail('B00106_WORKER_SOLUTION_BYTES_CHANGED');
    solution={path,sha256};
  }
  return {kind:'B00106_DETERMINISTIC_BYTE_READBACK',phase,operationId:instruction.operationId,
    sourceCommit:instruction.sourceCommit,releaseHash:release.releaseHash,manifestSha256,files,solution};
}
export async function runB006Worker({phase,operationId,sourceCommit,env=process.env,platform=process.platform,runNative,now=Date.now}) {
  if(platform!=='win32'||env.AI_TASK_DEV_B00106_WORKER_EXECUTE!=='true')fail('B00106_WORKER_EXECUTION_DISABLED');
  requireB006ExecutableOperation(operationId);if(!/^[a-f0-9]{40}$/.test(sourceCommit??'')||!TIMEOUT[phase])fail('B00106_WORKER_SCOPE_REQUIRED');
  const directory=join(B006_EVIDENCE,operationId),stat=await lstat(directory);
  if(!stat.isDirectory()||stat.isSymbolicLink())fail('B00106_WORKER_DIRECTORY_UNSAFE');
  const bytes=await readBounded(join(directory,phase+'-instruction.json'));
  let instruction;try{instruction=JSON.parse(bytes.toString());}catch{fail('B00106_WORKER_INSTRUCTION_INVALID');}
  validateWorkerInstruction(instruction,{phase,operationId,sourceCommit,now:now()});
  const byteEvidence=await verifyNativeByteEvidence(instruction);
  const intentPath=join(directory,phase+'-native-intent.json'),rawPath=join(directory,phase+'-native.stdout.json'),capturePath=join(directory,phase+'-native.capture.json'),receiptPath=join(directory,phase+'-native.receipt.json');
  const intent={kind:'B00106_NATIVE_ONCE_INTENT',phase,operationId,sourceCommit,instructionHash:evidenceHash(bytes),releaseHash:instruction.release.releaseHash};
  const prior=await readBounded(intentPath,32768,true);
  const runner=runNative??nativeRunner({node:instruction.config.node,cli:env.OPENCLAW_CLI_PATH,env});
  if(!prior){
    const agents=await runner(['agents','list','--json']);
    let listed;try{listed=nativeJson(agents.stdout);}catch{fail('B00106_AGENT_PREFLIGHT_UNAVAILABLE');}
    if(agents.exitCode!==0||agents.uncertain||!Array.isArray(listed)||!listed.some(a=>a.id===B006_WORKER&&matchesExistingOpenAIModel(a.model,instruction.config.model)))fail('B00106_EXISTING_AGENT_MODEL_REQUIRED');
    validateWorkerInstruction(instruction,{phase,operationId,sourceCommit,now:now()});
  }
  const nativeArgs=['agent','--agent',B006_WORKER,'--session-key',instruction.openClaw.sessionKey,'--message',JSON.stringify({...instruction,byteEvidence}),'--timeout',String(TIMEOUT[phase]),'--json'];
  assertNativeArgumentBudget(instruction.config.node,[env.OPENCLAW_CLI_PATH,...nativeArgs]);
  const capture=await captureNativeOnce({intentPath,rawPath,capturePath,intent,invoke:()=>runner(nativeArgs)});
  const raw=nativeJson(capture.stdout);
  const native=projectB006Native(raw,phase,instruction.config);let report;try{report=JSON.parse(native.result.payloads[0].text);}catch{fail('B00106_NATIVE_REPORT_NOT_JSON');}
  if(report?.release?.releaseHash!==instruction.release.releaseHash||report?.operationId!==operationId||report?.sourceCommit!==sourceCommit)fail('B00106_NATIVE_RELEASE_MISMATCH');
  const receiptBytes=canonicalJson(native)+'\n';await immutable(receiptPath,receiptBytes);
  return {kind:'B00106_NATIVE_CAPTURE_READY',phase,operationId,sourceCommit,runId:native.runId,sessionId:native.result.meta.agentMeta.terminalReceipt.sessionId,
    raw:{path:rawPath,sha256:evidenceHash(capture.stdout)},receipt:{path:receiptPath,sha256:evidenceHash(receiptBytes)},cached:capture.cached};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{if(process.argv.length!==5)fail('B00106_WORKER_ARGUMENTS_REQUIRED');const [phase,operationId,sourceCommit]=process.argv.slice(2);console.log(JSON.stringify(await runB006Worker({phase,operationId,sourceCommit})));}
  catch(error){console.error(JSON.stringify({status:'B00106_WORKER_RECONCILIATION_REQUIRED',error:/^B00106_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00106_NATIVE_UNCERTAIN'}));process.exitCode=2;}
}
