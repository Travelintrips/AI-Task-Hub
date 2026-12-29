#!/usr/bin/env node
// Explicit, root-only G3 coordinator; never starts a worker or schedules a
// dispatch. Uses protected handoff files plus existing distinct service tokens.
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {openPrivateStore,readProtectedFile} from './b00105-initial-cli.mjs';
import {assertSuccessorCheckout,parseSuccessorCliStage,selectExistingSuccessorTokens} from './b00106-successor-cli.mjs';
import {SUCCESSOR_ACTIVATION_ROOT,readSuccessorRootProtectedFile} from './b00106-successor-host-checkpoint.mjs';
import {generation3RuntimeConfigured,generation3NativeConfig} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {G3_REPAIR,generation3RepairSettings,readGeneration3RepairReview} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {inspectGeneration3ReceiverCheckpoint} from '../../artifacts/api-server/src/lib/b00106-generation3-receiver-checkpoint.mjs';
import {readIndependentDevHoldReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {generation3ContinuationReviewSettings,generation3ContinuationRenewalSettings,readGeneration3ContinuationReview} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
import {readGeneration3ForwardSourceGit,readGeneration3ForwardCheckout} from './b00106-generation3-forward-source-readonly.mjs';
import {continuationRenewalBinding} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs';
import {buildGeneration3RenewalHandoff} from './b00106-generation3-continuation-worker.mjs';
import {createSuccessorCoordinator,successorTransport} from './b00106-successor-coordinator.mjs';
const root=SUCCESSOR_ACTIVATION_ROOT,i=generation3Identity(),deny=x=>{throw Error('B00106_G3_COORDINATOR_'+x)};
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===k.slice().sort().join('|');
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const checkout=fileURLToPath(new URL('../../',import.meta.url));
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
async function canonicalRead(path,max){
 const bytes=await readSuccessorRootProtectedFile(path,max);let value;
 try{value=JSON.parse(bytes.toString('utf8'))}catch{deny('CANONICAL_READ')}
 if(bytes.toString('utf8')!==canonicalJson(value)+'\n')deny('CANONICAL_READ');
 return value;
}
export function inspectGeneration3CoordinatorPlan(plan,settings,config){
 if(!exact(plan,['kind','successorId','generation','environment','candidateSha','mergeSha','manifestSha256','reviewEvidenceSha256','configSha256','exclusionSha256','consentPr','consentHead','deadline'])||
 plan.kind!=='CST_DEV_B00106_GENERATION3_COORDINATOR_PLAN_V1'||plan.successorId!==i.bridgeJobId||plan.generation!==3||plan.environment!=='CST-DEV'||
 plan.candidateSha!==settings.review.candidateSha||plan.mergeSha!==settings.review.expectedMergeSha||
 plan.consentPr!==settings.consent.prNumber||plan.consentHead!==settings.consent.approvalHead||plan.deadline!==settings.consent.deadline||
 !hex(plan.manifestSha256)||!hex(plan.reviewEvidenceSha256)||!hex(plan.exclusionSha256)||plan.configSha256!==evidenceHash(config))deny('EXACT_PLAN');
 return Object.freeze({...plan});
}
export function inspectGeneration3CoordinatorRenewalReadback(result,renewal){
 if(!result||!same(result.renewalBinding??null,renewal??null))deny('RENEWAL_READBACK_CHANGED');
 return result;
}
async function preserve(store,name,value){
 const prior=await store.readEntry(name);
 if(prior.found){if(!same(prior.value,value))deny('IMMUTABLE_HANDOFF');return}
 await store.write(name,value);
}
function finalProof(raw,plan,settings,config){
 const p=inspectGeneration3ReceiverCheckpoint(raw,settings,config,true);
 if(p.exclusionSha256!==plan.exclusionSha256)deny('FINAL_SCOPE');
 return p;
}
export async function completeGeneration3Once({store,request,plan,settings,config}){
 return store.withLock(async()=>{
  const inputHash=evidenceHash(plan),prior=await store.readEntry('completion.json');
  if(prior.found){
   if(prior.value?.intent!==true||prior.value.inputHash!==inputHash)deny('COMPLETION_JOURNAL');
   return finalProof(await request('final-readback'),plan,settings,config);
  }
  await store.write('completion.json',{intent:true,inputHash,requestedAt:new Date().toISOString()});
  const r=await request('complete',{});
  if(r?.status!=='PASS'||r.successorId!==i.bridgeJobId||r.nextJobIntentQueued!==false||r.fixtureOnly!==false)deny('ATOMIC_COMPLETE');
  const p=finalProof(await request('final-readback'),plan,settings,config);
  if(r.ackReceiptId!==p.ackReceiptId||r.acceptanceReceiptId!==p.acceptanceReceiptId||r.proof?.proofHash!==p.acceptanceProofHash)deny('FINAL_READBACK_MISMATCH');
  await store.write('completion.json',{intent:true,inputHash,ackReceiptId:p.ackReceiptId,acceptanceReceiptId:p.acceptanceReceiptId,acceptanceProofHash:p.acceptanceProofHash});
  return p;
 });
}
export async function runGeneration3Coordinator(args){
 const stage=Array.isArray(args)&&args.length===1&&['reconcile-initial','retry-initial','reconcile-native-noeffect','continue-native-noeffect'].includes(args[0])?args[0]:parseSuccessorCliStage(args),terminal=stage==='final-readback';
 if(process.platform!=='linux'||process.geteuid?.()!==0||process.env.B00106_GENERATION3_COORDINATOR_ENABLED!=='true'||
 process.env.B00106_GENERATION3_RUNTIME_ENABLED!=='true'||process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development')deny('ROOT_DEFAULT_OFF');
 const tokens=selectExistingSuccessorTokens(await readProtectedFile('/etc/ai-task/development.env'));
 const e={...process.env,AI_TASK_BRIDGE_TOKEN:tokens.producer,AI_TASK_BRIDGE_ACK_TOKEN:tokens.receiver};
 if(!generation3RuntimeConfigured(e,Date.now(),terminal))deny('RUNTIME_GATE');
 const config=generation3NativeConfig(e),settings={review:{prNumber:Number(e.B00106_GENERATION3_RUNTIME_REVIEW_PR),candidateSha:e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD,expectedMergeSha:e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE},
 consent:{prNumber:Number(e.B00106_GENERATION3_CONSENT_PR),approvalHead:e.B00106_GENERATION3_CONSENT_HEAD,deadline:e.B00106_GENERATION3_CONSENT_DEADLINE}};
 const plan=inspectGeneration3CoordinatorPlan(await canonicalRead(join(root,'generation3-activation','coordinator-plan.json'),32768),settings,config);
 const review=await readIndependentDevHoldReview(settings.review);
 if(review.reviewer?.toLowerCase()!=='bizportal'||evidenceHash(review)!==plan.reviewEvidenceSha256)deny('REVIEW_CHANGED');
 const repair=generation3RepairSettings(e);
 if(repair){await readGeneration3RepairReview(e);if(plan.manifestSha256!==G3_REPAIR.manifestSha256||plan.successorId!==G3_REPAIR.successorId)deny('REPAIR_PLAN')}
 if(['retry-initial','reconcile-native-noeffect'].includes(stage)&&!repair)deny('REPAIR_DEFAULT_OFF');
 const selected=generation3ContinuationReviewSettings(e);
 if(selected===false||selected&&!repair||stage==='continue-native-noeffect'&&!selected)deny('CONTINUATION_DEFAULT_OFF');
 if(selected&&['initial','retry-initial','reconcile-initial','reconcile-native-noeffect'].includes(stage))deny('CONTINUATION_LEGACY_STAGE_DENIED');
 const renewalSettings=generation3ContinuationRenewalSettings(e);
 if(renewalSettings===false)deny('RENEWAL_CONFIG');
 const continuationReview=selected?await readGeneration3ContinuationReview():null;
 const renewal=continuationRenewalBinding(continuationReview,Date.now());
 if(Boolean(renewalSettings)!==Boolean(renewal)||renewal&&(
 renewal.renewalDeadline!==renewalSettings.deadline||renewal.renewalApprovalHead!==renewalSettings.approvalHead||
 continuationReview.renewal.statement.reviewedReleaseHead!==renewalSettings.release.candidateSha||
 continuationReview.renewal.statement.reviewedReleaseMerge!==renewalSettings.release.mergeSha))deny('RENEWAL_REVIEW_CHANGED');
 if(continuationReview)settings.continuationReview=continuationReview;
 const manifest=continuationReview?(await readGeneration3ForwardCheckout(continuationReview)).manifest:
  await assertSuccessorCheckout(plan,{repairCandidateSha:repair?.candidateSha??null});
 const path='scripts/dev/b00106-generation3-coordinator-cli.mjs';
 if(!(await readFile(join(checkout,path))).equals(execFileSync('git',['show',(renewalSettings?.release.candidateSha??continuationReview?.candidateSha??repair?.candidateSha??plan.candidateSha)+':'+path],{cwd:checkout,timeout:10000,stdio:['ignore','pipe','ignore']})))deny('SOURCE_BYTES_CHANGED');
 const receiver=['complete','final-readback'].includes(stage);
 // The producer readback independently verifies the same authenticated renewal.
 // A mismatch cannot advance the existing transport journal.
 const transport=stage==='inspect'?()=>deny('INSPECT_READ_ONLY'):successorTransport({token:receiver?tokens.receiver:tokens.producer,kind:receiver?'receiver':'producer',enabled:true,generation:3,
  recoveryReview:!receiver&&continuationReview?.renewal?.statement?.transportRecovery?continuationReview:null});
 const request=async(action,body)=>{
  if(renewal&&['reserve','claim-initial'].includes(action))deny('RENEWAL_LEGACY_STAGE_DENIED');
  const result=await transport(action,body);
  if(action==='continuation-readback')inspectGeneration3CoordinatorRenewalReadback(result,renewal);
  return result;
 };
 if(receiver){
  if(terminal)return finalProof(await request('final-readback'),plan,settings,config);
  return completeGeneration3Once({store:await openPrivateStore(join(root,'receiver-journal',i.bridgeJobId)),request,plan,settings,config});
 }
 const store=await openPrivateStore(join(root,'coordinator',i.bridgeJobId)),dir=join(root,'receiver',i.bridgeJobId);
 const coordinator=createSuccessorCoordinator({config,manifest,successorId:i.bridgeJobId,store,request,expectedManifestSha256:plan.manifestSha256,repair:repair?G3_REPAIR:null,continuationTransport:!!continuationReview,
  continuationRecoveryReview:continuationReview?.renewal?.statement?.transportRecovery?continuationReview:null,
  readBundle:phase=>canonicalRead(join(dir,phase+'.json'),4194304),
  readForwardSource:()=>readGeneration3ForwardSourceGit(manifest),
  writeHandoff:async(phase,ins)=>{
   if(renewal&&phase==='initial-continuation'){
    const fresh=await readGeneration3ContinuationReview();
    if(!same(continuationRenewalBinding(fresh,Date.now()),renewal))deny('RENEWAL_HANDOFF_CHANGED');
    const observed=await request('continuation-readback');
    if(observed.physicalEventCount!==4||!same(observed.continuationContext,ins.continuation)||
       observed.leaseExpiresAt!==ins.release.leaseExpiresAt)deny('RENEWAL_HANDOFF_READBACK');
    await preserve(store,'initial-continuation-renewal-handoff.json',buildGeneration3RenewalHandoff(ins,fresh));
   }
   await preserve(store,'handoff-'+phase+'.json',ins);
   return {instructionSha256:evidenceHash(canonicalJson(ins)+'\n')};
  },
  stageSolution:async value=>{
   await preserve(store,'solution-handoff.json',value);
   const r=await canonicalRead(join(dir,'solution-readback.json'),32768),bytes=await readSuccessorRootProtectedFile(join(dir,'solution.json'),32768);
   if(!exact(r,['kind','successorId','candidateSha','path','sha256','independentAdministratorReadback'])||
    r.kind!=='B00106_SUCCESSOR_SOLUTION_FILE_READBACK_V1'||r.successorId!==i.bridgeJobId||r.candidateSha!==plan.candidateSha||
    r.independentAdministratorReadback!==true||r.path!==value.path||r.sha256!==value.sha256||bytes.toString('utf8')!==value.bytes||evidenceHash(bytes)!==value.sha256)deny('SOLUTION_READBACK');
   return {path:r.path,sha256:r.sha256};
  }});
 const r=await coordinator[stage]();
 return {stage,successorId:i.bridgeJobId,...(r.pending?{pending:true,phase:r.continuationBindingSha256?'initial-continuation':r.phase,instructionSha256:r.instructionSha256,...(r.continuationBindingSha256?{continuationBindingSha256:r.continuationBindingSha256}:{})}:{}),
  ...(r.waiting?{waiting:true,leaseExpiresAt:r.leaseExpiresAt,reason:r.reason}:{}),...(r.proof?{recorded:true,status:r.status,proofHash:r.proof.proofHash}:{}),
  ...(r.receiptId?{receiptId:r.receiptId}:{}),...(r.steps?{steps:r.steps}:{}),...(r.reconciliation?{reconciliation:r.reconciliation}:{})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await runGeneration3Coordinator(process.argv.slice(2))))}
 catch(e){console.error(JSON.stringify({stage:'B00106_G3_RECONCILIATION_REQUIRED',error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_G3_UNCERTAIN'}));process.exitCode=2}
}
