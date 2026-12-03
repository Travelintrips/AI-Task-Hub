#!/usr/bin/env node
// Independent DELL post-native INITIAL observation. Default INERT.
// May execute ONLY a previously completed, cached QA child and measure
// its actual OS exit (65). NEVER invokes OpenClaw, a bridge, result or ACK.
import {spawnSync,execFileSync} from 'node:child_process';
import {constants} from 'node:fs';
import {lstat,open,readdir,mkdir} from 'node:fs/promises';
import {join,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {verifyPostnativeInitialObservation,POSTNATIVE_OBSERVED_FILES} from
 './b00106-postnative-initial-observer.mjs';
import {POSTNATIVE_DELL_GENERATIONS,POSTNATIVE_TOOL_ROOT,POSTNATIVE_FROZEN_NODE,canonicalBytes} from
 './b00106-postnative-generation-contract.mjs';
import {checkTrustedSource,actualOldHashes} from './b00106-postnative-qa-child.mjs';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const OUTPUT_ROOT=win32.join(
 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-postnative-observations',BRIDGE);
const fail=x=>{throw Error('B00106_INDEPENDENT_OBSERVER_'+x)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const aliases={
 'initial-instruction.json':'instructionBytes',
 'handoff-seal.json':'sealBytes',
 'initial-native-intent.json':'nativeIntentBytes',
 'initial-native.stdout.json':'rawBytes',
 'initial-native.capture.json':'captureBytes',
 'initial-native.receipt.json':'nativeReceiptBytes',
 'initial-intent.json':'qaIntentBytes',
 'original.json':'originalBytes',
 'attempt1.json':'artifactBytes'
};
async function bounded(path,max=1048576){
 const stat=await lstat(path,{bigint:true});
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||
   stat.size<1n||stat.size>BigInt(max))fail('UNSAFE_NATIVE_FILE');
 const f=await open(path,constants.O_RDONLY);
 try{
  const before=await f.stat({bigint:true});
  if(before.dev!==stat.dev||before.ino!==stat.ino||
    before.size!==stat.size||before.mtimeNs!==stat.mtimeNs)
    fail('NATIVE_FILE_CHANGED');
  const b=await f.readFile(),after=await f.stat({bigint:true});
  if(BigInt(b.length)!==before.size||after.size!==before.size||
    after.mtimeNs!==before.mtimeNs)fail('NATIVE_FILE_CHANGED');
  return b;
 }finally{await f.close();}
}
function parseProbeResult(p,files,dir) {
 if(!p||p.status!==65||p.signal||p.error||
   typeof p.stdout!=='string'||p.stdout.length>131072)fail('ACTUAL_QA_EXIT65_NOT_OBSERVED');
 let report;try{report=JSON.parse(p.stdout.trim());}
 catch{fail('INDEPENDENT_QA_REPORT_NOT_JSON')}
 const qa=JSON.parse(files.artifactBytes.toString('utf8'));
 if(report.kind!=='B00106_POSTNATIVE_GENERATION_QA_OBSERVED'||
   report.phase!==undefined||report.cached!==true||
   report.exitCode!==65||report.generationId===undefined||
   report.newOperationDir!==dir||
   report.artifact?.kind!=='B00106_QA_FAILURE'||
   report.artifact.failureCode!=='JSON_PARSE_ERROR'||
   report.artifactSha256!==sha(files.artifactBytes)||
   report.originalSha256!==sha(files.originalBytes)||
   report.artifact.recordedAt!==qa.recordedAt||
   report.forensicCachedReadback!==true||report.noNewEffect!==true||
   report.originalOperationDirUnchanged!==true)
   fail('INDEPENDENT_QA_CACHED_PROOF_INVALID');
 return {childExitCode:65,wrapperExitCode:p.status,cached:true,
   artifactSha256:report.artifactSha256,originalSha256:report.originalSha256,
   filesUnchanged:true,measurementSource:'INDEPENDENT_DELL_PROCESS',
   generationId:report.generationId};
}
// POSIX mode does not enforce Windows permissions. On actual DELL Windows,
 // grant ONLY the current OS principal and SYSTEM full access to the newly
 // generated evidence directory/file. Fail closed if the ACL cannot be sealed.
function restrictObservationAcl(path,{directory=false}={}) {
 if(process.platform!=='win32')return;
 const sid=execFileSync('powershell.exe',[
   '-NoProfile','-NonInteractive','-Command',
   '[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value'
 ],{encoding:'utf8',timeout:10000,windowsHide:true,stdio:['ignore','pipe','ignore']}).trim();
 if(!/^S-1-5-(?:[0-9]+-)+[0-9]+$/.test(sid))
   fail('WINDOWS_CURRENT_OWNER_UNVERIFIED');
 const grant=directory?'(OI)(CI)(F)':'(F)';
 const args=[path,'/inheritance:r','/grant:r','*'+sid+':'+grant,
    '*S-1-5-18:'+grant];
 try{
   execFileSync('icacls.exe',args,{
      timeout:12000,windowsHide:true,stdio:['ignore','pipe','ignore']
   });
 }catch{fail('WINDOWS_PRIVATE_ACL_REQUIRED');}
}
export async function realCachedQaProbe({instruction,operationDir,env=process.env},{spawnImpl=spawnSync}={}) {
 const c=instruction.qaCommand;
 if(c?.executable!=='powershell.exe'||!Array.isArray(c.args)||
   c.args.length!==8||c.args[5]!==win32.join(POSTNATIVE_TOOL_ROOT,'scripts',
     'dev','b00106-postnative-exit-wrapper.ps1')||
   c.args[6]!=='-GenerationId'||c.args[7]!==instruction.generationId||
   instruction.sourcePlan?.config?.node!==POSTNATIVE_FROZEN_NODE)
   fail('QA_COMMAND_CHANGED');
 const verifier=win32.join(POSTNATIVE_TOOL_ROOT,'scripts','dev',
   'b00106-postnative-cached-qa-probe.mjs');
 const allowed=new Set(['PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','USERPROFILE',
   'HOMEDRIVE','HOMEPATH','APPDATA','LOCALAPPDATA','TEMP','TMP','OS',
   'NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','LANG','TZ']);
 const safeEnv=Object.fromEntries(Object.entries(env).filter(([k])=>allowed.has(k.toUpperCase())));
 // Direct Node OS exit, not a PowerShell wrapper exit. This process only
 // reads a PREEXISTING cached QA; no lease or root release is renewed.
 safeEnv.AI_TASK_DEV_B00106_POSTNATIVE_CACHED_QA_OBSERVE='true';
 const p=spawnImpl(POSTNATIVE_FROZEN_NODE,
   [verifier,'initial',instruction.generationId],{
   cwd:POSTNATIVE_TOOL_ROOT,env:safeEnv,shell:false,windowsHide:true,
   encoding:'utf8',timeout:30000,maxBuffer:131072
 });
 return p;
}

export async function observePostnativeInitial({
 generationId,platform=process.platform,env=process.env,now=Date.now,
 operationDir=win32.join(POSTNATIVE_DELL_GENERATIONS,generationId),
 outputRoot=OUTPUT_ROOT,
 readOldHashes=actualOldHashes,checkSource=checkTrustedSource,
 checkOperationPath=(path,instruction)=>path===instruction.operationDir,
 probe=realCachedQaProbe,writeResult=true
}={}) {
 if(platform!=='win32'||env.AI_TASK_DEV_B00106_INDEPENDENT_OBSERVER_EXECUTE!=='true'||
   !UUID.test(generationId??'')||generationId===BRIDGE)
   fail('EXECUTION_DISABLED');
 const folder=await lstat(operationDir);
 if(!folder.isDirectory()||folder.isSymbolicLink())fail('UNTRUSTED_GENERATION_DIR');
 const names=(await readdir(operationDir)).sort();
 if(names.join('|')!==POSTNATIVE_OBSERVED_FILES.slice().sort().join('|'))
   fail('NATIVE_INITIAL_NOT_COMPLETED_EXACTLY_ONCE');
 const files={};const before={};
 for(const name of POSTNATIVE_OBSERVED_FILES) {
   const value=await bounded(join(operationDir,name));
   files[aliases[name]]=value;before[name]=sha(value);
 }
 const instruction=JSON.parse(files.instructionBytes.toString('utf8'));
 if(!checkOperationPath(operationDir,instruction)||instruction.generationId!==generationId)
   fail('ACTUAL_GENERATION_DIRECTORY_MISMATCH');
 await checkSource(instruction);
 const oldHashes=await readOldHashes();
 if(writeResult){
   try{
     await lstat(join(outputRoot,generationId+'.json'));
     fail('OBSERVATION_ALREADY_RECORDED');
   }catch(e){if(e?.code!=='ENOENT')throw e;}
 }
 const actual=await probe({instruction,operationDir,env});
 const measurement=parseProbeResult(actual,files,operationDir);
 if(measurement.generationId!==generationId)
   fail('MEASURED_GENERATION_CHANGED');
 const afterNames=(await readdir(operationDir)).sort();
 if(afterNames.join('|')!==names.join('|'))fail('QA_PROBE_CREATED_NEW_FILES');
 for(const name of POSTNATIVE_OBSERVED_FILES){
  if(sha(await bounded(join(operationDir,name)))!==before[name])
    fail('QA_PROBE_MODIFIED_NATIVE_OR_QA_FILE');
 }
 const proof=verifyPostnativeInitialObservation({...files,fileNames:names,
   oldFileHashes:oldHashes,measuredQa:measurement},{observationAt:now()});
 // Source HEAD must still be the root-reviewed tool commit after the probe.
 await checkSource(instruction);
 if(proof.grantsClaim||proof.grantsExecution||proof.grantsResult||proof.grantsAck||
   proof.releaseDecision!=='NO_GO')fail('UNSAFE_PROOF_DISPOSITION');
 if(writeResult){
  await mkdir(outputRoot,{recursive:true,mode:0o700});
  const o=await lstat(outputRoot);
  if(!o.isDirectory()||o.isSymbolicLink())fail('OBSERVATION_ROOT_UNTRUSTED');
  if(process.platform==='win32')restrictObservationAcl(outputRoot,{directory:true});
  else if((o.mode&0o777)!==0o700)fail('OBSERVATION_ROOT_PRIVATE_MODE_REQUIRED');
  const target=join(outputRoot,generationId+'.json');
  const b=canonicalBytes(proof);
  const h=await open(target,'wx',0o600);
  try{await h.writeFile(b);await h.sync();}finally{await h.close();}
  restrictObservationAcl(target);
 }
 return {stage:'B00106_POSTNATIVE_INDEPENDENT_QA_OBSERVED',
   generationId,priorRunPreserved:true,newNativeRunId:proof.newNativeRunId,
   modelOutcome:proof.modelOutcome,independentOsChildExit:65,
   nativeToolChildExitVerified:false,evidenceSha256:sha(canonicalBytes(proof)),
   releaseDecision:'NO_GO',grantsClaim:false,grantsResult:false,grantsAck:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==4||process.argv[2]!=='observe-initial-once')
    fail('CLI_ARGUMENTS_INVALID');
  console.log(JSON.stringify(await observePostnativeInitial({generationId:process.argv[3]})));
 }catch(error) {
  console.error(JSON.stringify({stage:'B00106_POSTNATIVE_INDEPENDENT_OBSERVER_BLOCKED',
   error:/^B00106_[A-Z0-9_]+$/.test(error?.message??'')?
     error.message:'B00106_POSTNATIVE_OBSERVER_UNCERTAIN'}));
  process.exitCode=2;
 }
}
