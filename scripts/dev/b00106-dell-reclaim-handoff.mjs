#!/usr/bin/env node
// Default-inert single-use DELL handoff. Never invokes OpenClaw or makes network requests.
import {createHash} from 'node:crypto';
import {lstat,readdir,readFile,rename,open} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {B006_EVIDENCE} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {validateWorkerInstruction} from './b00106-openai-solution-worker.mjs';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const OLD_SHA='0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c';
const ORIGINAL='initial-instruction.json';
const RECLAIM='initial-reclaim-instruction.json';
const RELEASE='initial-reclaim-root-release.json';
const CUSTODY='initial-reclaim-root-custody.receipt.json';
const ARCHIVE='initial-instruction.expired-original.json';
const INTENT='initial-reclaim-handoff.intent.json';
const RECEIPT='initial-reclaim-handoff.receipt.json';
const START_FILES=[ORIGINAL,RECLAIM,RELEASE,CUSTODY].sort().join('|');
const SHA=/^[a-f0-9]{64}$/,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const fail=code=>{throw Error('B00106_DELL_HANDOFF_'+code)};
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const parse=bytes=>{try{return JSON.parse(bytes.toString('utf8'))}catch{fail('JSON_INVALID')}};
function verifyTime(release,now){
 const issued=Date.parse(release.issuedAt),expires=Date.parse(release.expiresAt);
 if(!Number.isFinite(issued)||!Number.isFinite(expires)||issued>now+5000||now-issued>120000||expires<=now||expires-issued>300000)fail('ROOT_RELEASE_EXPIRED');
}
export function verifyB006DellReclaim({
 originalBytes,newInstructionBytes,rootRelease,rootCustodyBytes,files,expectedOriginalSha=OLD_SHA,
 now=Date.now(),validateNew=validateWorkerInstruction
}){
 if(!Buffer.isBuffer(originalBytes)||!Buffer.isBuffer(newInstructionBytes)||!Buffer.isBuffer(rootCustodyBytes)||
    originalBytes.length>262144||newInstructionBytes.length>262144||rootCustodyBytes.length>65536)fail('INPUT_BYTES_INVALID');
 if(!Array.isArray(files)||files.slice().sort().join('|')!==START_FILES||files.length!==4)fail('UNEXPECTED_OPERATION_FILES');
 if(!SHA.test(expectedOriginalSha)||digest(originalBytes)!==expectedOriginalSha)fail('EXPIRED_ORIGINAL_HASH_MISMATCH');
 const old=parse(originalBytes),newInstruction=parse(newInstructionBytes),custody=parse(rootCustodyBytes);
 if(old.kind!=='B00106_WORKER_INSTRUCTION'||old.phase!=='initial'||old.operationId!==BRIDGE||
    old.sourceCommit!==SOURCE||!Number.isFinite(Date.parse(old.release?.leaseExpiresAt))||
    Date.parse(old.release.leaseExpiresAt)>=now||
    newInstruction.kind!=='B00106_WORKER_INSTRUCTION'||newInstruction.phase!=='initial'||
    newInstruction.operationId!==BRIDGE||newInstruction.sourceCommit!==SOURCE)fail('RELEASE_IDENTITY_CHANGED');
 if(rootRelease?.kind!=='B00106_DELL_RECLAIM_HANDOFF_RELEASE'||rootRelease.bridgeJobId!==BRIDGE||
    rootRelease.sourceCommit!==SOURCE||rootRelease.oldInstructionSha256!==expectedOriginalSha||
    rootRelease.newInstructionSha256!==digest(newInstructionBytes)||
    rootRelease.originalLeaseFenceSha256!==old.release.leaseFenceHash||
    rootRelease.newLeaseFenceSha256!==newInstruction.release?.leaseFenceHash||
    rootRelease.newLeaseFenceSha256===old.release.leaseFenceHash||
    !SHA.test(rootRelease.rootCustodyReceiptSha256??'')||
    rootRelease.rootCustodyReceiptSha256!==digest(rootCustodyBytes)||
    custody?.kind!=='B00106_RECLAIMED_STATE_STAGED_ONLY'||custody.bridgeJobId!==BRIDGE||
    custody.newFenceSha256!==newInstruction.release.leaseFenceHash||
    custody.workerInvocations!==0||custody.claimsIssued!==0||custody.ackIssued!==0||
    ![rootRelease.originalClaimReceiptId,rootRelease.custodianReceiptId,rootRelease.ownerReceiptId].every(x=>UUID.test(x??'')))fail('CUSTODY_RELEASE_MISMATCH');
 verifyTime(rootRelease,now);
 validateNew(newInstruction,{phase:'initial',operationId:BRIDGE,sourceCommit:SOURCE,now});
 const fence={kind:'B00106_DELL_RECLAIM_HANDOFF_ONCE',bridgeJobId:BRIDGE,sourceCommit:SOURCE,
  oldInstructionSha256:expectedOriginalSha,newInstructionSha256:digest(newInstructionBytes),
  oldLeaseFenceSha256:old.release.leaseFenceHash,newLeaseFenceSha256:newInstruction.release.leaseFenceHash,
  originalClaimReceiptId:rootRelease.originalClaimReceiptId,
  custodianReceiptId:rootRelease.custodianReceiptId,ownerReceiptId:rootRelease.ownerReceiptId,
  rootCustodyReceiptSha256:rootRelease.rootCustodyReceiptSha256,issuedAt:new Date(now).toISOString()};
 return {kind:'B00106_DELL_RECLAIM_HANDOFF_APPROVED_FOR_FILE_STAGING_ONLY',fence,
   nativeExecutions:0,remoteCalls:0,claimsIssued:0,oldEvidencePreserved:true};
}
async function safeRead(file,limit=262144){
 const before=await lstat(file);
 if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||before.size>limit||before.size<=0)fail('FILE_UNSAFE');
 const b=await readFile(file);
 const after=await lstat(file);
 if(after.size!==before.size||after.mtimeMs!==before.mtimeMs||b.length!==before.size)fail('FILE_CHANGED');
 return b;
}
async function writeOnce(file,bytes){
 const fd=await open(file,'wx',0o600);
 try{await fd.writeFile(bytes);await fd.sync()}finally{await fd.close()}
}
export async function stageB006DellReclaim({
 directory=join(B006_EVIDENCE,BRIDGE),
 expectedOriginalSha=OLD_SHA,
 now=Date.now(),
 validateNew=validateWorkerInstruction
}={}){
 const st=await lstat(directory);
 if(!st.isDirectory()||st.isSymbolicLink())fail('DIRECTORY_UNSAFE');
 const files=await readdir(directory);
 if(files.slice().sort().join('|')!==START_FILES||files.length!==4)fail('UNEXPECTED_OPERATION_FILES');
 const originalBytes=await safeRead(join(directory,ORIGINAL));
 const reclaimedBytes=await safeRead(join(directory,RECLAIM));
 const releaseBytes=await safeRead(join(directory,RELEASE),65536);
 const custodyBytes=await safeRead(join(directory,CUSTODY),65536);
 const evidence=verifyB006DellReclaim({originalBytes,newInstructionBytes:reclaimedBytes,rootRelease:parse(releaseBytes),rootCustodyBytes:custodyBytes,files,expectedOriginalSha,now,validateNew});
 await writeOnce(join(directory,INTENT),Buffer.from(JSON.stringify(evidence.fence)+'\n'));
 // Non-retriable custody transition. Crash between renames requires read-only reconciliation.
 await rename(join(directory,ORIGINAL),join(directory,ARCHIVE));
 await rename(join(directory,RECLAIM),join(directory,ORIGINAL));
 const archived=await safeRead(join(directory,ARCHIVE)),active=await safeRead(join(directory,ORIGINAL));
 if(digest(archived)!==evidence.fence.oldInstructionSha256||digest(active)!==evidence.fence.newInstructionSha256)fail('POST_STAGE_BYTE_MISMATCH');
 const receipt={kind:'B00106_DELL_RECLAIM_HANDOFF_RECEIPT',...evidence.fence,
    stagedAt:new Date().toISOString(),archivedOriginal:ARCHIVE,activeInstruction:ORIGINAL,
    nativeExecutions:0,claimsIssued:0,ackIssued:0};
 await writeOnce(join(directory,RECEIPT),Buffer.from(JSON.stringify(receipt)+'\n'));
 return {kind:receipt.kind,bridgeJobId:BRIDGE,oldInstructionSha256:receipt.oldInstructionSha256,
    newInstructionSha256:receipt.newInstructionSha256,sourceCommit:SOURCE,
    nativeExecutions:0,claimsIssued:0,ackIssued:0};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  if(process.argv.length!==3||process.argv[2]!=='stage-approved-once'||
     process.platform!=='win32'||process.env.AI_TASK_DEV_B00106_DELL_RECLAIM_HANDOFF_EXECUTE!=='true')fail('EXECUTION_DISABLED');
  console.log(JSON.stringify(await stageB006DellReclaim()));
 }catch(error){
  console.error(JSON.stringify({kind:'B00106_DELL_RECLAIM_HANDOFF_BLOCKED',error:/^B00106_DELL_HANDOFF_/.test(error?.message??'')?error.message:'B00106_DELL_RECLAIM_UNCERTAIN'}));
  process.exitCode=2;
 }
}
