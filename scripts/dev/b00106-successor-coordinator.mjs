import {rejectSpentContinuation} from '../../artifacts/api-server/src/lib/b00106-generation3-spent-recovery.mjs';
// Dedicated successor coordinator. Reuses the existing source-plan and
// worker instruction contract, never generic registration or dispatch.
// A private durable journal precedes every external mutation. Unknown
// outcomes are reconciled by readback, never silently retried.
import {B006_BATCH,B006_JOB,B006_WORKER,B006_RETIRED_OPERATION,scopeFor,canonicalJson,evidenceHash,findProof,artifactPath}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {REPLACEMENT_ID,replacementIdentity} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {requireAuthenticatedGeneration3TransportRecovery} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {successorIdentity} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {sourcePlan,workerInstruction,assertBudget} from './b00106-openai-solution-orchestration.mjs';
import {continueGeneration3FixtureLocked,continueGeneration3TransportLocked,inspectGeneration3TransportHandoff,G3_TRANSPORT_JOURNAL,reconcileGeneration3TransportLocked,readGeneration3RecoveryHandoffLocked} from './b00106-generation3-continuation-coordinator.mjs';
import {inspectExactG3NativeNoEffect} from './b00106-generation3-noeffect.mjs';
import {inspectSuccessorNativePhase} from './b00106-successor-native-readback.mjs';
const prefix='/api/bridge/dev/batches/'+B006_BATCH+'/jobs/'+B006_JOB+'/successor';
export const SUCCESSOR_INTERNAL_BASE='http://127.0.0.1:18181';
const deny=x=>{throw Error('B00106_SUCCESSOR_COORDINATOR_'+x)};
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===ks.slice().sort().join('|');
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const stages=['reserve','claim-initial','handoff-initial','failure','claim-remedial','handoff-solve','plan','stage-solution','handoff-execute','result'];
const producerActions=['reserve','claim-initial','failure','claim-remedial','plan','result'];
const receiverActions=['complete'];
// Only static, public denial categories may enter the durable intent journal.
// Never persist a response body or change reconciliation/retry semantics.
const conflicts=new Map([
 ['B00106_SUCCESSOR_CHECKPOINT_UNAVAILABLE','CHECKPOINT_UNAVAILABLE'],
 ['B00106_SUCCESSOR_LIFECYCLE_OBSERVER_WINDOW_INSUFFICIENT','OBSERVER_WINDOW'],
 ['B00106_SUCCESSOR_CHECKPOINT_EXACT_FRESH_PROOF_REQUIRED','CHECKPOINT_PROOF'],
 ['B00106_SUCCESSOR_CHECKPOINT_AUTHENTICATED_CURRENT_HOST_REQUIRED','HOST_PROOF'],
 ['B00106_SUCCESSOR_CHECKPOINT_SUCCESSOR_STATE_MISMATCH','STATE_MISMATCH'],
 ['B00106_SUCCESSOR_LIFECYCLE_ACTIVE_EXACT_LEASE_REQUIRED','LEASE'],
 ['B00106_SUCCESSOR_LIFECYCLE_PHASE_ORDER_OR_REPLAY','PHASE'],
 ['B00106_SUCCESSOR_LIFECYCLE_LIVE_HOST_RESERVATION_CHANGED','RESERVATION'],
 ['B00106_SUCCESSOR_RUNTIME_NATIVE_EVIDENCE_REQUIRED','EVIDENCE'],
 ['B00106_SUCCESSOR_RUNTIME_CONFIGURATION_CHANGED','CONFIGURATION'],
 ['B00106_GENERATION3_OPERATIONAL_CHECKPOINT_BINDING','G3_CHECKPOINT_BINDING'],
 ['B00106_G3_LIFECYCLE_CLAIM_BINDING','G3_CLAIM_BINDING'],
 ['B00106_G3_LIFECYCLE_CONSENT_WINDOW','G3_CONSENT_WINDOW'],
 ['B00106_SUCCESSOR_LIFECYCLE_GENERATION3_LOCKED_CHECKPOINT_CHANGED','G3_LOCKED_CHECKPOINT_CHANGED'],
 ['B00106_SUCCESSOR_LIFECYCLE_GENERATION3_LOCKED_LEDGER_CHANGED','G3_LOCKED_LEDGER_CHANGED']
]);
async function conflictSuffix(r){
 try{
  const n=Number(r.headers.get('content-length'));
  if(!Number.isInteger(n)||n<1||n>512)return '';
  const reader=r.body.getReader(),bytes=Buffer.alloc(n);
  let used=0;
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   if(!value.length||used+value.length>n){await reader.cancel();return ''}
   bytes.set(value,used);used+=value.length;
  }
  if(used!==n)return '';
  const raw=bytes.toString('utf8');
  const obj=JSON.parse(raw);
  const label=exact(obj,['error'])&&conflicts.get(obj.error);
  if(label)return '_'+label;
 }catch{/* A malformed or interrupted reply remains a generic conflict. */}
 return '';
}
export function successorTransport({token,kind,enabled,generation=1,fetchImpl=fetch,recoveryReview=null}={}){
 if(![1,3].includes(generation)||enabled!==true||!['producer','receiver'].includes(kind)||typeof token!=='string'||token.length<32||token.length>4096)
  deny('TRANSPORT_DISABLED');
 if(recoveryReview!==null){
  if(generation!==3||kind!=='producer')deny('TRANSPORT_RECOVERY_SCOPE');
  requireAuthenticatedGeneration3TransportRecovery(recoveryReview);
 }
 return async(action,body)=>{
  const get=kind==='producer'&&(action==='preflight'||generation===3&&action==='continuation-readback')||kind==='receiver'&&action==='final-readback';
  const continuation=action==='continue-native-noeffect'&&kind==='producer'&&generation===3;
  if(!get&&!continuation&&!(kind==='producer'?producerActions:receiverActions).includes(action))deny('PRINCIPAL_PATH_DENIED');
  if(continuation&&body!==undefined&&!exact(body,[]))deny('CALLER_AUTHORITY_FORBIDDEN');
  if(get&&body!==undefined)deny('READ_ONLY_BODY_DENIED');
  // This fixed producer has no caller-selectable successor or reservation.
  if(continuation)rejectSpentContinuation({identity:generation3Identity(),
   receiptId:G3_REPAIR.receiptId,reservationSha256:G3_REPAIR.reservationSha256});
  // Recovery POST includes multiple independent checkpoint/admission reads.
  // Four reads can each consume up to 45 seconds; leave 30 seconds for DB
  // work/response, without changing default GET or other mutation deadlines.
  const recoveryPost=continuation&&recoveryReview!==null;
  if(recoveryPost)requireAuthenticatedGeneration3TransportRecovery(recoveryReview);
  let r;
  try{r=await fetchImpl(SUCCESSOR_INTERNAL_BASE+prefix+(generation===3?'/generation3':'')+'/'+action,{method:get?'GET':'POST',
   redirect:'error',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/json',
   ...(!get?{'Content-Type':'application/json'}:{})},...(!get?{body:JSON.stringify(body??{})}:{}),
   signal:AbortSignal.timeout(recoveryPost?210000:45000)});}
  catch{deny('TRANSPORT_UNCERTAIN_RECONCILE')}
  if(!r.ok)deny('HTTP_'+r.status+(r.status===409?await conflictSuffix(r):''));
  const raw=await r.text();if(raw.length>1048576)deny('RESPONSE_LIMIT');
  try{return JSON.parse(raw)}catch{deny('RESPONSE_UNCERTAIN_RECONCILE')}
 };
}
export function createSuccessorCoordinator({config,manifest,successorId,store,request,readBundle,readForwardSource,writeHandoff,stageSolution,expectedManifestSha256,repair=null,continuationFixture=null,continuationTransport=false,continuationRecoveryReview=null,now=Date.now}={}){
 const g3=successorId===generation3Identity().bridgeJobId;
 const identity=g3?generation3Identity():(successorId===REPLACEMENT_ID?replacementIdentity():successorIdentity(successorId)),scope=scopeFor(successorId);
 if(g3&&!hex(expectedManifestSha256))deny("G3_MANIFEST_REQUIRED");
 if(repair!==null&&(!g3||repair!==G3_REPAIR||expectedManifestSha256!==repair.manifestSha256||config.sourceCommit!==repair.priorHead||typeof store?.write!=='function'))deny('REPAIR_SCOPE');
 if(continuationTransport!==false&&(!g3||!repair||continuationTransport!==true||continuationFixture!==null))deny('CONTINUATION_TRANSPORT_SCOPE');
 if(continuationRecoveryReview!==null&&!continuationTransport)deny('CONTINUATION_RECOVERY_SCOPE');
 const plan=sourcePlan(config,manifest),planHash=evidenceHash({config,plan,identity,...(g3?{expectedManifestSha256}:{})});
 if(!store?.readEntry||!store?.writeState||!store?.withLock||typeof request!=='function'||typeof now!=='function')
  deny('DURABLE_STORE_REQUIRED');
 const required=(s,k)=>{const v=s.steps[k]?.result;if(!v)deny('REQUIRED_'+k.toUpperCase().replaceAll('-','_'));return v};
 function validate(s){
  if(!exact(s,['version','planHash','steps'])||s.version!==1||s.planHash!==planHash||!s.steps||Array.isArray(s.steps))deny('JOURNAL_CHANGED');
  const keys=Object.keys(s.steps);
  if(keys.some(k=>!stages.includes(k)))deny('UNEXPECTED_STAGE');
  for(let i=0;i<stages.length;i++){
   const k=stages[i],entry=s.steps[k];if(!entry)continue;
   if(stages.slice(0,i).some(prev=>!s.steps[prev]?.result))deny('OUT_OF_ORDER_JOURNAL');
   if(!entry||entry.intent!==true||!hex(entry.inputHash)||!Number.isFinite(Date.parse(entry.requestedAt))||
    Object.keys(entry).some(x=>!['intent','inputHash','requestedAt','result','error','instruction'].includes(x))||
    (entry.result!==undefined&&(!entry.result||typeof entry.result!=='object'||Array.isArray(entry.result)))||
    (entry.instruction!==undefined&&(!k.startsWith('handoff-')||evidenceHash(entry.instruction)!==entry.inputHash)))deny('JOURNAL_ENTRY_CHANGED');
  }
 }
 async function locked(work){return store.withLock(async()=>{
  const entry=await store.readEntry('state.json');
  if(!entry||typeof entry.found!=='boolean')deny('DURABLE_READ_REQUIRED');
  const s=entry.found?entry.value:{version:1,planHash,steps:{}};validate(s);
  const save=async()=>{validate(s);await store.writeState(structuredClone(s))};
  return work(s,save);
 })}
 async function once(s,save,k,input,run,reconcile){
  const digest=evidenceHash(input),old=s.steps[k];
  if(old){
   if(old.inputHash!==digest)deny('INTENT_CHANGED');
   if(old.result)return old.result;
   if(reconcile){const result=await reconcile();if(result){old.result=result;delete old.error;await save();return result}}
   deny('UNRESOLVED_'+k.toUpperCase().replaceAll('-','_'));
  }
  s.steps[k]={intent:true,inputHash:digest,requestedAt:new Date(now()).toISOString()};
  await save();
  try{const r=await run();s.steps[k].result=r;await save();return r}
  catch(e){s.steps[k].error=/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_SUCCESSOR_UNCERTAIN';await save();throw e}
 }
 function reservation(s){const r=required(s,'reserve');return {parentBridgeId:identity.parentBridgeId,successorId,reservationSha256:r.reservationSha256}}
 function checkedPreflight(r,s){
  if(r?.successorId!==successorId||r.parentBridgeId!==identity.parentBridgeId||
   r.reservationSha256!==reservation(s).reservationSha256||!same(r.config,config))deny('PREFLIGHT_CHANGED');
  return r;
 }
 function claim(r,s,phase){
  const task=r?.task;
  if(r?.accepted!==true||r.reservationSha256!==reservation(s).reservationSha256||
   task?.id!==successorId||task.status!=='RUNNING'||task.owner!==B006_WORKER||
   !uuid(task.lease_token)||!Number.isFinite(Date.parse(task.lease_until)))deny('EXACT_CLAIM_REQUIRED');
  assertBudget(task,phase,now());return r;
 }
 async function handoff(s,save,phase,task,failure,solution){
  if(typeof writeHandoff!=='function')deny('HANDOFF_ADAPTER_REQUIRED');
  const key='handoff-'+phase,existing=s.steps[key];
  if(existing?.result)return existing.result;
  const ins=existing?.instruction??workerInstruction({config,manifest,scope,phase,task,
   failureProof:failure,solutionProof:solution,successorReservation:reservation(s),now:now()});
  if(existing){
   // Rewriting is allowed only through a readback-capable immutable
   // handoff adapter; it must return the same bytes, never invoke a model.
   if(existing.inputHash!==evidenceHash(ins))deny('INSTRUCTION_CHANGED');
  }else{
   s.steps[key]={intent:true,inputHash:evidenceHash(ins),instruction:ins,requestedAt:new Date(now()).toISOString()};
   await save();
  }
  const h=await writeHandoff(phase,ins);
  if(h?.instructionSha256!==evidenceHash(canonicalJson(ins)+'\n'))deny('HANDOFF_READBACK_REQUIRED');
  const result={phase,successorId,reservationSha256:reservation(s).reservationSha256,
   instructionSha256:h.instructionSha256,pending:true};
  s.steps[key].result=result;await save();return result;
 }
 async function record(s,save,phase,key,proofKey,task,failure,solution,continued){
  if(typeof readBundle!=='function')deny('INDEPENDENT_FILE_ADAPTER_REQUIRED');
  if(s.steps[key]?.result)return s.steps[key].result;
  const handoff=continued??required(s,'handoff-'+phase),ins=continued?.instruction??s.steps['handoff-'+phase].instruction;
  const bundle=await readBundle(continued?'initial-continuation':phase);
  const c=inspectSuccessorNativePhase({bundle,phase,config,reservation:reservation(s),failure,solution,...(continued?{continuationContext:continued.context}:{})});
  if(continued&&c.continuationBindingSha256!==continued.bindingSha256)deny('CONTINUATION_NATIVE_BINDING');
  if(c.filesSha256[phase+'-instruction.json']!==handoff.instructionSha256||
    c.parsed.report.release.releaseHash!==ins.release.releaseHash)deny('HANDOFF_NATIVE_MISMATCH');
  const body={...c.observed,leaseToken:task.lease_token};
  const inputHash=evidenceHash({native:c.parsed.native,observation:c.observed.observation,leaseFenceHash:evidenceHash(task.lease_token)});
  const proofKind=phase==='initial'?'B00106_FAILURE_PROOF':phase==='solve'?'B00106_SOLUTION_PROOF':'B00106_EXECUTION_PROOF';
  const verify=r=>{
   const p=findProof([JSON.stringify(r?.proof)],proofKind,scope,config);
   if(p.inputHash!==inputHash||p.report.release.releaseHash!==ins.release.releaseHash||
    !same(p.native,c.parsed.native))deny('RECORD_PROOF_CHANGED');
   if(continued&&(p.normalClaimReceiptId!==continued.context.newClaimReceiptId||p.leaseFenceHash!==continued.context.newLeaseFenceHash))deny('CONTINUATION_FAILURE_BINDING');
   if(phase==='solve'&&p.solutionHash!==c.parsed.solutionHash)deny('SOLUTION_PROOF_CHANGED');
   if(phase==='execute'&&p.resultReceiptId!==r.receiptId)deny('RESULT_RECEIPT_CHANGED');
   return r;
  };
  return once(s,save,key,{inputHash,bundleSha256:c.bundleSha256},async()=>{
   const r=await request(key,body);if(r?.recorded!==true)deny('RECORD_REQUIRED');return verify(r);
  },async()=>{
   const current=checkedPreflight(await request('preflight'),s),p=current.proofs?.[proofKey];
   if(!p||p.inputHash!==inputHash)return null;
   return verify({recorded:true,proof:p,status:current.bridgeStatus,duplicate:true,...(phase==='execute'?{receiptId:p.resultReceiptId}:{})});
  });
 }
 return Object.freeze({
  inspect:()=>locked(async s=>({successorId,planHash,steps:Object.fromEntries(Object.entries(s.steps).map(([k,v])=>[k,{intent:true,completed:!!v.result,error:v.error??null}]))})),
  initial:()=>locked(async(s,save)=>{
   if(repair&&!s.steps.reserve?.result)deny('REPAIR_RESERVE_DENIED');
   await once(s,save,'reserve',{successorId,candidateSha:config.sourceCommit},async()=>{
    const r=await request('reserve',{});if(r?.successorId!==successorId||!hex(r.reservationSha256)||!uuid(r.receiptId)||(g3&&(r.independentReservationVerified!==true||r.authorizationManifestSha256!==expectedManifestSha256))||r.grantsClaim!==false||r.grantsExecution!==false||r.grantsAck!==false)deny('RESERVATION_READBACK_REQUIRED');return r;
   });
   // Do not consume the one-shot claim intent on a known insufficient window.
   // An existing (possibly uncertain) intent is never retried or discarded.
   if(!s.steps['claim-initial']?.intent){
    const p=checkedPreflight(await request('preflight'),s);
    if(p.eventCount!==1||p.bridgeStatus!=='BLOCKED')deny('INITIAL_PREFLIGHT_STATE_CHANGED');
    if(p.initialObserverWindowReady!==true)return {waiting:true,reason:'B00106_WAIT_FOR_OBSERVER_WINDOW'};
   }
   const r=await once(s,save,'claim-initial',reservation(s),async()=>claim(await request('claim-initial',{}),s,'initial'));
   return handoff(s,save,'initial',r.task);
  }),
  'reconcile-initial':()=>locked(async s=>{
   if(!g3)deny('G3_RECONCILIATION_ONLY');
   const r=required(s,'reserve'),old=s.steps['claim-initial'];
   if(!old?.intent||old.result||old.inputHash!==evidenceHash(reservation(s))||
    !/^B00106_SUCCESSOR_COORDINATOR_HTTP_409(?:_[A-Z0-9_]+)?$/.test(old.error??''))deny('INITIAL_RECONCILIATION_REQUIRED');
   const p=checkedPreflight(await request('preflight'),s);
   // The live preflight authenticates the root DB state and validates the locked
   // reservation. A single event, BLOCKED, and a null lease mean no claim effect.
   // Do not infer that from HTTP status or permit a fixture to authorize replay.
   if(p.fixtureOnly!==false||p.eventCount!==1||p.bridgeStatus!=='BLOCKED'||p.leaseExpiresAt!==null)deny('INITIAL_RECONCILIATION_STATE_CHANGED');
   return {waiting:true,reason:'B00106_G3_NO_EFFECT_REVIEW_REQUIRED',reconciliation:{kind:'B00106_G3_INITIAL_NO_EFFECT_READBACK_V1',
    successorId,reservationSha256:r.reservationSha256,receiptId:r.receiptId,claimIntentSha256:evidenceHash(old),
    observedAt:new Date(now()).toISOString(),eventCount:1,bridgeStatus:'BLOCKED',initialObserverWindowReady:p.initialObserverWindowReady===true,
    grantsClaim:false,grantsExecution:false,grantsAck:false}};
  }),
  // Explicit single retry of the confirmed-no-effect incident, only from the
  // separately reviewed repair CLI. Preserve the original request/error and
  // archive the retry intent before the POST. No retry after uncertain outcome.
  'retry-initial':()=>locked(async(s,save)=>{
   if(!repair)deny('REPAIR_DEFAULT_OFF');
   const r=required(s,'reserve'),old=s.steps['claim-initial'];
   if(r.receiptId!==repair.receiptId||r.reservationSha256!==repair.reservationSha256||!old?.intent||old.error!=='B00106_SUCCESSOR_COORDINATOR_HTTP_409'||old.inputHash!==evidenceHash(reservation(s)))deny('REPAIR_INTENT');
   const original={...old};delete original.result;
   if(evidenceHash(original)!==repair.claimIntentSha256)deny('REPAIR_INTENT');
   const prior=await store.readEntry('initial-retry.json');
   let result;
   if(prior.found){
    const j=prior.value;
    if(j?.kind!=='B00106_G3_INITIAL_RETRY_V1'||j.intent!==true||j.originalIntentSha256!==repair.claimIntentSha256||j.reservationSha256!==repair.reservationSha256||j.originalJournalSha256!==repair.journalSha256||!j.result)deny('REPAIR_RETRY_UNRESOLVED');
    if(j.result.fixtureOnly!==false)deny('REPAIR_LIVE_RESULT_REQUIRED');
    result=claim(j.result,s,'initial');
    if(old.result){if(!same(old.result,result))deny('REPAIR_RESULT_CHANGED');return handoff(s,save,'initial',result.task)}
    const p=checkedPreflight(await request('preflight'),s);
    if(p.fixtureOnly!==false||p.eventCount!==2||p.bridgeStatus!=='RUNNING'||p.leaseExpiresAt!==result.task.lease_until)deny('REPAIR_RESULT_READBACK');
   }else{
    if(old.result||evidenceHash(canonicalJson(s)+'\n')!==repair.journalSha256)deny('REPAIR_JOURNAL_CHANGED');
    const p=checkedPreflight(await request('preflight'),s);
    if(p.fixtureOnly!==false||p.eventCount!==1||p.bridgeStatus!=='BLOCKED'||p.leaseExpiresAt!==null)deny('REPAIR_NO_EFFECT_REQUIRED');
    if(p.initialObserverWindowReady!==true)return {waiting:true,reason:'B00106_WAIT_FOR_OBSERVER_WINDOW'};
    const intent={kind:'B00106_G3_INITIAL_RETRY_V1',intent:true,originalIntentSha256:repair.claimIntentSha256,reservationSha256:repair.reservationSha256,originalJournalSha256:repair.journalSha256,requestedAt:new Date(now()).toISOString()};
    await store.write('initial-retry.json',intent);
    const saved=await store.readEntry('initial-retry.json');if(!saved.found||!same(saved.value,intent))deny('REPAIR_RETRY_JOURNAL');
    const response=await request('claim-initial',{});if(response?.fixtureOnly!==false)deny('REPAIR_LIVE_RESULT_REQUIRED');
    result=claim(response,s,'initial');
    await store.write('initial-retry.json',{...intent,result});
   }
   // Retain the original requestedAt/inputHash/error; append the one result.
   old.result=result;await save();return handoff(s,save,'initial',result.task);
  }),
  // A consumed claim with no QA command is not a failed QA attempt.
  // No POST, fresh reservation, journal mutation, or same-intent replay.
  'reconcile-native-noeffect':()=>locked(async s=>{
   if(!repair||typeof readBundle!=='function'||typeof readForwardSource!=='function')deny('NATIVE_NOEFFECT_REVIEW_REQUIRED');
   const r=required(s,'reserve'),c=required(s,'claim-initial'),h=required(s,'handoff-initial');
   if(r.receiptId!==repair.receiptId||r.reservationSha256!==repair.reservationSha256||
      Object.keys(s.steps).some(k=>!['reserve','claim-initial','handoff-initial'].includes(k)))deny('NATIVE_NOEFFECT_JOURNAL');
   const retry=await store.readEntry('initial-retry.json');
   if(!retry.found||retry.value?.intent!==true||!same(retry.value.result,c))deny('NATIVE_NOEFFECT_RETRY_JOURNAL');
   const instruction=s.steps['handoff-initial'].instruction;
   if(h.instructionSha256!==evidenceHash(canonicalJson(instruction)+'\n'))deny('NATIVE_NOEFFECT_HANDOFF');
   const p=checkedPreflight(await request('preflight'),s);
   const proof=inspectExactG3NativeNoEffect({bundle:await readBundle('native-noeffect'),config,reservation:reservation(s),
    instruction,claimTask:c.task,preflight:p,now:now()});
   const forwardSource=await readForwardSource();
   if(forwardSource?.kind!=='B00106_G3_FORWARD_SOURCE_BINDING_ONLY'||forwardSource.reservationSha256!==r.reservationSha256||forwardSource.receiptId!==r.receiptId||forwardSource.sourceCommit!==config.sourceCommit||forwardSource.grantsClaim!==false||forwardSource.grantsExecution!==false)deny('NATIVE_NOEFFECT_FORWARD_SOURCE');
   return {waiting:true,reason:'B00106_G3_NATIVE_NOEFFECT_TRANSITION_REVIEW_REQUIRED',reconciliation:{...proof,receiptId:r.receiptId,forwardSource}};
  }),
  // The fixture and explicit reviewed transport use distinct journals. The
  // original reservation, claim and handoff are never rewritten.
  'continue-native-noeffect-fixture':()=>locked(async s=>{
   if(!g3||!repair||!continuationFixture)deny('CONTINUATION_FIXTURE_REQUIRED');
   const {receipt,postOnce,readCommitted,writeHandoff:writeContinuationHandoff}=continuationFixture;
   return continueGeneration3FixtureLocked({store,originalJournal:s,receipt,postOnce,readCommitted,now,
    buildBase:task=>workerInstruction({config,manifest,scope,phase:'initial',task,successorReservation:reservation(s),now:now()}),
    writeHandoff:writeContinuationHandoff});
  }),
  'continue-native-noeffect':()=>locked(async s=>{
   if(!continuationTransport||typeof writeHandoff!=='function')deny('CONTINUATION_TRANSPORT_REQUIRED');
   const resume=continuationRecoveryReview?reconcileGeneration3TransportLocked:continueGeneration3TransportLocked;
   return resume({store,originalJournal:s,request,now,review:continuationRecoveryReview,
    buildBase:task=>workerInstruction({config,manifest,scope,phase:'initial',task,successorReservation:reservation(s),now:now()}),
    writeHandoff:(_namespace,ins)=>writeHandoff('initial-continuation',ins)});
  }),
  'record-initial':()=>locked(async(s,save)=>{
   if(!g3||!repair)return record(s,save,'initial','failure','failure',required(s,'claim-initial').task);
   const entry=await store.readEntry(G3_TRANSPORT_JOURNAL);
   if(!entry.found){if(continuationTransport)deny('CONTINUATION_HANDOFF_REQUIRED');return record(s,save,'initial','failure','failure',required(s,'claim-initial').task);}
   if(!continuationTransport)deny('CONTINUATION_TRANSPORT_REQUIRED');
   const h=continuationRecoveryReview?await readGeneration3RecoveryHandoffLocked({store,originalJournal:s,review:continuationRecoveryReview,now}):inspectGeneration3TransportHandoff(s,entry.value);
   return record(s,save,'initial','failure','failure',h.task,undefined,undefined,h);
  }),
  solve:()=>locked(async(s,save)=>{
   const failure=required(s,'failure').proof;
   if(!s.steps['claim-remedial']?.intent){
    const p=checkedPreflight(await request('preflight'),s);
    if(p.proofs?.failure?.proofHash!==failure.proofHash)deny('FAILURE_READBACK_CHANGED');
    if(p.recoveryEligible!==true)return {waiting:true,leaseExpiresAt:p.leaseExpiresAt,reason:'B00106_WAIT_FOR_NATURAL_LEASE_EXPIRY'};
    if(p.remedialObserverWindowReady!==true)return {waiting:true,reason:'B00106_WAIT_FOR_OBSERVER_WINDOW'};
   }
   const r=await once(s,save,'claim-remedial',{...reservation(s),failureProofHash:failure.proofHash},async()=>{
    const r=claim(await request('claim-remedial',{}),s,'solve');
    if(r.failureProof?.proofHash!==failure.proofHash||!same(r.config,config))deny('REMEDIAL_CLAIM_CHANGED');return r;
   });
   return handoff(s,save,'solve',r.task,failure);
  }),
  'record-solve':()=>locked((s,save)=>record(s,save,'solve','plan','solution',required(s,'claim-remedial').task,required(s,'failure').proof)),
  execute:()=>locked(async(s,save)=>{
   const failure=required(s,'failure').proof,solution=required(s,'plan').proof,task=required(s,'claim-remedial').task;
   if(!s.steps['handoff-execute']?.result)assertBudget(task,'execute',now());
   if(typeof stageSolution!=='function')deny('SOLUTION_ADAPTER_REQUIRED');
   const value={path:artifactPath(scope,'solution.json'),bytes:solution.solutionBytes,sha256:solution.solutionHash,successorId};
   const read=async()=>{const p=await stageSolution(value);if(p?.sha256!==value.sha256||p.path!==value.path)deny('SOLUTION_FILE_READBACK_REQUIRED');return p};
   await once(s,save,'stage-solution',value,read,read);
   return handoff(s,save,'execute',task,failure,solution);
  }),
  'record-execute':()=>locked((s,save)=>record(s,save,'execute','result','execution',required(s,'claim-remedial').task,required(s,'failure').proof,required(s,'plan').proof))
 });
}

