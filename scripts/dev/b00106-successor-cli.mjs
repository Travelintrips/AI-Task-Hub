#!/usr/bin/env node
// Explicit CST-DEV root coordinator. No background schedule, new signer,
// provider invocation, external URL, or credential provisioning. The existing
// authenticated DELL administrator transports exact handoff and readback bytes.
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {openPrivateStore,readProtectedFile} from './b00105-initial-cli.mjs';
import {B006_SOURCE_FILES,sourceManifest} from './b00106-openai-solution-orchestration.mjs';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {inspectSuccessorReceiverSocketProof} from '../../artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {loadSuccessorRootPlan,readSuccessorRootProtectedFile,SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
import {REPLACEMENT_ID} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {createSuccessorCoordinator,successorTransport} from './b00106-successor-coordinator.mjs';
const ROOT=SUCCESSOR_ACTIVATION_ROOT,ENV='/etc/ai-task/development.env';
const checkout=fileURLToPath(new URL('../../',import.meta.url));
const producer=['inspect','initial','record-initial','solve','record-solve','execute','record-execute'];
const receiver=['complete','final-readback'];
const deny=x=>{throw Error('B00106_SUCCESSOR_CLI_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const exact=(a,ks)=>a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).sort().join('|')===ks.slice().sort().join('|');
export function parseSuccessorCliStage(args){
 if(!Array.isArray(args)||args.length!==1||![...producer,...receiver].includes(args[0]))deny('EXACT_STAGE_REQUIRED');
 return args[0];
}
export function selectExistingSuccessorTokens(text){
 const keys=['AI_TASK_BRIDGE_TOKEN','AI_TASK_BRIDGE_ACK_TOKEN'],result={};
 for(const line of text.split(/\r?\n/)){
  const m=/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=([\s\S]*)$/.exec(line);
  if(!m||!keys.includes(m[1]))continue;
  if(Object.hasOwn(result,m[1]))deny('DUPLICATE_CREDENTIAL');
  let value=m[2].trim();
  if(['"',"'"].includes(value[0])){if(value.length<2||value.at(-1)!==value[0])deny('INVALID_CREDENTIAL_FORMAT');value=value.slice(1,-1)}
  if(value.length<32||value.length>4096||/[\0\r\n]|\$\{|\$\(|`/.test(value))deny('INVALID_CREDENTIAL_FORMAT');
  result[m[1]]=value;
 }
 if(!keys.every(k=>typeof result[k]==='string')||result[keys[0]]===result[keys[1]])deny('DISTINCT_EXISTING_PRINCIPALS_REQUIRED');
 return Object.freeze({producer:result[keys[0]],receiver:result[keys[1]]});
}
export async function assertSuccessorCheckout(plan,{repairCandidateSha=null}={}){
 const options={cwd:checkout,timeout:10000,stdio:['ignore','pipe','ignore']};
 const git=(args)=>execFileSync('git',args,options);
 if(git(['rev-parse','HEAD']).toString().trim()!==(repairCandidateSha??plan.candidateSha)||
  git(['status','--porcelain=v1','--untracked-files=no']).toString().trim())deny('EXACT_CLEAN_REVIEWED_SOURCE_REQUIRED');
 const owned=[...B006_SOURCE_FILES,'scripts/dev/b00106-successor-coordinator.mjs',
  'scripts/dev/b00106-successor-cli.mjs','scripts/dev/b00106-successor-native-readback.mjs',
  'scripts/dev/b00106-successor-root-receiver.mjs','scripts/dev/b00106-successor-host-checkpoint.mjs',
  'scripts/dev/b00105-initial-cli.mjs','scripts/dev/b00106-openai-solution-orchestration.mjs',
  'artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs',
  'artifacts/api-server/src/lib/b00106-successor-reservation.mjs'];
 const files={};
 for(const path of owned){
  const expected=git(['show',(repairCandidateSha??plan.candidateSha)+':'+path]),actual=await readFile(join(checkout,path));
  if(!expected.equals(actual))deny('SOURCE_BYTES_CHANGED');
  if(B006_SOURCE_FILES.includes(path)){
   // Repair code may change, but the reserved native source is immutable.
   if(repairCandidateSha&&!git(['show',plan.candidateSha+':'+path]).equals(actual))deny('REPAIR_NATIVE_SOURCE_CHANGED');
   files[path]=actual;
  }
 }
 return sourceManifest(plan.candidateSha,files);
}
async function readCanonical(path,max){
 const bytes=await readSuccessorRootProtectedFile(path,max);
 let p;try{p=JSON.parse(bytes.toString('utf8'))}catch{deny('CANONICAL_READBACK_REQUIRED')}
 if(bytes.toString('utf8')!==canonicalJson(p)+'\n')deny('CANONICAL_READBACK_REQUIRED');
 return p;
}
async function preserve(store,name,value){
 const old=await store.readEntry(name);
 if(old.found){if(!same(old.value,value))deny('IMMUTABLE_HANDOFF_CHANGED');return}
 await store.write(name,value);
}
function validateFinal(raw,plan){
 const p=inspectSuccessorReceiverSocketProof(raw,{terminal:true,replacement:plan.successorId===REPLACEMENT_ID});
 if(p.successorId!==plan.successorId||p.candidateSha!==plan.candidateSha||
  p.mergeSha!==plan.mergeSha||p.configSha256!==plan.configSha256||p.exclusionSha256!==plan.exclusionSha256)
  deny('FINAL_READBACK_SCOPE_CHANGED');
 return p;
}
export async function completeSuccessorOnce({store,request,plan}){
 return store.withLock(async()=>{
  const prior=await store.readEntry('completion.json');
  const inputHash=evidenceHash({successorId:plan.successorId,candidateSha:plan.candidateSha,exclusionSha256:plan.exclusionSha256});
  if(prior.found){
   if(prior.value?.inputHash!==inputHash||prior.value.intent!==true)deny('COMPLETION_JOURNAL_CHANGED');
   // Even a known successful prior outcome is independently read again.
   // Never repeat POST after an uncertain response or failed commit.
   return validateFinal(await request('final-readback'),plan);
  }
  await store.write('completion.json',{intent:true,inputHash,requestedAt:new Date().toISOString()});
  const result=await request('complete',{});
  if(result?.status!=='PASS'||result.successorId!==plan.successorId||result.nextJobIntentQueued!==false||result.fixtureOnly!==false)
   deny('ATOMIC_COMPLETION_REQUIRED');
  const proof=validateFinal(await request('final-readback'),plan);
  if(proof.ackReceiptId!==result.ackReceiptId||proof.acceptanceReceiptId!==result.acceptanceReceiptId||
   proof.acceptanceProofHash!==result.proof?.proofHash)deny('FINAL_READBACK_MISMATCH');
  await store.write('completion.json',{intent:true,inputHash,ackReceiptId:proof.ackReceiptId,acceptanceReceiptId:proof.acceptanceReceiptId,acceptanceProofHash:proof.acceptanceProofHash});
  return proof;
 });
}
export async function runSuccessorCli(args){
 const stage=parseSuccessorCliStage(args);
 if(process.platform!=='linux'||process.geteuid?.()!==0||
  process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||
  process.env.B00106_SUCCESSOR_COORDINATOR_ENABLED!=='true'||
  process.env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='false')deny('ROOT_DEV_DEFAULT_OFF');
 let plan=await loadSuccessorRootPlan();const manifest=await assertSuccessorCheckout(plan);
 const replacement=plan.successorId===REPLACEMENT_ID;
 if(replacement!==(process.env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true'))deny('REPLACEMENT_MODE_MISMATCH');
 if(replacement&&receiver.includes(stage)){
  const {readReplacementOperationalState}=await import('./b00106-replacement-archive-reader.mjs');
  const state=await readReplacementOperationalState();
  if(state.rootPlan.candidateSha!==plan.candidateSha||state.rootPlan.mergeSha!==plan.mergeSha||
   state.rootPlan.configSha256!==plan.configSha256||state.rootPlan.exclusionSha256!==plan.exclusionSha256)
   deny('REPLACEMENT_ROOT_STATE_CHANGED');
  plan=Object.freeze({...plan,exclusionSha256:state.proposalManifest.exclusionSha256});
 }
 const tokens=selectExistingSuccessorTokens(await readProtectedFile(ENV));
 if(receiver.includes(stage)){
  const request=successorTransport({token:tokens.receiver,kind:'receiver',enabled:process.env.B00106_SUCCESSOR_RECEIVER_EXECUTE==='true'});
  if(stage==='final-readback')return validateFinal(await request('final-readback'),plan);
  return completeSuccessorOnce({store:await openPrivateStore(ROOT+'/receiver-journal'+(replacement?'/'+REPLACEMENT_ID:'')),request,plan});
 }
 const store=await openPrivateStore(ROOT+'/coordinator'+(replacement?'/'+REPLACEMENT_ID:''));
 const request=stage==='inspect'?()=>deny('INSPECT_READ_ONLY'):successorTransport({token:tokens.producer,kind:'producer',enabled:process.env.AI_TASK_DEV_B00106_EXECUTE==='true'});
 const dir=ROOT+'/receiver/'+plan.successorId;
 const coordinator=createSuccessorCoordinator({config:plan.config,manifest,successorId:plan.successorId,store,request,
  readBundle:phase=>readCanonical(dir+'/'+phase+'.json',4194304),
  writeHandoff:async(phase,ins)=>{
   await preserve(store,'handoff-'+phase+'.json',ins);
   return {instructionSha256:evidenceHash(canonicalJson(ins)+'\n')};
  },
  stageSolution:async value=>{
   await preserve(store,'solution-handoff.json',value);
   // A readback file must be collected by the independent administrator
   // after staging the exact solution bytes on DELL. Never run the solver again.
   const r=await readCanonical(dir+'/solution-readback.json',32768);
   const bytes=await readSuccessorRootProtectedFile(dir+'/solution.json',32768);
   if(!exact(r,['kind','successorId','candidateSha','path','sha256','independentAdministratorReadback'])||
    r.kind!=='B00106_SUCCESSOR_SOLUTION_FILE_READBACK_V1'||r.successorId!==plan.successorId||
    r.candidateSha!==plan.candidateSha||r.path!==value.path||r.sha256!==value.sha256||
    r.independentAdministratorReadback!==true||bytes.toString('utf8')!==value.bytes||evidenceHash(bytes)!==value.sha256)
    deny('SOLUTION_READBACK_REQUIRED');
   return {path:r.path,sha256:r.sha256};
  }
 });
 const result=await coordinator[stage]();
 // Do not print private lease tokens, complete native envelopes, or solution bytes.
 return {stage,successorId:plan.successorId,...(result.pending?{pending:true,phase:result.phase,instructionSha256:result.instructionSha256}:{}),
  ...(result.waiting?{waiting:true,leaseExpiresAt:result.leaseExpiresAt,reason:result.reason}:{}),
  ...(result.proof?{recorded:true,status:result.status,proofHash:result.proof.proofHash}:{}),
  ...(result.receiptId?{receiptId:result.receiptId}:{}),...(result.steps?{steps:result.steps}:{})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await runSuccessorCli(process.argv.slice(2))))}
 catch(e){console.error(JSON.stringify({stage:'B00106_SUCCESSOR_RECONCILIATION_REQUIRED',error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_SUCCESSOR_UNCERTAIN'}));process.exitCode=2}
}

