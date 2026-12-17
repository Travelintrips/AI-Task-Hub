// DELL-only bounded recovery-instruction custody. Default-off, stages files only.
// It NEVER launches OpenClaw, claims a job, changes server state, or issues ACK.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open,lstat,readdir,rename} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateWorkerInstruction} from './b00106-openai-solution-worker.mjs';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const OLD_SHA='0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c';
export const DELL_OPERATION=win32.join('C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-evidence',BRIDGE);
export const DELL_HANDOFF=win32.join('C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-reclaim-handoff',BRIDGE);
const fail=s=>{throw Error('B00106_DELL_CUSTODY_'+s);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const parse=b=>{try{return JSON.parse(b);}catch{fail('INVALID_JSON');}};

export function validateDellStage({oldBytes,newBytes,claimBytes,readbackBytes,claim,readback,release},
   {now=Date.now(),expectedOldSha=OLD_SHA}={}) {
 if(!Buffer.isBuffer(oldBytes)||!Buffer.isBuffer(newBytes)||!Buffer.isBuffer(claimBytes)||!Buffer.isBuffer(readbackBytes)||
    claimBytes.length>262144||readbackBytes.length>262144||oldBytes.length>262144||newBytes.length>262144||
    sha(oldBytes)!==expectedOldSha)fail('ORIGINAL_INSTRUCTION_MISMATCH');
 const old=parse(oldBytes.toString('utf8')),instruction=parse(newBytes.toString('utf8'));
 if(old.kind!=='B00106_WORKER_INSTRUCTION'||old.phase!=='initial'||old.operationId!==BRIDGE||
    old.config?.sourceCommit!==SOURCE||old.release?.sourceCommit!==SOURCE||old.release?.leaseFenceHash===instruction.release?.leaseFenceHash||
    !Number.isFinite(Date.parse(old.release?.leaseExpiresAt))||Date.parse(old.release.leaseExpiresAt)>=now)fail('ORIGINAL_NOT_EXPIRED');
 validateWorkerInstruction(instruction,{phase:'initial',operationId:BRIDGE,sourceCommit:SOURCE,now});
 const task=claim?.task;
 if(claim?.accepted!==true||claim.reclaim!==true||task?.id!==BRIDGE||task.status!=='RUNNING'||task.owner!=='gpt02-dev'||
    instruction.release.leaseFenceHash!==sha(task.lease_token??'')||
    Date.parse(instruction.release.leaseExpiresAt)!==Date.parse(task.lease_until)||
    !Number.isFinite(Date.parse(task.lease_until))||Date.parse(task.lease_until)-now<360000)fail('NEW_LEASE_UNVERIFIED');
 if(readback?.bridgeId!==BRIDGE||readback.sourceCommit!==SOURCE||readback.claimEventId!=='claimed:'+task.lease_token||
    readback.leaseFenceSha256!==sha(task.lease_token)||readback.leaseUntil!==task.lease_until||
    readback.batchStatus!=='PENDING'||readback.bridgeStatus!=='RUNNING'||
    readback.callbackRecorded!==false||readback.resultRecorded!==false)fail('SERVER_READBACK_UNVERIFIED');
 const issued=Date.parse(release?.issuedAt),until=Date.parse(release?.expiresAt);
 if(release?.kind!=='B00106_ROOT_RECLAIM_OVERLAY_RELEASE'||release.bridgeId!==BRIDGE||release.sourceCommit!==SOURCE||
    release.newLeaseFenceSha256!==sha(task.lease_token)||release.claimSha256!==sha(claimBytes)||
    release.readbackSha256!==sha(readbackBytes)||
    claim.originalClaimReceiptId!==release.originalClaimReceiptId||
    claim.custodianReceiptId!==release.custodianReceiptId||claim.ownerReceiptId!==release.ownerReceiptId||
    !Number.isFinite(issued)||issued>now+5000||now-issued>120000||!Number.isFinite(until)||until<=now)fail('ROOT_RELEASE_UNVERIFIED');
 return {kind:'B00106_DELL_CUSTODY_VERIFIED',oldSha256:sha(oldBytes),newSha256:sha(newBytes),
   fenceSha256:sha(task.lease_token),remainingMs:Date.parse(task.lease_until)-now,bridgeJobId:BRIDGE};
}

async function noNativeProcesses() {
 if(process.platform!=='win32')fail('WINDOWS_REQUIRED');
 const command='$p=@(Get-CimInstance Win32_Process | Where-Object {$_.Name -in @("node.exe","openclaw.exe") -and $_.CommandLine -match "b00106-openai-solution-worker\\.mjs|b00106-qa-operation\\.mjs"});Write-Output $p.Count';
 try{const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}).trim();
   if(result!=='0')fail('ACTIVE_NATIVE_WORKER');return true;
 }catch(e){if(e?.message?.startsWith('B00106_DELL_CUSTODY_'))throw e;fail('PROCESS_CHECK_UNAVAILABLE');}
}
async function bounded(path,max=262144) {
 const stat=await lstat(path);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>max)fail('UNSAFE_FILE');
 const h=await open(path,constants.O_RDONLY);
 try{const before=await h.stat(),data=await h.readFile(),after=await h.stat();
  if(before.ino!==stat.ino||before.dev!==stat.dev||before.size!==stat.size||
     before.size!==after.size||before.mtimeMs!==after.mtimeMs||data.length!==before.size)fail('FILE_CHANGED');return data;
 }finally{await h.close();}
}
export async function stageReclaimedInstruction({operationDir=DELL_OPERATION,handoffDir=DELL_HANDOFF,
   now=Date.now(),expectedOldSha=OLD_SHA,checkProcess=noNativeProcesses}={}) {
 const dir=await lstat(operationDir);
 if(!dir.isDirectory()||dir.isSymbolicLink())fail('OPERATION_DIR_UNSAFE');
 const handoffStat=await lstat(handoffDir);
 if(!handoffStat.isDirectory()||handoffStat.isSymbolicLink())fail('HANDOFF_DIR_UNSAFE');
 const expected=['reclaim-claim-receipt.json','reclaim-initial-instruction.json','reclaim-root-release.json','reclaim-server-readback.json'];
 if((await readdir(handoffDir)).sort().join('|')!==expected.sort().join('|'))fail('HANDOFF_FILES_CHANGED');
 const names=await readdir(operationDir);
 if(names.length!==1||names[0]!=='initial-instruction.json')fail('EXISTING_OPERATION_EFFECT_OR_INTENT');
 const originalPath=join(operationDir,'initial-instruction.json'),oldBytes=await bounded(originalPath);
 const newBytes=await bounded(join(handoffDir,'reclaim-initial-instruction.json'));
 const claimBytes=await bounded(join(handoffDir,'reclaim-claim-receipt.json'));
 const readbackBytes=await bounded(join(handoffDir,'reclaim-server-readback.json'));
 const claim=parse(claimBytes.toString('utf8'));
 const readback=parse(readbackBytes.toString('utf8'));
 const release=parse((await bounded(join(handoffDir,'reclaim-root-release.json'))).toString('utf8'));
 const proof=validateDellStage({oldBytes,newBytes,claimBytes,readbackBytes,claim,readback,release},{now,expectedOldSha});
 if(await checkProcess()!==true)fail('ACTIVE_NATIVE_WORKER');
 if((await readdir(operationDir)).join('|')!=='initial-instruction.json'||
    sha(await bounded(originalPath))!==proof.oldSha256)fail('OPERATION_CHANGED');
 const archive=join(operationDir,'initial-first-lease-'+proof.oldSha256+'.json');
 // Intent is an exclusive crash marker. An existing/partial intent is never retried automatically.
 const intentPath=join(operationDir,'initial-reclaim-stage-intent.json');
 const intent={kind:'B00106_DELL_RECLAIM_STAGE_INTENT',oldSha256:proof.oldSha256,newSha256:proof.newSha256,
    bridgeJobId:BRIDGE,fenceSha256:proof.fenceSha256,issuedAt:new Date(now).toISOString()};
 const handle=await open(intentPath,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY,0o600);
 try{await handle.writeFile(canonicalJson(intent)+'\n');await handle.sync();}finally{await handle.close();}
 // Never overwrite the historic old instruction: move intact to a unique archive first.
 await rename(originalPath,archive);
 if(sha(await bounded(archive))!==proof.oldSha256)fail('ORIGINAL_ARCHIVE_MISMATCH');
 const out=await open(originalPath,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY,0o600);
 try{await out.writeFile(newBytes);await out.sync();}finally{await out.close();}
 if(sha(await bounded(originalPath))!==proof.newSha256)fail('NEW_INSTRUCTION_READBACK_MISMATCH');
 return {kind:'B00106_DELL_RECLAIM_INSTRUCTION_STAGED',originalArchived:true,
   originalSha256:proof.oldSha256,newInstructionSha256:proof.newSha256,operationId:BRIDGE,
   nativeInvocations:0,claimsIssued:0,ackIssued:0};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
 try{if(process.platform!=='win32'||process.argv.length!==3||process.argv[2]!=='stage-approved-once'||
      process.env.AI_TASK_DEV_B00106_DELL_STAGE_EXECUTE!=='true')fail('EXECUTION_DISABLED');
   console.log(JSON.stringify(await stageReclaimedInstruction()));
 }catch(error){console.error(JSON.stringify({status:'B00106_DELL_CUSTODY_BLOCKED',
   error:/^B00106_DELL_CUSTODY_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00106_DELL_UNCERTAIN_RECONCILE'}));process.exitCode=2;}
}
