// CST-DEV B001-06 host-side non-autorun root operator.
// Three explicit modes: read-only preclaim, separately fenced one-shot
// renewed claim, and postclaim handoff from durable producer journal.
// Only the separately gated claim-approved-once mode may issue claim4.
// No mode issues Owner consent, OpenClaw native worker, result or ACK.
import {lstat,readdir} from 'node:fs/promises';
import {join,posix} from 'node:path';
import {pathToFileURL} from 'node:url';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {verifyFrozenSource} from './b00106-root-reclaim-custody.mjs';
import {readProtectedFile} from './b00105-initial-cli.mjs';
import {readAuthenticatedB00106PreclaimState,readAuthenticatedB00106RenewedProducerApproval} from './b00106-postnative-direct-reader.mjs';
import {captureB00106ProducerClaimOnce,verifyApproval} from './b00106-postnative-claim-journal.mjs';
import {verifyActualDevClaimRuntime} from './b00106-postnative-dev-runtime-gate.mjs';
import {bindPostclaimAndStageRootOnce} from './b00106-postnative-root-bound-release.mjs';
import {stagePostnativeRoot,AUTHORIZED_PREFIX} from './b00106-postnative-root-stage.mjs';
import {POSTNATIVE_ROOT_GENERATIONS} from './b00106-postnative-generation-contract.mjs';
const fail=x=>{throw Error('B00106_POSTNATIVE_HOST_OPERATOR_'+x)};
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const BATCH='cca69bba-0582-474b-aec8-1c478afbf09e';
const ORIGINAL='/etc/ai-task/b00106-reclaimed-retry1-'+BRIDGE;
const CLAIM_CUSTODY='/etc/ai-task/b00106-postnative-claim-custody';
const PINNED_DELL_TOOL='20a968d32b56dc2ab9269ce81a09a94eb609acf7';
const OWNER={uid:0,gid:0};
const allowedTest=()=>process.env.NODE_TEST_CONTEXT==='child-v8';
async function rootDirectory(path,{empty=false}={}){
 const st=await lstat(path);
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==0||st.gid!==0||
   (st.mode&0o7777)!==0o700)fail('UNTRUSTED_DIRECTORY');
 if(empty&&(await readdir(path)).length!==0)fail('PRECLAIM_DIR_ALREADY_USED');
}
async function realFrozenPlan(){
 const b=Buffer.from(await readProtectedFile(join(ORIGINAL,'plan.json'),1048576,OWNER));
 let value;try{value=JSON.parse(b.toString('utf8'))}
 catch{fail('PLAN_UNREADABLE')}
 if(!canonicalBytes(value).equals(b)||!value?.config||!value?.manifest)
  fail('ORIGINAL_PLAN_NOT_CANONICAL');
 await verifyFrozenSource(value);
 return b;
}
async function sealedCredentialPresent(name,dir){
 if(typeof dir!=='string'||!dir.startsWith('/run/credentials/')||
    dir.includes('..'))fail('SYSTEMD_MOUNT_REQUIRED');
 const path=join(dir,name),s=await lstat(path);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.uid!==0||
    ![0o400,0o600].includes(s.mode&0o777)||s.size<32)
   fail('MOUNTED_CREDENTIAL_UNVERIFIED');
}
/** Preclaim NO-GO never contacts producer. It confirms the live guarded
 * dedicated reader *rejects* the not-yet-claimed state before Owner renewal.
 */
