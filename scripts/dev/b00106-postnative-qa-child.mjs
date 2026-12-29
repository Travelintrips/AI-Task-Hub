#!/usr/bin/env node
// B001-06 CST-DEV postnative generation QA-child. A future authorized native
// OpenClaw turn may call this once in a NEW generation folder; it is never
// permission to re-run the historical OpenClaw session. Reuses frozen QA code.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {lstat,readFile,readdir} from 'node:fs/promises';
import {join,win32} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {verifyPostnativeDellHandoff,POSTNATIVE_OLD_FILE_HASHES} from
  './b00106-postnative-dell-stage.mjs';
import {POSTNATIVE_DELL_GENERATIONS,canonicalBytes} from
  './b00106-postnative-generation-contract.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN} from
  '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const deny=x=>{throw Error('B00106_POSTNATIVE_QA_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const dirname=fileURLToPath(new URL('../../',import.meta.url));
const original=win32.join('C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-evidence',BRIDGE);
const frozen=win32.join('C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-source',POSTNATIVE_SOURCE);

export function makePostnativeNativeIntent({instructionBytes,sealBytes}) {
 const instruction=JSON.parse(instructionBytes.toString('utf8'));
 const seal=JSON.parse(sealBytes.toString('utf8'));
 if(!UUID.test(instruction.generationId??'')||
   seal.generationId!==instruction.generationId||
   seal.instructionSha256!==sha(instructionBytes))
   deny('GENERATED_INTENT_PRECONDITION_CHANGED');
 return {kind:'B00106_POSTNATIVE_NATIVE_ONCE_INTENT',version:1,
  phase:'initial',generationId:instruction.generationId,
  bridgeJobId:BRIDGE,sourceCommit:POSTNATIVE_SOURCE,
  instructionSha256:sha(instructionBytes),sealSha256:sha(sealBytes),
  sessionKey:instruction.sessionKey,
  oldNativeRunId:POSTNATIVE_RUN,
  authorization:'EXPLICIT_NEW_GENERATION_ONLY'};
}

async function bounded(path,max=262144){
 const s=await lstat(path);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>max)
   deny('UNSAFE_INPUT_FILE');
 const bytes=await readFile(path);
 if(bytes.length!==s.size)deny('FILE_CHANGED');
 return bytes;
}
export async function checkTrustedSource(instruction,{sourceRoot=frozen,toolRoot=dirname}={}){
 const out=execFileSync('git',['-C',toolRoot,'rev-parse','HEAD'],{
   encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000}).trim();
 const dirty=execFileSync('git',['-C',toolRoot,'status','--porcelain=v1','--untracked-files=no'],{
   encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000}).trim();
 if(out!==instruction.toolCommit||dirty)
   deny('GENERATION_TOOL_COMMIT_CHANGED');
 if(instruction.sourcePlan.config.sourceCommit!==POSTNATIVE_SOURCE)
   deny('FROZEN_SOURCE_CHANGED');
 for(const f of instruction.sourcePlan.manifest.files){
  if(!['artifacts/api-server/src/lib/b00106-openai-solution.mjs',
    'scripts/dev/b00106-qa-operation.mjs',
    'scripts/dev/b00106-openai-solution-worker.mjs'].includes(f.path))
    deny('UNAPPROVED_SOURCE_FILE');
  const b=await bounded(join(sourceRoot,...f.path.split('/')));
  if(sha(b)!==f.sha256)deny('FROZEN_SOURCE_BYTES_CHANGED');
 }
}
export async function actualOldHashes(){
 const dir=await lstat(original);
 if(!dir.isDirectory()||dir.isSymbolicLink())deny('ORIGINAL_DIR_UNTRUSTED');
 const files=await readdir(original);
 if(['repaired.json','attempt2.json','solution.json'].some(n=>files.includes(n)))
   deny('ORIGINAL_ALREADY_ADVANCED');
 const hashes={};
 for(const [n,expected] of Object.entries(POSTNATIVE_OLD_FILE_HASHES)){
  hashes[n]=sha(await bounded(join(original,n),1048576));
  if(hashes[n]!==expected)deny('ORIGINAL_NATIVE_BYTES_CHANGED');
 }
 return hashes;
}
export async function runPostnativeQa({
 generationId,phase='initial',now=Date.now(),platform=process.platform,
 env=process.env,operationDir=win32.join(POSTNATIVE_DELL_GENERATIONS,generationId),
 checkSource=checkTrustedSource,readOldHashes=actualOldHashes,qaImpl
}={}){
 if(platform!=='win32'||env.AI_TASK_DEV_B00106_POSTNATIVE_QA_EXECUTE!=='true'||
   phase!=='initial'||!UUID.test(generationId??'')||
   generationId===BRIDGE)
   deny('NEW_GENERATION_EXECUTION_DISABLED');
 const dir=await lstat(operationDir);
 if(!dir.isDirectory()||dir.isSymbolicLink())deny('GENERATION_DIR_CHANGED');
 const ins=await bounded(join(operationDir,'initial-instruction.json'));
 const seal=await bounded(join(operationDir,'handoff-seal.json'));
 const nativeIntent=await bounded(join(operationDir,'initial-native-intent.json'),32768);
 const instruction=JSON.parse(ins.toString('utf8'));
 if(instruction.generationId!==generationId||
   operationDir!==instruction.operationDir&&
   operationDir===win32.join(POSTNATIVE_DELL_GENERATIONS,generationId))
   deny('TARGET_GENERATION_ID_CHANGED');
 const expected=makePostnativeNativeIntent({instructionBytes:ins,sealBytes:seal});
 if(!nativeIntent.equals(canonicalBytes(expected)))
   deny('NEW_NATIVE_ONCE_INTENT_MISSING_OR_CHANGED');
 // Evidence and both owner receipts are verified again before QA is called.
 verifyPostnativeDellHandoff({instructionBytes:ins,sealBytes:seal,
  oldFileHashes:await readOldHashes()},{now,minimumLeaseMs:360000});
 await checkSource(instruction);
 if(!qaImpl){
  const modulePath=join(frozen,'scripts','dev','b00106-qa-operation.mjs');
  const mod=await import(pathToFileURL(modulePath).href);
  if(typeof mod.runB006Qa!=='function')deny('FROZEN_QA_MODULE_MISSING');
  qaImpl=mod.runB006Qa;
 }
 const result=await qaImpl({phase:'initial',root:operationDir,operationId:BRIDGE,
   sourceCommit:POSTNATIVE_SOURCE});
 if(result.exitCode!==65||result.artifact?.kind!=='B00106_QA_FAILURE'||
   result.artifact?.failureCode!=='JSON_PARSE_ERROR')
   deny('NEW_GENERATION_QA_NOT_OBSERVED');
 return {...result,generationId,
  kind:'B00106_POSTNATIVE_GENERATION_QA_OBSERVED',
  newOperationDir:operationDir,
  originalOperationDirUnchanged:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==4||process.argv[2]!=='initial')
   deny('ARGUMENTS_DENIED');
  const r=await runPostnativeQa({phase:'initial',generationId:process.argv[3]});
  process.stdout.write(JSON.stringify(r)+'\n');
  process.exitCode=r.exitCode;
 }catch(e){
  process.stderr.write(JSON.stringify({status:'B00106_POSTNATIVE_QA_BLOCKED',
   error:/^B00106_POSTNATIVE_QA_[A-Z0-9_]+$/.test(e?.message??'')?
   e.message:'B00106_POSTNATIVE_QA_UNCERTAIN'})+'\n');
  process.exitCode=70;
 }
}
