// CST-DEV B001-06: root-only one-shot producer-claim custody.
// No CLI, no timer, no automatic retry, no root release and no worker.
// Before the POST, persist a durable intent whose fixed operation directory
// cannot be reused. A timeout/exception leaves that intent for independent
// reconciliation; NEVER assume a failed client response means no DB claim.
import {constants} from 'node:fs';
import {mkdir,lstat,open,readdir,readFile,realpath} from 'node:fs/promises';
import {join,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {requestFourthClaimOnce} from './b00106-postnative-producer-transport.mjs';
import {readAuthenticatedB00106RenewedProducerApproval} from './b00106-postnative-direct-reader.mjs';
import {B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';

const fail=x=>{throw Error('B00106_POSTNATIVE_CLAIM_JOURNAL_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const FOLDER='/etc/ai-task/b00106-postnative-claim-custody';
const CREDNAME='ai-task-b00106-producer-token';
const NAMES=['custody-intent.json','producer-claim.json'];

export function verifyApproval(approval){
 if(!approval||typeof approval!=='object'||Array.isArray(approval)||
   Object.keys(approval).sort().join('|')!==[
    'thirdClaimReceiptId','custodianReceiptId','ownerReceiptId',
    'evidenceSha256','leaseSeconds'].sort().join('|')||
   ![approval.thirdClaimReceiptId,approval.custodianReceiptId,
     approval.ownerReceiptId].every(x=>typeof x==='string'&&UUID.test(x))||
   typeof approval.evidenceSha256!=='string'||!SHA.test(approval.evidenceSha256)||
   approval.leaseSeconds!==900)
   fail('APPROVAL_NOT_CANONICAL');
 return canonicalBytes(approval);
}
async function safeDir(path,owner){
 const s=await lstat(path);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==owner.uid||
    s.gid!==owner.gid||(s.mode&0o7777)!==0o700)
   fail('UNSAFE_DIRECTORY');
 const real=await realpath(path);
 if(real!==path)fail('SYMLINK_PARENT_DENIED');
}
async function durableFile(path,bytes,owner){
 const fd=await open(path,constants.O_WRONLY|constants.O_CREAT|
   constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{await fd.writeFile(bytes);await fd.sync()}
 finally{await fd.close()}
 const s=await lstat(path);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||
   s.uid!==owner.uid||s.gid!==owner.gid||(s.mode&0o7777)!==0o600)
   fail('WRITTEN_FILE_UNSAFE');
 if(sha(await readFile(path))!==sha(bytes))fail('WRITE_READBACK_MISMATCH');
}
async function syncDir(path){
 const h=await open(path,constants.O_DIRECTORY|constants.O_RDONLY|constants.O_NOFOLLOW);
 try{await h.sync()}finally{await h.close()}
}
async function secretFromSystemd(credentialDirectory){
 if(typeof credentialDirectory!=='string'||!credentialDirectory.startsWith('/run/credentials/')||
    credentialDirectory.includes('..')||basename(credentialDirectory)==='')
   fail('SYSTEMD_CREDENTIAL_REQUIRED');
 const parent=await realpath(credentialDirectory);
 if(parent!==credentialDirectory)fail('SYSTEMD_CREDENTIAL_SYMLINK');
 const path=join(credentialDirectory,CREDNAME);
 const h=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 let b;try{
  const s=await h.stat();
  if(!s.isFile()||s.nlink!==1||s.uid!==0||
    ![0o400,0o600].includes(s.mode&0o777)||s.size<32||s.size>1024)
    fail('CREDENTIAL_UNSAFE');
  b=await h.readFile();
 }finally{await h.close()}
 const secret=b.toString('utf8').trim();
 if(secret.length<32||secret.length>1024||/\s/.test(secret))fail('CREDENTIAL_MALFORMED');
 return secret;
}
function validateClaimBytes(bytes,approval){
 if(!Buffer.isBuffer(bytes)||bytes.length<2||bytes.length>65536)
   fail('RECEIPT_BYTES_MISSING');
 let j;try{j=JSON.parse(bytes.toString('utf8'))}catch{fail('RECEIPT_MALFORMED')}
 if(!bytes.equals(canonicalBytes(j))||j.accepted!==true||
    j.postNative!==true||j.scope!=='CST-DEV-B00106-POSTNATIVE-BLOCKED'||
    j.task?.id!==B006_RECLAIM_BRIDGE||
    !UUID.test(j.task?.lease_token??'')||
    !Number.isFinite(Date.parse(j.task?.lease_until))||
    j.thirdClaimReceiptId!==approval.thirdClaimReceiptId||
    j.custodianReceiptId!==approval.custodianReceiptId||
    j.ownerReceiptId!==approval.ownerReceiptId)
    fail('RECEIPT_IDENTITY_CHANGED');
 return j;
}
/**
 * Local root caller only. This function never asks the database to retry.
 * A single custody folder tied to the bridge ID is a durable operation fence.
 * On success, sensitive producer-claim.json stays root:root 0600. Only hashes
 * and a non-authorizing state may be returned to logs.
 */
export async function captureB00106ProducerClaimOnce({
  approval:callerApproval, credentialDirectory=process.env.CREDENTIALS_DIRECTORY,
  journalParent=FOLDER,testHooks
}={}){
 const testing=!!testHooks;
 if(testing&&process.env.NODE_TEST_CONTEXT!=='child-v8')
   fail('TEST_HOOKS_DENIED');
 if(!testing&&(process.platform!=='linux'||process.geteuid?.()!==0||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_CAPTURE_ENABLED!=='true'||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_HOST_OPERATOR_ENABLED!=='true'||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_ROOT_PUBLISHER_ENABLED!=='true'||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_ROOT_STAGE_EXECUTE!=='true'))
   fail('CAPTURE_DISABLED');
 if(!testing&&(journalParent!==FOLDER||callerApproval!==undefined))
   fail('UNTRUSTED_MANUAL_APPROVAL_DENIED');
 // Live producer intent comes only from the separately authenticated direct
 // PostgreSQL observer, never from caller/model-provided receipt IDs.
 let approval=callerApproval;
 if(!testing){
  let observed;try{
   observed=JSON.parse((await readAuthenticatedB00106RenewedProducerApproval(
    {credentialsDirectory})).toString('utf8'));
  }catch{fail('FRESH_RENEWED_DB_APPROVAL_NOT_VERIFIED')}
  if(observed?.kind!=='B00106_POSTNATIVE_RENEWED_APPROVAL_OBSERVED'||
     observed.eventCount!==12||observed.claimCount!==3||
     observed.independentReadOnly!==true||observed.grantsClaim!==false||
     observed.grantsExecution!==false||observed.grantsAck!==false||
     observed.releaseDecision!=='NO_GO_UNTIL_EXPLICIT_PRODUCER_CLAIM')
    fail('FRESH_RENEWED_DB_APPROVAL_NOT_VERIFIED');
  approval=observed.approval;
 }
 const owner=testing?{uid:process.getuid(),gid:process.getgid()}:{uid:0,gid:0};
 const approvalBytes=verifyApproval(approval);
 const loadSecret=testHooks?.secret??secretFromSystemd;
 const producerToken=await loadSecret(credentialDirectory);
 if(typeof producerToken!=='string'||producerToken.length<32||/\s/.test(producerToken))
   fail('PRODUCER_CREDENTIAL_INVALID');
 await safeDir(journalParent,owner);
 const operationDir=join(journalParent,B006_RECLAIM_BRIDGE);
 try{await mkdir(operationDir,{mode:0o700})}
 catch(e){if(e.code==='EEXIST')fail('ONCE_ALREADY_ATTEMPTED_MANUAL_RECONCILE');throw e}
 await safeDir(operationDir,owner);
 // Persist the intent before ANY network operation.
 const intent=canonicalBytes({
  kind:'B00106_POSTNATIVE_PRODUCER_ONE_SHOT_INTENT',version:1,
  bridgeId:B006_RECLAIM_BRIDGE,
  consentSha256:sha(approvalBytes),
  thirdClaimReceiptId:approval.thirdClaimReceiptId,
  custodianReceiptId:approval.custodianReceiptId,
  ownerReceiptId:approval.ownerReceiptId,
  evidenceSha256:approval.evidenceSha256,
  createdAt:new Date().toISOString(),
  releaseDecision:'NO_GO',grantsExecution:false,grantsAck:false
 });
 await durableFile(join(operationDir,NAMES[0]),intent,owner);
 await syncDir(operationDir);
 await syncDir(journalParent);
 // No retry even if the network fails after server commits.
 const sender=testHooks?.send??requestFourthClaimOnce;
 let claimBytes;
 try{claimBytes=await sender({approval,producerToken})}
 catch{fail('DELIVERY_UNCERTAIN_DO_NOT_RETRY')}
 validateClaimBytes(claimBytes,approval);
 await durableFile(join(operationDir,NAMES[1]),claimBytes,owner);
 await syncDir(operationDir);
 const entries=(await readdir(operationDir)).sort();
 if(entries.join('|')!==NAMES.slice().sort().join('|'))
   fail('UNEXPECTED_CUSTODY_FILES');
 return Object.freeze({
  stage:'B00106_POSTNATIVE_CLAIM_CAPTURED',
  bridgeId:B006_RECLAIM_BRIDGE,
  consentSha256:sha(approvalBytes),
  claimSha256:sha(claimBytes),receiptStored:true,
  producerDispatchAttempts:1,serverAcceptedClaimResponse:true,
  databaseClaimIndependentlyVerified:false,
  releaseDecision:'NO_GO',grantsExecution:false,grantsAck:false
 });
}

async function protectedFile(path,owner){
 const h=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const s=await h.stat();
  if(!s.isFile()||s.nlink!==1||s.uid!==owner.uid||
    s.gid!==owner.gid||(s.mode&0o7777)!==0o600||
    s.size<2||s.size>65536)
    fail('PROTECTED_READBACK_UNSAFE');
  return await h.readFile();
 }finally{await h.close()}
}
/** Trusted internal readback only. No network activity or retry; a missing
 * receipt means UNKNOWN, even if the server accepted the POST.
 */
export async function readCapturedB00106Claim({
  journalParent=FOLDER,testOnly=false
}={}){
 if(testOnly&&process.env.NODE_TEST_CONTEXT!=='child-v8')
   fail('TEST_READBACK_DENIED');
 if(!testOnly&&(process.platform!=='linux'||process.geteuid?.()!==0||
   journalParent!==FOLDER))
   fail('ROOT_READBACK_ONLY');
 const owner=testOnly?{uid:process.getuid(),gid:process.getgid()}:{uid:0,gid:0};
 await safeDir(journalParent,owner);
 const operationDir=join(journalParent,B006_RECLAIM_BRIDGE);
 await safeDir(operationDir,owner);
 const items=(await readdir(operationDir)).sort();
 if(items.join('|')!==NAMES.slice().sort().join('|'))
   fail('UNCERTAIN_OR_EXTRA_RECEIPT_FILES');
 const intentBytes=await protectedFile(join(operationDir,NAMES[0]),owner);
 const claimBytes=await protectedFile(join(operationDir,NAMES[1]),owner);
 let intent;
 try{intent=JSON.parse(intentBytes.toString('utf8'))}
 catch{fail('INTENT_JSON_INVALID')}
 if(!intentBytes.equals(canonicalBytes(intent))||
    intent.kind!=='B00106_POSTNATIVE_PRODUCER_ONE_SHOT_INTENT'||
    intent.version!==1||intent.bridgeId!==B006_RECLAIM_BRIDGE||
    intent.releaseDecision!=='NO_GO'||intent.grantsExecution!==false||
    intent.grantsAck!==false)
   fail('INTENT_TAMPERED');
 const approval={
  thirdClaimReceiptId:intent.thirdClaimReceiptId,
  custodianReceiptId:intent.custodianReceiptId,
  ownerReceiptId:intent.ownerReceiptId,
  evidenceSha256:intent.evidenceSha256,
  leaseSeconds:900
 };
 if(sha(verifyApproval(approval))!==intent.consentSha256)
   fail('INTENT_CONSENT_HASH_MISMATCH');
 validateClaimBytes(claimBytes,approval);
 return Object.freeze({
  kind:'B00106_POSTNATIVE_PROTECTED_PRODUCER_CLAIM',
  claimBytes:Buffer.from(claimBytes),
  receiptSha256:sha(claimBytes),
  grantsExecution:false,grantsAck:false
 });
}
