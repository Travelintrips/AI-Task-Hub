#!/usr/bin/env node
// VPS-only, explicit reconciliation adapter. Import is inert; credentials never leave this process.
import {readFile,lstat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {createNoEffectReconciliation,validateOriginalReconciliation,RECONCILE_SCOPE,RECONCILE_PRIOR,
 ORIGINAL_INSTRUCTION_SHA256,ORIGINAL_MANIFEST_SHA256} from './b00105-no-effect-reconciliation.mjs';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';

const ORIGINAL='/opt/ai-task-b00105-release-20261203';
const ROOT='/etc/ai-task/b00105-initial-20261203';
const checkout=fileURLToPath(new URL('../../',import.meta.url));
const own=['scripts/dev/b00105-no-effect-reconciliation.mjs','scripts/dev/b00105-no-effect-reconciliation-cli.mjs'];
const reused=['scripts/dev/b00105-initial-orchestration.mjs','artifacts/api-server/src/lib/b00105-failed-recovery.mjs','artifacts/api-server/src/lib/b00104-worker-evidence.mjs'];
export const RECONCILE_NAMES=Object.freeze({
 journal:'normal-reconciliation-state.json',readback:'normal-reconciliation-readback.json',release:'normal-reconciliation-release.json',
 handoff:'normal-reconciliation-instruction.json',claim:'normal-reconciliation-claim-result.json',
 native:'normal-reconciliation-native-worker-run.json',attempt1:'normal-reconciliation-attempt1.json',
 observed:'normal-reconciliation-observed-evidence.json',failure:'normal-reconciliation-fail-result.json',
 checkpoint:'normal-reconciliation-owner-checkpoint-input.json',
 noEffect:'no-effect-verification-'+RECONCILE_PRIOR.blockedRunId+'.json',
});
const require=(v,code)=>{if(!v)throw Error('B00105_RECONCILE_'+code);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function parseReconciliationStage(args){
 require(args.length===1&&['claim','fail'].includes(args[0]),'STAGE_REQUIRED');return args[0];
}
export async function readReconciliationJournal(store){
 const entry=await store.readEntry(RECONCILE_NAMES.journal);
 if(!entry.found)return undefined;
 require(entry.value&&typeof entry.value==='object'&&!Array.isArray(entry.value),'EXISTING_JOURNAL_INVALID');
 return entry.value;
}
export async function materializeReconciliation(store,stage,result){
 const preserve=async(name,value)=>{
  const old=await store.readEntry(name);
  if(old.found){require(canonicalJson(old.value)===canonicalJson(value),'IMMUTABLE_ARTIFACT_MISMATCH');return;}
  await store.write(name,value);
  const saved=await store.readEntry(name);
  require(saved.found&&canonicalJson(saved.value)===canonicalJson(value),'ARTIFACT_UNCONFIRMED');
 };
 if(stage==='claim'){
  const {handoff,alreadyClaimed,...safe}=result;
  require(handoff&&result.handoffSha256===sha(canonicalJson(handoff)+'\n'),'HANDOFF_HASH_MISMATCH');
  await preserve(RECONCILE_NAMES.handoff,handoff);
  await preserve(RECONCILE_NAMES.claim,{...safe,handoff});
  return {...safe,...(alreadyClaimed?{alreadyClaimed:true}:{}),handoffPath:join(ROOT,RECONCILE_NAMES.handoff)};
 }
 const {ownerCheckpointInput,...safe}=result;
 require(ownerCheckpointInput,'FAILURE_CHECKPOINT_REQUIRED');
 await preserve(RECONCILE_NAMES.failure,result);await preserve(RECONCILE_NAMES.checkpoint,ownerCheckpointInput);
 return {...safe,ownerCheckpointInputPath:join(ROOT,RECONCILE_NAMES.checkpoint)};
}
async function assertOwnSource(release){
 const options={cwd:checkout,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000};
 require(execFileSync('git',['rev-parse','HEAD'],options).trim()===release.adapterCommit,'REVIEWED_ADAPTER_COMMIT_REQUIRED');
 execFileSync('git',['ls-files','--error-unmatch','--',...own,...reused],options);
 execFileSync('git',['diff','--quiet','HEAD','--',...own,...reused],options);
 for(const path of reused)require((await readFile(join(checkout,path))).equals(await readFile(join(ORIGINAL,path))),'PINNED_PROTOCOL_CHANGED');
}
export async function runReconciliationCli(args=process.argv.slice(2),environment=process.env){
 const stage=parseReconciliationStage(args);
 require(environment.AI_TASK_DEV_B00105_INITIAL_EXECUTE==='true'&&process.getuid?.()===0,'EXPLICIT_ROOT_EXECUTION_REQUIRED');
 // Import the original protected adapter from its unchanged worker release, not this newer checkout.
 const {openPrivateStore,readProtectedFile,selectCanonicalEnvironment,assertApprovedCheckout}=await import(pathToFileURL(join(ORIGINAL,'scripts/dev/b00105-initial-cli.mjs')).href);
 for(const path of ['/etc','/etc/ai-task']){
  const s=await lstat(path);require(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===0&&s.gid===0&&(s.mode&0o022)===0,'PROTECTED_PARENT_REQUIRED');
 }
 const store=await openPrivateStore(ROOT);
 return store.withLock(async()=>{
  const read=name=>readProtectedFile(join(ROOT,name));
  const [planText,originalText,noEffectText,readbackText,releaseText,instructionText]=await Promise.all([
   read('approved-source-plan.json'),read('state.json'),read(RECONCILE_NAMES.noEffect),read(RECONCILE_NAMES.readback),
   read(RECONCILE_NAMES.release),read('phase1-instruction.json')]);
  const plan=JSON.parse(planText),original=JSON.parse(originalText),noEffect=JSON.parse(noEffectText),readback=JSON.parse(readbackText),release=JSON.parse(releaseText);
  const pins={originalStateSha256:sha(originalText),noEffectSha256:sha(noEffectText),readbackSha256:sha(readbackText),
   releaseSha256:sha(releaseText),instructionSha256:sha(instructionText),manifestSha256:sha(canonicalJson(plan.manifest)+'\n')};
  require(pins.instructionSha256===ORIGINAL_INSTRUCTION_SHA256&&pins.manifestSha256===ORIGINAL_MANIFEST_SHA256,'WORKER_INPUT_CHANGED');
  validateOriginalReconciliation({plan,original,noEffect,pins,release});
  await assertApprovedCheckout(plan);await assertOwnSource(release);
  const env=selectCanonicalEnvironment(await readProtectedFile('/etc/ai-task/development.env'),environment);
  const api=createNoEffectReconciliation({env,plan,original,noEffect,pins,release,readback,
   readJournal:()=>readReconciliationJournal(store),writeJournal:value=>store.write(RECONCILE_NAMES.journal,value)});
  let result;
  if(stage==='claim')result=await api.claim();
  else{
   const [native,artifact,observedText]=await Promise.all([read(RECONCILE_NAMES.native),read(RECONCILE_NAMES.attempt1),read(RECONCILE_NAMES.observed)]);
   const observed=JSON.parse(observedText);
   require(observed.nativeReceiptSha256===sha(native),'OBSERVED_NATIVE_HASH_REQUIRED');
   result=await api.reportFailure({workerRun:JSON.parse(native),observedEvidence:{...observed,bytes:artifact}});
  }
  return materializeReconciliation(store,stage,result);
 });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===fileURLToPath(pathToFileURL(process.argv[1]))){
 runReconciliationCli().then(result=>console.log(JSON.stringify(result))).catch(error=>{
  const code=/^B00105_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00105_RECONCILE_LOCAL_STATE_REQUIRED';
  console.error(JSON.stringify({status:'B00105_RECONCILIATION_BLOCKED',code}));process.exitCode=1;
 });
}