export async function preclaimB00106RootCheck({testHooks}={}){
 if(testHooks&&!allowedTest())fail('TEST_HOOKS_DENIED');
 if(!testHooks&&(process.platform!=='linux'||process.geteuid?.()!==0))
  fail('ROOT_REQUIRED');
 const directory=testHooks?.rootDirectory??rootDirectory;
 for(const p of [AUTHORIZED_PREFIX,POSTNATIVE_ROOT_GENERATIONS,CLAIM_CUSTODY])
  await directory(p,{empty:true});
 const source=testHooks?.loadPlan??realFrozenPlan;
 await source();
 const creds=testHooks?.checkCredential??sealedCredentialPresent;
 const dir=process.env.CREDENTIALS_DIRECTORY;
 for(const name of ['ai-task-b00106-producer-token','ai-task-b00106-observer-dev-dsn'])
  await creds(name,dir);
 const reader=testHooks?.reader??readAuthenticatedB00106PreclaimState;
 const result=await reader();
 let proof;try{proof=Buffer.isBuffer(result)?JSON.parse(result.toString('utf8')):result}
 catch{fail('PRECLAIM_READER_MALFORMED')}
 if(proof?.kind!=='B00106_POSTNATIVE_EXACT_PRECLAIM_READBACK'||
   proof?.eventCount!==10||proof?.claimCount!==3||
   proof?.oldLeaseExpired!==true||proof?.oldApprovalExpired!==true||
   proof?.readOnly!==true||proof?.releaseDecision!=='NO_GO'||
   proof?.grantsClaim!==false||proof?.grantsExecution!==false||
   proof?.grantsAck!==false)
  fail('EXACT_PRECLAIM_READER_PROOF_REQUIRED');
 return Object.freeze({stage:'B00106_PRECLAIM_ROOT_READONLY_GATES_PASS',
  candidateGeneration:false,claimAttempted:false,workerInvocations:0,
  grantsClaim:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_OWNER_CUSTODIAN_NOT_RENEWED'});
}
/** Only the explicitly gated "claim-approved-once" mode may contact the
 * producer. The claim request is reconstructed from a NEW 12-event pair
 * observed by the independent PostgreSQL reader, never supplied by caller.
 * The low-level journal itself performs a second independent read and
 * enforces durable intent BEFORE one and only one producer POST.
 * This does NOT authorize native worker, result, ACK, or root release.
 */
export async function claimB00106RenewedOnce({testHooks}={}){
 if(testHooks&&!allowedTest())fail('TEST_HOOKS_DENIED');
 if(!testHooks&&(process.platform!=='linux'||process.geteuid?.()!==0||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_CAPTURE_ENABLED!=='true'||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_HOST_OPERATOR_ENABLED!=='true'||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_ROOT_PUBLISHER_ENABLED!=='true'||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_ROOT_STAGE_EXECUTE!=='true'))
  fail('CLAIM_ROOT_OPERATOR_DISABLED');
 const runtime=testHooks?.runtimeReady??verifyActualDevClaimRuntime;
 const health=await runtime();
 if(health?.kind!=='B00106_DEV_RUNTIME_CLAIM_ENDPOINT_READY'||
    health.healthy!==true||health.workerEnabled!==false||
    health.grantsClaim!==false||health.grantsExecution!==false||
    health.grantsAck!==false)
   fail('DEV_RUNTIME_CLAIM_ENDPOINT_NOT_READY');
 const checkDir=testHooks?.rootDirectory??rootDirectory;
 for(const folder of [CLAIM_CUSTODY,AUTHORIZED_PREFIX,POSTNATIVE_ROOT_GENERATIONS])
  await checkDir(folder,{empty:true});
 const loadPlan=testHooks?.loadPlan??realFrozenPlan;
 const p=await loadPlan();if(!Buffer.isBuffer(p))fail('FROZEN_PLAN_REQUIRED');
 const checkCred=testHooks?.checkCredential??sealedCredentialPresent;
 const dir=process.env.CREDENTIALS_DIRECTORY;
 for(const n of ['ai-task-b00106-producer-token','ai-task-b00106-observer-dev-dsn'])
  await checkCred(n,dir);
 const reader=testHooks?.renewedReader??readAuthenticatedB00106RenewedProducerApproval;
 const raw=await reader();
 let proof;try{proof=Buffer.isBuffer(raw)?JSON.parse(raw.toString('utf8')):raw}
 catch{fail('RENEWED_APPROVAL_READBACK_MALFORMED')}
 if(proof?.kind!=='B00106_POSTNATIVE_RENEWED_APPROVAL_OBSERVED'||
    proof.batchId!==BATCH||proof.bridgeId!==BRIDGE||
    proof.eventCount!==12||proof.claimCount!==3||
    proof.independentReadOnly!==true||proof.grantsClaim!==false||
    proof.grantsExecution!==false||proof.grantsAck!==false||
    !Number.isFinite(proof.latestCustodianAgeMs)||
    !Number.isFinite(proof.latestOwnerAgeMs)||
    proof.latestCustodianAgeMs<0||proof.latestCustodianAgeMs>120000||
    proof.latestOwnerAgeMs<0||proof.latestOwnerAgeMs>120000||
    proof.releaseDecision!=='NO_GO_UNTIL_EXPLICIT_PRODUCER_CLAIM')
  fail('RENEWED_OWNER_AND_CUSTODIAN_NOT_VERIFIED');
 try{verifyApproval(proof.approval)}
 catch{fail('RENEWED_APPROVAL_BYTES_UNVERIFIED')}
 const send=testHooks?.capture??captureB00106ProducerClaimOnce;
 const captured=await send({});
 if(captured?.stage!=='B00106_POSTNATIVE_CLAIM_CAPTURED'||
    captured.producerDispatchAttempts!==1||
    captured.receiptStored!==true||
    captured.databaseClaimIndependentlyVerified!==false||
    captured.grantsExecution!==false||captured.grantsAck!==false)
   fail('PRODUCER_CAPTURE_UNVERIFIED_STOP_RECONCILE');
 return Object.freeze({
  stage:'B00106_RENEWED_PRODUCER_CLAIM_CAPTURED_FOR_INDEPENDENT_RECONCILE',
  bridgeId:BRIDGE,producerPostAttempts:1,
  workerInvocations:0,ackIssued:0,grantsClaim:false,
  grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_UNTIL_INDEPENDENT_POSTCLAIM_READER_AND_ROOT_HANDOFF'
 });
}
/** Never creates a claim; authentic 13-event claim MUST already be present
 * and durably captured in root custody. Only then one distinct DELL handoff.
 * No test hooks are accepted in real deployment.
 */
export async function postclaimB00106RootHandoffOnce({testHooks}={}){
 if(testHooks&&!allowedTest())fail('TEST_HOOKS_DENIED');
 if(!testHooks&&(process.platform!=='linux'||process.geteuid?.()!==0||
    process.env.AI_TASK_DEV_B00106_POSTNATIVE_HOST_OPERATOR_ENABLED!=='true'||
    process.env.AI_TASK_DEV_B00106_POSTNATIVE_ROOT_PUBLISHER_ENABLED!=='true'||
    process.env.AI_TASK_DEV_B00106_POSTNATIVE_ROOT_STAGE_EXECUTE!=='true'))
   fail('POSTCLAIM_ROOT_OPERATOR_DISABLED');
 const source=testHooks?.loadPlan??realFrozenPlan;
 const planBytes=await source();
 if(!Buffer.isBuffer(planBytes))fail('FROZEN_PLAN_UNVERIFIED');
 const binder=testHooks?.bind??bindPostclaimAndStageRootOnce;
 const prepared=await binder({planBytes,reviewedToolCommit:PINNED_DELL_TOOL});
 if(prepared?.stage!=='B00106_POSTNATIVE_BOUND_ROOT_FILES_READY'||
   prepared.grantsClaim!==false||prepared.grantsExecution!==false||
   prepared.grantsAck!==false||typeof prepared.generationId!=='string')
   fail('ROOT_BOUND_RELEASE_UNVERIFIED');
 const stage=testHooks?.stage??stagePostnativeRoot;
 // This is an absolute VPS Linux path, even when the synthetic tests run on DELL Windows.
 const verified=await stage({authorizedDir:posix.join(AUTHORIZED_PREFIX,prepared.generationId)});
 if(verified?.stage!=='B00106_POSTNATIVE_ROOT_HANDOFF_STAGED'||
   verified.generationId!==prepared.generationId||
   verified.workerInvocations!==0||verified.claimsIssued!==0||
   verified.ackIssued!==0)
   fail('STAGED_HANDOFF_UNVERIFIED');
 return Object.freeze({stage:'B00106_POSTCLAIM_TOKEN_FREE_DELL_HANDOFF_READY',
  generationId:prepared.generationId,releaseSha256:prepared.releaseSha256,
  handoffInstructionSha256:verified.instructionSha256,
  producerClaimIssuedByThisModule:false,workerInvocations:0,ackIssued:0,
  grantsClaim:false,grantsExecution:false,grantsAck:false});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const mode=process.argv[2];
 try{
  if(process.argv.length!==3||
    !['preclaim','claim-approved-once','publish-postclaim-once'].includes(mode))
   fail('MODE_REQUIRED');
  const result=mode==='preclaim'?await preclaimB00106RootCheck():
    mode==='claim-approved-once'?await claimB00106RenewedOnce():
    await postclaimB00106RootHandoffOnce();
  console.log(JSON.stringify(result));
 }catch(e){
  const err=e?.message??'';
  console.error(JSON.stringify({stage:'B00106_POSTNATIVE_HOST_OPERATOR_NO_GO',
   error:/^B00106_[A-Z0-9_]+$/.test(err)?err:'ROOT_OPERATOR_RECONCILIATION_REQUIRED'}));
  process.exitCode=2;
 }
}
