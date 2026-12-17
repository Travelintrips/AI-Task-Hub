// Inert-by-default DELL CST-DEV B001-06 new-generation handoff.
// Stages ONLY two token-free files into a distinct generation directory.
// Never invokes OpenClaw, producer, worker, database, Owner or ACK.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,lstat,open,readFile,readdir} from 'node:fs/promises';
import {join,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {POSTNATIVE_DELL_GENERATIONS,POSTNATIVE_TOOL_ROOT,canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {POSTNATIVE_IMMUTABLE,POSTNATIVE_RUN,POSTNATIVE_SOURCE} from
  '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const ORIGINAL=win32.join('C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-evidence',BRIDGE);
const fail=x=>{throw Error('B00106_POSTNATIVE_DELL_'+x)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const parse=b=>{try{return JSON.parse(b.toString('utf8'))}catch{fail('HANDOFF_MALFORMED')}};
const shaRe=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const names=Object.freeze({
 'initial-instruction.json':POSTNATIVE_IMMUTABLE.instructionSha256,
 'initial-native-intent.json':POSTNATIVE_IMMUTABLE.intentSha256,
 'initial-native.stdout.json':POSTNATIVE_IMMUTABLE.stdoutSha256,
 'initial-native.capture.json':POSTNATIVE_IMMUTABLE.captureSha256,
 'initial-native.receipt.json':POSTNATIVE_IMMUTABLE.receiptSha256,
 'original.json':POSTNATIVE_IMMUTABLE.originalSha256,
 'attempt1.json':POSTNATIVE_IMMUTABLE.qaArtifactSha256
});
export const POSTNATIVE_OLD_FILE_HASHES=names;
export function verifyPostnativeDellHandoff({instructionBytes,sealBytes,oldFileHashes},
  {now=Date.now(),expectedOldHashes=names,minimumLeaseMs=600000}={}) {
 if(!Buffer.isBuffer(instructionBytes)||!Buffer.isBuffer(sealBytes)||
  instructionBytes.length>262144||sealBytes.length>32768)
  fail('UNSAFE_HANDOFF_BYTES');
 const inst=parse(instructionBytes),seal=parse(sealBytes);
 if(!instructionBytes.equals(canonicalBytes(inst))||
   !sealBytes.equals(canonicalBytes(seal)))
  fail('NONCANONICAL_HANDOFF');
 if(inst.kind!=='B00106_POSTNATIVE_GENERATION_INSTRUCTION'||
   inst.version!==1||inst.scope!=='CST-DEV-B001-06-POSTNATIVE'||
   inst.phase!=='initial'||inst.allowedPhase!=='INITIAL_QA_ONLY'||
   inst.generationIndex!==4||!uuid.test(inst.generationId??'')||
   inst.generationId===BRIDGE||inst.bridgeJobId!==BRIDGE||
   inst.operationId!==BRIDGE||inst.sourceCommit!==POSTNATIVE_SOURCE||
   inst.oldNativeRunId!==POSTNATIVE_RUN||inst.oldNativeOutcome!=='BLOCKED'||
   inst.frozenCaptureSha256!==POSTNATIVE_IMMUTABLE.receiptSha256||
   inst.originalJournalSha256!==POSTNATIVE_IMMUTABLE.postnativeJournalSha256||
   inst.modelWorker!=='gpt02-dev'||inst.toolCommit!==seal.toolCommit||
   inst.qaCommand?.executable!=='powershell.exe'||
   inst.qaCommand.cwd!==POSTNATIVE_TOOL_ROOT||
   JSON.stringify(inst.qaCommand.args)!==JSON.stringify([
      '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
      win32.join(POSTNATIVE_TOOL_ROOT,'scripts','dev','b00106-postnative-exit-wrapper.ps1'),
      '-GenerationId',inst.generationId
   ])||inst.qaCommand.expectedChildExitCode!==65||
   inst.operationDir!==win32.join(POSTNATIVE_DELL_GENERATIONS,inst.generationId)||
   inst.sessionKey!=='batch-'+inst.batchId+'-'+inst.jobKey+'-postnative-initial-'+inst.generationId||
   inst.release?.kind!=='B00106_POSTNATIVE_BOUND_RELEASE'||
   inst.release?.generationId!==inst.generationId||
   inst.release?.newLeaseFenceSha256!==seal.newLeaseFenceSha256||
   inst.batchId!=='cca69bba-0582-474b-aec8-1c478afbf09e'||
   inst.jobKey!=='B001-06'||!shaRe.test(inst.release.newLeaseFenceSha256??''))
  fail('INSTRUCTION_IDENTITY_CHANGED');
 if(seal.kind!=='B00106_POSTNATIVE_ROOT_HANDOFF_SEAL'||seal.version!==1||
   seal.bridgeJobId!==BRIDGE||seal.generationId!==inst.generationId||
   seal.sourceCommit!==POSTNATIVE_SOURCE||seal.toolCommit!==inst.toolCommit||
   seal.instructionSha256!==sha(instructionBytes)||
   seal.rootReleaseSha256!==inst.release.rootReleaseSha256||
   seal.dbReadbackSha256!==inst.release.dbReadbackSha256||
   seal.claimReceiptId!==inst.release.claimReceiptId||
   seal.custodianReceiptId!==inst.release.custodianReceiptId||
   seal.ownerReceiptId!==inst.release.ownerReceiptId||
   seal.previousJournalSha256!==POSTNATIVE_IMMUTABLE.postnativeJournalSha256||
   seal.protectedReadbackSha256!==POSTNATIVE_IMMUTABLE.protectedReadbackSha256||
   seal.leaseUntil!==inst.release.leaseUntil||
   seal.expiresAt!==inst.release.expiresAt||
   seal.grantsClaim!==false||seal.grantsExecution!==false||seal.grantsAck!==false||
   !shaRe.test(seal.claimReceiptSha256??''))
  fail('ROOT_HANDOFF_SEAL_CHANGED');
 const issued=Date.parse(inst.release.issuedAt),expires=Date.parse(inst.release.expiresAt),
   until=Date.parse(inst.release.leaseUntil);
 if(!Number.isFinite(now)||!Number.isFinite(issued)||!Number.isFinite(expires)||
   !Number.isFinite(until)||issued>now+5000||now-issued>120000||
   expires<=now||expires-issued>120000||
   !Number.isInteger(minimumLeaseMs)||minimumLeaseMs<360000||minimumLeaseMs>600000||
   until-now<minimumLeaseMs)
  fail('RELEASE_OR_LEASE_EXPIRED');
 if(!oldFileHashes||Object.keys(oldFileHashes).sort().join('|')!==Object.keys(expectedOldHashes).sort().join('|')||
   Object.entries(expectedOldHashes).some(([name,wanted])=>oldFileHashes[name]!==wanted))
  fail('OLD_NATIVE_BYTES_CHANGED');
 const plan=inst.sourcePlan;
 if(plan?.config?.sourceCommit!==POSTNATIVE_SOURCE||
   plan?.manifest?.sourceCommit!==POSTNATIVE_SOURCE||
   plan?.manifest?.kind!=='B00106_SOURCE_MANIFEST'||
   !Array.isArray(plan.manifest.files)||plan.manifest.files.length!==3||
   plan.manifest.files.some(f=>typeof f.path!=='string'||!shaRe.test(f.sha256??'')))
  fail('SOURCE_MANIFEST_CHANGED');
 if(instructionBytes.includes(Buffer.from('AI_TASK_BRIDGE_TOKEN'))||
    instructionBytes.includes(Buffer.from('lease_token')))
  fail('SECRET_BEARING_INSTRUCTION_DENIED');
 return {kind:'B00106_POSTNATIVE_DELL_HANDOFF_VERIFIED',
  operationDir:inst.operationDir,generationId:inst.generationId,
  newSessionKey:inst.sessionKey,sourceRoot:plan.config.sourceCommit,
  initialInstructionSha256:sha(instructionBytes),
  expiresAt:inst.release.expiresAt,leaseUntil:inst.release.leaseUntil,
  workerInvocations:0,dbMutations:0,ackIssued:0};
}
async function strictFile(path,limit=262144){
 const s=await lstat(path);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>limit)
  fail('FILE_UNTRUSTED');
 const h=await open(path,'r');
 try{
  const start=await h.stat(),data=await h.readFile(),end=await h.stat();
  if(start.dev!==s.dev||start.ino!==s.ino||start.size!==s.size||
     start.size!==end.size||start.mtimeMs!==end.mtimeMs)
    fail('FILE_CHANGED');
  return data;
 }finally{await h.close();}
}
async function safeDirectory(path){
 const s=await lstat(path);
 if(!s.isDirectory()||s.isSymbolicLink())fail('DIRECTORY_UNSAFE');
}
async function noNativeProcesses(){
 if(process.platform!=='win32')fail('WINDOWS_ONLY');
 const script='$p=@(Get-CimInstance Win32_Process | Where-Object {($_.Name -match "node|openclaw") -and ($_.CommandLine -match "b00106-postnative-worker|b00106-postnative-qa-child")});Write-Output $p.Count';
 try{
  const r=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
   {encoding:'utf8',timeout:12000,stdio:['ignore','pipe','ignore']}).trim();
  if(r!=='0')fail('NATIVE_ALREADY_RUNNING');
 }catch(e){if(e?.message?.startsWith('B00106_POSTNATIVE_DELL_'))throw e;fail('PROCESS_PROBE_FAILED');}
}
async function checkReviewedTool(instruction) {
 try {
  const get=(...args)=>execFileSync('git',['-C',POSTNATIVE_TOOL_ROOT,...args],
   {encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}).trim();
  if(get('rev-parse','HEAD')!==instruction.toolCommit||
    get('status','--porcelain=v1','--untracked-files=no')!=='')
   fail('REVIEWED_GENERATION_TOOL_CHANGED');
 }catch(e){
  if(e?.message?.startsWith('B00106_POSTNATIVE_DELL_'))throw e;
  fail('REVIEWED_GENERATION_TOOL_UNVERIFIED');
 }
}
async function checkFrozenSources(plan) {
 const source=win32.join('C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-source',
  POSTNATIVE_SOURCE);
 if(plan?.config?.sourceCommit!==POSTNATIVE_SOURCE)
  fail('SOURCE_COMMIT_CHANGED');
 for(const e of plan.manifest.files){
  if(!['artifacts/api-server/src/lib/b00106-openai-solution.mjs',
     'scripts/dev/b00106-qa-operation.mjs',
     'scripts/dev/b00106-openai-solution-worker.mjs'].includes(e.path))
    fail('SOURCE_PATH_UNTRUSTED');
  const data=await strictFile(join(source,...e.path.split('/')));
  if(sha(data)!==e.sha256)fail('SOURCE_SHA_CHANGED');
 }
}
async function writeOnce(p,b){
 const h=await open(p,'wx',0o600);
 try{await h.writeFile(b);await h.sync();}finally{await h.close();}
}
export async function stagePostnativeDell({
 incomingDir,oldDir=ORIGINAL,targetParent=POSTNATIVE_DELL_GENERATIONS,
 now=Date.now(),checkProcess=noNativeProcesses,checkSource=checkFrozenSources,
 checkTool=checkReviewedTool,
 expectedOldHashes=names
}={}) {
 if(typeof incomingDir!=='string'||!incomingDir||
   typeof targetParent!=='string')fail('HANDOFF_SCOPE_REQUIRED');
 await safeDirectory(incomingDir);await safeDirectory(oldDir);
 await safeDirectory(targetParent);
 if((await readdir(incomingDir)).sort().join('|')!=='handoff-seal.json|initial-instruction.json')
   fail('INCOMING_FILE_SET_CHANGED');
 const data=await strictFile(join(incomingDir,'initial-instruction.json'));
 const seal=await strictFile(join(incomingDir,'handoff-seal.json'));
 const oldHashes={};
 for(const file of Object.keys(names))
  oldHashes[file]=sha(await strictFile(join(oldDir,file),1048576));
 const oldNames=await readdir(oldDir);
 if(['repaired.json','attempt2.json','solution.json'].some(x=>oldNames.includes(x)))
   fail('OLD_NATIVE_ALREADY_ADVANCED');
 const verified=verifyPostnativeDellHandoff({instructionBytes:data,sealBytes:seal,
  oldFileHashes:oldHashes},{now,expectedOldHashes});
 if(Object.keys(expectedOldHashes).sort().join('|')!==Object.keys(names).sort().join('|'))
   fail('EXPECTED_OLD_SNAPSHOT_CHANGED');
 await checkProcess();
 const instruction=parse(data);
 await checkTool(instruction);
 await checkSource(instruction.sourcePlan);
 if(process.platform==='win32'&&targetParent===POSTNATIVE_DELL_GENERATIONS&&
   join(targetParent,instruction.generationId)!==instruction.operationDir)
  fail('GENERATED_TARGET_PATH_CHANGED');
 // Ensure DELL old bytes still match after source and running-process checks.
 for(const file of Object.keys(names)){
  if(sha(await strictFile(join(oldDir,file),1048576))!==oldHashes[file])
    fail('OLD_NATIVE_CHANGED_DURING_CHECK');
 }
 const target=join(targetParent,instruction.generationId);
 try{await mkdir(target,{mode:0o700});}
 catch(e){if(e.code==='EEXIST')fail('NEW_GENERATION_ALREADY_STAGED');throw e;}
 await writeOnce(join(target,'initial-instruction.json'),data);
 await writeOnce(join(target,'handoff-seal.json'),seal);
 const after=await strictFile(join(target,'initial-instruction.json'));
 if(sha(after)!==verified.initialInstructionSha256)
   fail('NEW_GENERATION_READBACK_CHANGED');
 return {...verified,kind:'B00106_POSTNATIVE_DELL_STAGED_ONLY',
   originalPreserved:true,workerInvocations:0,claimsIssued:0,ackIssued:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.platform!=='win32'||process.argv.length!==4||
    process.argv[2]!=='stage-approved-once'||
    process.env.AI_TASK_DEV_B00106_POSTNATIVE_DELL_STAGE_EXECUTE!=='true')
    fail('EXECUTION_DISABLED');
  console.log(JSON.stringify(await stagePostnativeDell({incomingDir:process.argv[3]})));
 }catch(error){
  console.error(JSON.stringify({status:'B00106_POSTNATIVE_DELL_BLOCKED',
   error:/^B00106_POSTNATIVE_DELL_[A-Z0-9_]+$/.test(error?.message??'')?
    error.message:'B00106_POSTNATIVE_DELL_RECONCILIATION_REQUIRED'}));
  process.exitCode=2;
 }
}
