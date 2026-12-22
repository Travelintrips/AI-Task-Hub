// Root-only forward V2 initial producer. Preserve the reviewed operational
// coordinator, source manifest, one-shot reservation journal and all gates.
// Only the reserve HTTP wait budget changes; no request is repeated.
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {openPrivateStore,readProtectedFile} from './b00105-initial-cli.mjs';
import {selectExistingSuccessorTokens} from './b00106-successor-cli.mjs';
import {createSuccessorCoordinator,successorTransport} from './b00106-successor-coordinator.mjs';
import {B006_SOURCE_FILES,sourceManifest} from './b00106-openai-solution-orchestration.mjs';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {loadSuccessorRootPlan,SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
import {inspectReplacementBlockedReservationCheckpoint} from '../../artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {readIndependentDevHoldReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {REPLACEMENT_ID} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {clickConsentStatement} from '../../artifacts/api-server/src/lib/b00106-replacement-click-review.mjs';
const ROOT=SUCCESSOR_ACTIVATION_ROOT,checkout=fileURLToPath(new URL('../../',import.meta.url));
const deny=x=>{throw Error('B00106_V2_INITIAL_'+x)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
export const RESERVATION_WAIT_MS=120000;
// Pure transport constructor; external fetch injection exists for fixtures only.
// The exact existing producer transport still owns paths, authentication,
// response verification and uncertainty handling. Other actions keep 45s.
// Static diagnostic categories only; no response bodies, IDs or secrets enter
// the immutable journal. The pinned coordinator's other actions are unchanged.
const reserveConflicts=new Map([
 ['B00106_RECOVERY_GITHUB_AUTHENTICATED_CURRENT_REVIEW_REQUIRED','REVIEW_FRESHNESS'],
 ['B00106_RECOVERY_GITHUB_REVIEW_CHANGED_DURING_REFRESH','REVIEW_CHANGED'],
 ['B00106_RECOVERY_GITHUB_DISTINCT_EXACT_APPROVAL_REQUIRED','REVIEW_DENIED'],
 ['B00106_RECOVERY_GITHUB_REQUIRED_CI_NOT_PASS','REVIEW_CI'],
 ['B00106_SUCCESSOR_CHECKPOINT_AUTHENTICATED_BLOCKED_RESERVATION_REQUIRED','CHECKPOINT_FRESHNESS'],
 ['B00106_SUCCESSOR_CHECKPOINT_REFRESH_CHECKPOINT_CHANGED','CHECKPOINT_CHANGED'],
 ['B00106_SUCCESSOR_CHECKPOINT_REFRESH_ABSENCE_CHANGED','ABSENCE_CHANGED'],
 ['B00106_REFRESH_CONSUMPTION_CURRENT_MANIFEST_MISMATCH','MANIFEST_CHANGED'],
 ['B00106_REFRESH_CONSUMPTION_IMMUTABLE_OTP_HISTORY_CHANGED','HISTORY_CHANGED'],
 ['B00106_SUCCESSOR_RESERVATION_PARENT_NOT_EXCLUDED_OR_CHANGED','PARENT_CHANGED'],
 ['B00106_SUCCESSOR_RESERVATION_REPLACEMENT_COLLISION_OR_SESSION','COLLISION'],
 ['B00106_SUCCESSOR_RESERVATION_COMMIT_OUTCOME_UNCERTAIN_NO_RETRY','COMMIT_UNCERTAIN'],
 ['B00106_REFRESH_CONSUMPTION_ATOMIC_PAIR_BINDING','PAIR_BINDING'],
 ['B00106_REFRESH_CONSUMPTION_ATOMIC_PAIR_RECEIPT','PAIR_RECEIPT']
]);
async function reserveConflictLabel(r){
 try{
  const length=Number(r.headers.get('content-length'));
  if(!Number.isInteger(length)||length<1||length>512)return '';
  const reader=r.clone().body.getReader(),bytes=Buffer.alloc(length);let used=0;
  for(;;){const {done,value}=await reader.read();if(done)break;
   if(!value.length||used+value.length>length){void reader.cancel().catch(()=>{});return ''}
   bytes.set(value,used);used+=value.length;}
  if(used!==length)return '';
  const body=JSON.parse(bytes.toString('utf8'));
  return body&&Object.keys(body).length===1&&typeof body.error==='string'?reserveConflicts.get(body.error)??'':'';
 }catch{return ''}
}
export function v2InitialTransport({token,fetchImpl=fetch,signalFactory=AbortSignal.timeout}={}){
 const standard=successorTransport({token,kind:'producer',enabled:true,fetchImpl});
 return (action,body)=>{
  if(!['reserve','preflight','claim-initial'].includes(action))deny('INITIAL_ACTION_ONLY');
  if(action!=='reserve')return standard(action,body);
  let label='';
  const reserve=successorTransport({token,kind:'producer',enabled:true,fetchImpl:async(url,opts)=>{
   const r=await fetchImpl(url,{...opts,signal:signalFactory(RESERVATION_WAIT_MS)});
   if(r.status===409)label=await reserveConflictLabel(r);
   return r;
  }});
  return reserve(action,body).catch(e=>{
   if(label&&e?.message==='B00106_SUCCESSOR_COORDINATOR_HTTP_409')throw Error(e.message+'_'+label);
   throw e;
  });
 };
}
export function bindV2InitialPlan({plan,checkpoint,release,activeSha,now=Date.now()}={}){
 const a=release?.b00106RefreshActivation,s=clickConsentStatement(a?.statement,now);
 if(!sha(activeSha)||release?.kind!=='CST_DEV_INDEPENDENT_HOLD_RELEASE'||release.environment!=='CST-DEV'||release.mergeSha!==activeSha||
  release.grantsClaim!==false||release.grantsExecution!==false||release.grantsAck!==false||
  s.consentBaseSha!==activeSha||s.deployedSha!==release.priorMergeSha||!Number.isSafeInteger(a.consentPrNumber)||a.consentPrNumber<=0||!sha(a.approvalHead)||
  Date.parse(s.deadline)-now<RESERVATION_WAIT_MS+60000||plan?.successorId!==REPLACEMENT_ID||checkpoint?.successorId!==REPLACEMENT_ID||
  checkpoint.replacementAbsenceVerified!==true||checkpoint.reservation!==undefined||checkpoint.independentDbAuthenticated!==true||checkpoint.rootCustodyVerified!==true||
  checkpoint.historicalExclusionVerified!==true||checkpoint.reviewVerified!==true||checkpoint.scopePolicyVerified!==true||checkpoint.databaseFenceVerified!==true||
  checkpoint.grantsClaim!==false||checkpoint.grantsExecution!==false||checkpoint.grantsAck!==false||
  checkpoint.candidateSha!==plan.candidateSha||checkpoint.mergeSha!==plan.mergeSha||checkpoint.configSha256!==plan.configSha256||
  s.candidateSha!==plan.candidateSha||s.mergeSha!==plan.mergeSha||s.manifestSha256!==checkpoint.manifestSha256||
  s.exclusionSha256!==checkpoint.manifest?.exclusionSha256||s.reviewEvidenceSha256!==checkpoint.manifest?.reviewEvidenceSha256||
  s.parentHistorySha256!==checkpoint.manifest?.parentHistorySha256||s.archiveHistorySha256!==checkpoint.manifest?.archivedHistorySha256||
  s.predecessorAcceptanceSha256!==checkpoint.manifest?.predecessorAcceptanceSha256)
  deny('SCOPE_CHANGED');
 return plan;
}
const git=(args)=>execFileSync('git',args,{cwd:checkout,timeout:10000,stdio:['ignore','pipe','ignore']});
async function pinnedProducerManifest(plan){
 // The current forward release may update server reservation/receiver code,
 // but these producer and worker files must remain byte-identical to the
 // operational candidate. Only this reviewed adapter is new.
 const paths=[...B006_SOURCE_FILES,'scripts/dev/b00105-initial-cli.mjs','scripts/dev/b00106-successor-cli.mjs',
  'scripts/dev/b00106-successor-coordinator.mjs','scripts/dev/b00106-openai-solution-orchestration.mjs',
  'scripts/dev/b00106-successor-host-checkpoint.mjs','artifacts/api-server/src/lib/b00106-replacement-generation.mjs'];
 const files={};for(const path of paths){const expected=git(['show',plan.candidateSha+':'+path]),actual=await readFile(join(checkout,path));
  if(!expected.equals(actual))deny('PINNED_PRODUCER_SOURCE_CHANGED');if(B006_SOURCE_FILES.includes(path))files[path]=actual;}
 return sourceManifest(plan.candidateSha,files);
}
async function run(args){
 if(args.length!==1||args[0]!=='initial'||process.platform!=='linux'||process.geteuid?.()!==0||
  process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development'||
  process.env.B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED!=='true'||process.env.B00106_SUCCESSOR_COORDINATOR_ENABLED!=='true'||
  process.env.B00106_REPLACEMENT_RUNTIME_ENABLED!=='true'||process.env.AI_TASK_DEV_B00106_EXECUTE!=='true'||
  process.env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='false'||process.env.NODE_TEST_CONTEXT!==undefined)deny('ROOT_DEFAULT_OFF');
 const head=git(['rev-parse','HEAD']).toString().trim();if(!sha(head)||git(['status','--porcelain=v1','--untracked-files=no']).toString().trim())deny('SOURCE_CHANGED');
 const script=`import {readB00106ReplacementBlockedReservationCheckpoint} from './artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {isB00106ReplacementRefreshLiveEnabled} from './artifacts/api-server/src/lib/b00106-successor-runtime-gate.mjs';
if(!isB00106ReplacementRefreshLiveEnabled()||process.env.B00106_REPLACEMENT_CLICK_REVIEW_ENABLED!=='true'||process.env.AI_TASK_DEV_B00106_EXECUTE!=='true')throw Error('RUNTIME_OFF');
const p=await readB00106ReplacementBlockedReservationCheckpoint();console.log(JSON.stringify({sha:process.env.B00106_SUCCESSOR_SOURCE_MERGE,checkpoint:p}));`;
 const response=JSON.parse(execFileSync('docker',['exec','ai-task-development','node','--input-type=module','-e',script],{timeout:35000,stdio:['ignore','pipe','ignore'],maxBuffer:65536}).toString());
 if(response.sha!==head)deny('EXACT_RUNNING_SOURCE_REQUIRED');
 const checkpoint=inspectReplacementBlockedReservationCheckpoint(response.checkpoint);
 const release=JSON.parse(await readProtectedFile('/etc/ai-task/dev-independent-release/release-'+head+'/release.json',65536));
 await readIndependentDevHoldReview({prNumber:release.prNumber,candidateSha:release.candidateSha,expectedMergeSha:head});
 const plan=bindV2InitialPlan({plan:await loadSuccessorRootPlan(),checkpoint,release,activeSha:head});
 const manifest=await pinnedProducerManifest(plan),store=await openPrivateStore(ROOT+'/coordinator/'+REPLACEMENT_ID);
 // This adapter is for exactly one new initial intent. The original pinned
 // CLI remains the only resume path for a known successful reservation.
 if((await store.readEntry('state.json')).found)deny('EXISTING_INTENT_RECONCILE');
 const tokens=selectExistingSuccessorTokens(await readProtectedFile('/etc/ai-task/development.env'));
 const coordinator=createSuccessorCoordinator({config:plan.config,manifest,successorId:REPLACEMENT_ID,store,request:v2InitialTransport({token:tokens.producer}),
  writeHandoff:async(phase,ins)=>{if(phase!=='initial')deny('PHASE');const name='handoff-initial.json',old=await store.readEntry(name);
   if(old.found){if(canonicalJson(old.value)!==canonicalJson(ins))deny('HANDOFF_CHANGED')}else await store.write(name,ins);
   return {instructionSha256:evidenceHash(canonicalJson(ins)+'\n')};}});
 const result=await coordinator.initial();
 return {stage:'initial',successorId:REPLACEMENT_ID,...(result.pending?{pending:true,phase:result.phase,instructionSha256:result.instructionSha256}:{}),
  ...(result.waiting?{waiting:true,reason:result.reason}: {})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await run(process.argv.slice(2))))}
 catch(e){console.error(JSON.stringify({stage:'B00106_V2_INITIAL_RECONCILIATION_REQUIRED',error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_V2_INITIAL_UNCERTAIN'}));process.exitCode=2}
}
