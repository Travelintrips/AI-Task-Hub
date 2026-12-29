// Root-only CST-DEV B001-06 post-native generation custody.
// This stage cannot claim a lease, launch OpenClaw, sign a result or ACK.
// Never copies the token-bearing producer receipt to DELL.
import {createHash} from 'node:crypto';
import {mkdir,lstat,open,readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {preparePostnativeGeneration,canonicalBytes,
  POSTNATIVE_ROOT_GENERATIONS} from './b00106-postnative-generation-contract.mjs';
import {POSTNATIVE_IMMUTABLE} from
  '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {verifyFrozenSource} from './b00106-root-reclaim-custody.mjs';
import {readProtectedFile} from './b00105-initial-cli.mjs';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const PREVIOUS='/etc/ai-task/b00106-reclaimed-retry1-'+BRIDGE;
const fail=x=>{throw Error('B00106_POSTNATIVE_ROOT_'+x)};
const sha=b=>createHash('sha256').update(b).digest('hex');
export const AUTHORIZED_PREFIX='/etc/ai-task/b00106-postnative-authorized';
const fileList=['claim.json','db-readback.json','root-release.json','plan.json'];

export function sealPostnativeHandoff(prepared) {
 if(prepared?.kind!=='B00106_POSTNATIVE_HANDOFF_PREPARED'||
   !prepared.instructionBytes||prepared.grantsExecution!==false||
   prepared.workerInvocations!==0||prepared.ackIssued!==0)
    fail('UNAUTHORIZED_HANDOFF_SOURCE');
 return Object.freeze({
  kind:'B00106_POSTNATIVE_ROOT_HANDOFF_SEAL',version:1,
  bridgeJobId:BRIDGE,generationId:prepared.generationId,
  sourceCommit:prepared.instruction.sourceCommit,
  toolCommit:prepared.instruction.toolCommit,
  instructionSha256:prepared.instructionSha256,
  claimReceiptSha256:prepared.claimHash,
  dbReadbackSha256:prepared.readbackHash,
  rootReleaseSha256:prepared.rootReleaseHash,
  newLeaseFenceSha256:prepared.instruction.release.newLeaseFenceSha256,
  claimReceiptId:prepared.instruction.release.claimReceiptId,
  custodianReceiptId:prepared.instruction.release.custodianReceiptId,
  ownerReceiptId:prepared.instruction.release.ownerReceiptId,
  protectedReadbackSha256:POSTNATIVE_IMMUTABLE.protectedReadbackSha256,
  previousJournalSha256:POSTNATIVE_IMMUTABLE.postnativeJournalSha256,
  leaseUntil:prepared.leaseUntil,
  expiresAt:prepared.releaseExpiresAt,
  grantsExecution:false,grantsClaim:false,grantsAck:false
 });
}
async function safeDir(p,owner){
 const s=await lstat(p);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==owner.uid||s.gid!==owner.gid||
   (s.mode&0o7777)!==0o700)fail('UNTRUSTED_DIRECTORY');
}
async function once(p,b){
 const h=await open(p,'wx',0o600);
 try{await h.writeFile(b);await h.sync();}finally{await h.close();}
}
export async function stagePostnativeRoot({
 authorizedDir,previousDir=PREVIOUS,targetParent=POSTNATIVE_ROOT_GENERATIONS,
 now=Date.now(),owner={uid:0,gid:0},checkSource=verifyFrozenSource,
 authorizedPrefix=AUTHORIZED_PREFIX,
 expectedPreviousStateSha256=POSTNATIVE_IMMUTABLE.postnativeJournalSha256,
 expectedProtectedReadbackSha256=POSTNATIVE_IMMUTABLE.protectedReadbackSha256
}={}) {
 if(typeof authorizedDir!=='string'||!authorizedDir.startsWith(authorizedPrefix+'/')||
   typeof targetParent!=='string'||!Number.isFinite(now))
   fail('AUTHORIZED_SCOPE_REQUIRED');
 await safeDir(previousDir,owner);await safeDir(authorizedDir,owner);
 await safeDir(targetParent,owner);
 const names=(await readdir(authorizedDir)).sort();
 if(names.join('|')!==fileList.slice().sort().join('|'))fail('AUTHORIZED_FILE_SET_CHANGED');
 const claimBytes=Buffer.from(await readProtectedFile(join(authorizedDir,'claim.json'),1048576,owner));
 const readbackBytes=Buffer.from(await readProtectedFile(join(authorizedDir,'db-readback.json'),1048576,owner));
 const rootReleaseBytes=Buffer.from(await readProtectedFile(join(authorizedDir,'root-release.json'),1048576,owner));
 const planBytes=Buffer.from(await readProtectedFile(join(authorizedDir,'plan.json'),1048576,owner));
 const oldState=Buffer.from(await readProtectedFile(join(previousDir,'state.json'),1048576,owner));
 const protectedReadback=Buffer.from(await readProtectedFile(join(previousDir,'native-initial-blocked-readback.json'),1048576,owner));
 if(sha(oldState)!==expectedPreviousStateSha256||
   sha(protectedReadback)!==expectedProtectedReadbackSha256)
   fail('PREVIOUS_NATIVE_EVIDENCE_CHANGED');
 const prep=preparePostnativeGeneration({claimBytes,readbackBytes,
   rootReleaseBytes,planBytes,now});
 const plan=JSON.parse(planBytes.toString('utf8'));
 await checkSource(plan);
 const actual=await Promise.all(fileList.map(async n=>[
   n,sha(Buffer.from(await readProtectedFile(join(authorizedDir,n),1048576,owner)))]));
 const wants=new Map([
  ['claim.json',sha(claimBytes)],['db-readback.json',sha(readbackBytes)],
  ['root-release.json',sha(rootReleaseBytes)],['plan.json',sha(planBytes)]]);
 if(actual.some(([n,h])=>h!==wants.get(n)))fail('AUTHORIZATION_CHANGED_DURING_CHECK');
 const oldAgain=Buffer.from(await readProtectedFile(join(previousDir,'state.json'),1048576,owner));
 const readbackAgain=Buffer.from(await readProtectedFile(join(previousDir,'native-initial-blocked-readback.json'),1048576,owner));
 if(sha(oldAgain)!==sha(oldState)||sha(readbackAgain)!==sha(protectedReadback))
   fail('OLD_JOURNAL_CHANGED_DURING_CHECK');
 const target=join(targetParent,prep.generationId);
 try{await mkdir(target,{mode:0o700});}
 catch(e){if(e.code==='EEXIST')fail('GENERATION_ALREADY_STAGED');throw e;}
 await safeDir(target,owner);
 const seal=sealPostnativeHandoff(prep);
 await once(join(target,'initial-instruction.json'),prep.instructionBytes);
 await once(join(target,'handoff-seal.json'),canonicalBytes(seal));
 // Only publicly verifiable hashes and token-free instruction cross to DELL.
 const instructionAfter=Buffer.from(await readProtectedFile(join(target,'initial-instruction.json'),1048576,owner));
 if(sha(instructionAfter)!==prep.instructionSha256)
   fail('STAGED_INSTRUCTION_READBACK_CHANGED');
 return {stage:'B00106_POSTNATIVE_ROOT_HANDOFF_STAGED',
  generationId:prep.generationId,instructionSha256:prep.instructionSha256,
  sealSha256:sha(canonicalBytes(seal)),releaseExpiresAt:prep.releaseExpiresAt,
  leaseUntil:prep.leaseUntil,previousPreserved:true,
  workerInvocations:0,claimsIssued:0,ackIssued:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.platform!=='linux'||process.getuid?.()!==0||
    process.argv.length!==4||process.argv[2]!=='stage-approved-once'||
    process.env.AI_TASK_DEV_B00106_POSTNATIVE_ROOT_STAGE_EXECUTE!=='true')
     fail('ROOT_EXECUTION_DISABLED');
  console.log(JSON.stringify(await stagePostnativeRoot({
   authorizedDir:process.argv[3]
  })));
 }catch(error){
  console.error(JSON.stringify({stage:'B00106_POSTNATIVE_ROOT_BLOCKED',
   error:/^B00106_POSTNATIVE_ROOT_[A-Z0-9_]+$/.test(error?.message??'')?
    error.message:'B00106_POSTNATIVE_ROOT_RECONCILIATION_REQUIRED'}));
  process.exitCode=2;
 }
}
