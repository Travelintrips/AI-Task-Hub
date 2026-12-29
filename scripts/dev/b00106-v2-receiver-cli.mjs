// Root-only V2 receiver adapter. Operational candidate worker source remains
// pinned by its existing producer CLI. The receiver uses the current reviewed
// V2 application and its independent root checkpoint, never caller evidence.
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readProtectedFile,openPrivateStore} from './b00105-initial-cli.mjs';
import {loadSuccessorRootPlan,SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
import {selectExistingSuccessorTokens,completeSuccessorOnce} from './b00106-successor-cli.mjs';
import {successorTransport} from './b00106-successor-coordinator.mjs';
import {inspectSuccessorReceiverSocketProof,inspectReplacementStateHostCheckpoint} from '../../artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {readIndependentDevHoldReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {REPLACEMENT_ID} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {CLICK_KIND} from '../../artifacts/api-server/src/lib/b00106-replacement-click-review.mjs';
const deny=x=>{throw Error('B00106_V2_RECEIVER_'+x)};
const sha=x=>typeof x==='string'&&/^[0-9a-f]{40}$/.test(x);
const checkout=fileURLToPath(new URL('../../',import.meta.url));
const ROOT=SUCCESSOR_ACTIVATION_ROOT;
export function bindV2ReceiverPlan({plan,checkpoint,release,activeSha}={}){
 const m=release?.b00106RefreshActivation,s=m?.statement,p=checkpoint?.reservation?.payload,c=checkpoint?.reservation?.refreshConsumption;
 if(!sha(activeSha)||release?.environment!=='CST-DEV'||release.mergeSha!==activeSha||s?.kind!==CLICK_KIND||
  plan?.successorId!==REPLACEMENT_ID||checkpoint?.successorId!==REPLACEMENT_ID||
  !['WAITING_FOR_ACK','COMPLETED'].includes(checkpoint.replacementStatus)||
  checkpoint.candidateSha!==plan.candidateSha||checkpoint.mergeSha!==plan.mergeSha||
  checkpoint.configSha256!==plan.configSha256||checkpoint.manifestSha256!==s.manifestSha256||
  s.candidateSha!==plan.candidateSha||s.mergeSha!==plan.mergeSha||
  checkpoint.manifest?.exclusionSha256!==s.exclusionSha256||
  p?.version!==2||p.refreshProofDomain!==CLICK_KIND||p.refreshApprovalPr!==m.consentPrNumber||
  p.refreshApprovalHead!==m.approvalHead||p.refreshConsentBaseSha!==s.consentBaseSha||
  p.refreshDeployedSha!==s.deployedSha||p.refreshDeadline!==s.deadline||
  c?.independentReadback!==true||c.proofDomain!==CLICK_KIND||
  c.proofSha256!==p.refreshProofSha256||c.receiptId!==checkpoint.reservation.receiptId||
  c.grantsClaim!==false||c.grantsExecution!==false||c.grantsAck!==false)
  deny('SCOPE_CHANGED');
 return Object.freeze({...plan,exclusionSha256:checkpoint.manifest.exclusionSha256});
}
function git(args){return execFileSync('git',args,{cwd:checkout,timeout:10000,stdio:['ignore','pipe','ignore']}).toString().trim()}
async function run(args){
 if(args.length!==1||!['complete','final-readback'].includes(args[0])||process.platform!=='linux'||process.geteuid?.()!==0||
  process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development'||
  process.env.B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED!=='true'||process.env.B00106_SUCCESSOR_RECEIVER_EXECUTE!=='true'||
  process.env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='false')deny('ROOT_DEFAULT_OFF');
 const stage=args[0],head=git(['rev-parse','HEAD']);
 if(!sha(head)||git(['status','--porcelain=v1','--untracked-files=no']))deny('SOURCE_CHANGED');
 const script=`import {readB00106ReplacementStateHostCheckpoint} from './artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {isB00106ReplacementRefreshLiveEnabled} from './artifacts/api-server/src/lib/b00106-successor-runtime-gate.mjs';
if(!isB00106ReplacementRefreshLiveEnabled()||process.env.B00106_REPLACEMENT_CLICK_REVIEW_ENABLED!=='true'||process.env.B00106_SUCCESSOR_RECEIVER_EXECUTE!=='true')throw Error('RUNTIME_OFF');
const p=await readB00106ReplacementStateHostCheckpoint();console.log(JSON.stringify({sha:process.env.B00106_SUCCESSOR_SOURCE_MERGE,checkpoint:p}));`;
 const response=JSON.parse(execFileSync('docker',['exec','ai-task-development','node','--input-type=module','-e',script],{timeout:35000,stdio:['ignore','pipe','ignore'],maxBuffer:65536}).toString());
 if(response.sha!==head)deny('EXACT_RUNNING_SOURCE_REQUIRED');
 const checkpoint=inspectReplacementStateHostCheckpoint(response.checkpoint);
 const release=JSON.parse(await readProtectedFile('/etc/ai-task/dev-independent-release/release-'+head+'/release.json',65536));
 await readIndependentDevHoldReview({prNumber:release.prNumber,candidateSha:release.candidateSha,expectedMergeSha:head});
 const plan=bindV2ReceiverPlan({plan:await loadSuccessorRootPlan(),checkpoint,release,activeSha:head});
 const tokens=selectExistingSuccessorTokens(await readProtectedFile('/etc/ai-task/development.env'));
 const request=successorTransport({token:tokens.receiver,kind:'receiver',enabled:true});
 let proof;
 if(stage==='final-readback'||checkpoint.replacementStatus==='COMPLETED'){
  proof=inspectSuccessorReceiverSocketProof(await request('final-readback'),{terminal:true,replacement:true});
  if(proof.successorId!==plan.successorId||proof.candidateSha!==plan.candidateSha||proof.mergeSha!==plan.mergeSha||proof.configSha256!==plan.configSha256||proof.exclusionSha256!==plan.exclusionSha256)deny('FINAL_SCOPE_CHANGED');
 }else{
  proof=await completeSuccessorOnce({store:await openPrivateStore(ROOT+'/receiver-journal/'+REPLACEMENT_ID),request,plan});
 }
 return {kind:proof.kind,successorId:proof.successorId,bridgeStatus:proof.bridgeStatus,logicalStatus:proof.logicalStatus,
  eventCount:proof.eventCount,ackReceiptId:proof.ackReceiptId,acceptanceReceiptId:proof.acceptanceReceiptId,acceptanceProofHash:proof.acceptanceProofHash};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await run(process.argv.slice(2))))}
 catch(e){console.error(JSON.stringify({error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_V2_RECEIVER_RECONCILIATION_REQUIRED'}));process.exitCode=2}
}
