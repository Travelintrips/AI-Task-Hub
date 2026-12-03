#!/usr/bin/env node
// CST-DEV B001-06 *new* post-native OpenClaw initial generation worker.
// No producer token, no receiver/ACK, no database, no Owner actuation.
// Native agent invocation is one-shot with O_EXCL durable intent and NEVER
// writes the historical operation directory, raw output or original journal.
import {lstat,readFile,open} from 'node:fs/promises';
import {join,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {canonicalBytes,POSTNATIVE_DELL_GENERATIONS} from './b00106-postnative-generation-contract.mjs';
import {POSTNATIVE_OLD_FILE_HASHES,verifyPostnativeDellHandoff} from './b00106-postnative-dell-stage.mjs';
import {makePostnativeNativeIntent,checkTrustedSource,actualOldHashes} from './b00106-postnative-qa-child.mjs';
import {captureNativeOnce,nativeRunner,matchesExistingOpenAIModel} from './b00106-openai-solution-worker.mjs';
import {projectB006Native,canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const deny=x=>{throw Error('B00106_POSTNATIVE_WORKER_'+x)};
async function readSafe(p,max=1048576){
 const s=await lstat(p);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>max)deny('UNSAFE_FILE');
 const h=await open(p,'r');
 try{
  const before=await h.stat(),b=await h.readFile(),after=await h.stat();
  if(before.ino!==s.ino||before.dev!==s.dev||before.size!==b.length||
    before.mtimeMs!==after.mtimeMs||before.size!==after.size)
    deny('FILE_CHANGED_DURING_READ');
  return b;
 }finally{await h.close();}
}
async function once(p,bytes){
 const h=await open(p,'wx',0o600);
 try{await h.writeFile(bytes);await h.sync();}finally{await h.close();}
}
export async function runPostnativeWorker({
 generationId,now=Date.now(),platform=process.platform,env=process.env,
 operationDir=win32.join(POSTNATIVE_DELL_GENERATIONS,generationId),
 runNative,readOldHashes=actualOldHashes,checkSource=checkTrustedSource
}={}){
 if(platform!=='win32'||env.AI_TASK_DEV_B00106_POSTNATIVE_WORKER_EXECUTE!=='true'||
    !UUID.test(generationId??'')||generationId===BRIDGE)
   deny('EXECUTION_DISABLED');
 const s=await lstat(operationDir);
 if(!s.isDirectory()||s.isSymbolicLink())deny('OPERATION_DIR_CHANGED');
 const instructionBytes=await readSafe(join(operationDir,'initial-instruction.json'),262144);
 const sealBytes=await readSafe(join(operationDir,'handoff-seal.json'),32768);
 const instruction=JSON.parse(instructionBytes.toString('utf8'));
 if(instruction.generationId!==generationId||
    operationDir!==instruction.operationDir&&
    operationDir===win32.join(POSTNATIVE_DELL_GENERATIONS,generationId))
   deny('NEW_OPERATION_ID_CHANGED');
 const checked=verifyPostnativeDellHandoff({instructionBytes,sealBytes,
   oldFileHashes:await readOldHashes()},{now,minimumLeaseMs:360000});
 if(checked.generationId!==generationId)deny('NEW_RELEASE_NOT_BOUND');
 await checkSource(instruction);
 // All files remain inside a freshly staged generation folder.
 const intentPath=join(operationDir,'initial-native-intent.json');
 const rawPath=join(operationDir,'initial-native.stdout.json');
 const capturePath=join(operationDir,'initial-native.capture.json');
 const receiptPath=join(operationDir,'initial-native.receipt.json');
 const nativeIntent=makePostnativeNativeIntent({instructionBytes,sealBytes});
 const expectedCli=win32.join('C:', 'Users','user','AppData','Roaming','npm','node_modules','openclaw','openclaw.mjs');
 if(!runNative&&env.OPENCLAW_CLI_PATH!==expectedCli)deny('EXISTING_OPENCLAW_CLI_PATH_CHANGED');
 const runner=runNative??nativeRunner({
   node:instruction.sourcePlan.config.node,cli:env.OPENCLAW_CLI_PATH,env
 });
 // The original GPT02 agent/model is reused, but with a new fixed session key.
 const existing=await readSafe(intentPath,32768).catch(e=>{
   if(e?.code==='ENOENT')return null;throw e;
 });
 if(!existing){
  const listed=await runner(['agents','list','--json']);
  let a;try{a=JSON.parse(listed.stdout.toString('utf8'));}catch{deny('AGENT_LIST_INVALID')}
  if(listed.exitCode!==0||listed.uncertain!==false||!Array.isArray(a)||
    !a.some(x=>x.id==='gpt02-dev'&&
      matchesExistingOpenAIModel(x.model,instruction.sourcePlan.config.model)))
    deny('ORIGINAL_GPT02_MODEL_NOT_READY');
 }
 // Native captureNativeOnce uses O_EXCL and refuses to repeat uncertain
 // delivery, with the new generation's OWN initial-native-intent.json.
 const args=['agent','--agent','gpt02-dev','--session-key',instruction.sessionKey,
   '--message',JSON.stringify(instruction),'--timeout','300','--json'];
 const observed=await captureNativeOnce({
  intentPath,rawPath,capturePath,intent:nativeIntent,invoke:()=>runner(args)
 });
 let native;try{
   const parsed=JSON.parse(observed.stdout.toString('utf8'));
   native=projectB006Native(parsed,'initial',instruction.sourcePlan.config);
 }catch{deny('NATIVE_PROVENANCE_UNVERIFIED')}
 const rawReport=native.result.payloads[0].text;
 let report;try{report=JSON.parse(rawReport);}catch{report=null;}
 await once(receiptPath,canonicalBytes(native)).catch(async error=>{
  if(error.code!=='EEXIST')throw error;
  const b=await readSafe(receiptPath,1048576);
  if(!b.equals(canonicalBytes(native)))deny('NATIVE_RECEIPT_CHANGED');
 });
 // Do not turn a model's narrative into a server-side result or failure.
 const matches=report?.kind==='B00106_POSTNATIVE_INITIAL_REPORT'&&
   report?.generationId===generationId&&report?.bridgeJobId===BRIDGE&&
   report?.sourceCommit===SOURCE&&report?.phase==='initial'&&
   ['FAILED','BLOCKED'].includes(report.outcome);
 return {kind:'B00106_POSTNATIVE_NATIVE_CAPTURE_READY',
   generationId,sourceCommit:SOURCE,runId:native.runId,
   sessionId:native.result.meta.agentMeta.terminalReceipt.sessionId,
   reportDisposition:matches?report.outcome:'UNVERIFIED',
   originalRunPreserved:true,cached:observed.cached,
   receiverAckIssued:false,workerResultPosted:false,
   claimIssued:false,needsIndependentObservation:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==4||process.argv[2]!=='initial')deny('ARGUMENTS_DENIED');
  console.log(JSON.stringify(await runPostnativeWorker({generationId:process.argv[3]})));
 }catch(error){
  console.error(JSON.stringify({stage:'B00106_POSTNATIVE_NATIVE_BLOCKED',
   error:/^B00106_[A-Z0-9_]+$/.test(error?.message??'')?
   error.message:'B00106_POSTNATIVE_NATIVE_RECONCILIATION_REQUIRED'}));
  process.exitCode=2;
 }
}
