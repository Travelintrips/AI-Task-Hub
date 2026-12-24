import {spentStateDigest,classifySpentRecovery} from '../../artifacts/api-server/src/lib/b00106-generation3-spent-recovery.mjs';
// Executed inside the existing coordinator lock. The fixture and authenticated
// transport journals are separate; neither grants authority or starts a worker.
import {canonicalJson,evidenceHash,B006_WORKER} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {requireAuthenticatedGeneration3TransportRecovery} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {prepareGeneration3ContinuationInstruction,inspectGeneration3ContinuationInstruction,validateContinuationContext} from './b00106-generation3-continuation-worker.mjs';
const deny=x=>{throw Error('B00106_G3_CONTINUATION_COORDINATOR_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const stamp=x=>{const n=Date.parse(x);if(!Number.isFinite(n))deny('CLOCK');return n};
const file='native-continuation.json';
export const G3_TRANSPORT_JOURNAL='native-continuation-transport.json';
const waiting=reason=>({waiting:true,reason,fixtureOnly:true,grantsClaim:false,grantsExecution:false,grantsAck:false});
export async function continueGeneration3FixtureLocked({store,originalJournal,receipt,postOnce,readCommitted,buildBase,writeHandoff,now=Date.now}={}){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||receipt?.fixtureOnly!==true||
    receipt.independentOriginAuthenticated!==false||receipt.commandExecuted!==false||receipt.qaArtifactAbsent!==true||
    receipt.kind!=='B00106_G3_NOEFFECT_SYNTHETIC_RECEIPT'||receipt.reservationSha256!==G3_REPAIR.reservationSha256||
    receipt.reservationReceiptId!==G3_REPAIR.receiptId||receipt.successorId!==G3_REPAIR.successorId||
    receipt.sourceCommit!==G3_REPAIR.priorHead||['grantsClaim','grantsExecution','grantsAck'].some(k=>receipt[k]!==false))deny('FIXTURE_ONLY');
 const s=originalJournal?.steps,r=s?.reserve?.result,old=s?.['claim-initial']?.result?.task,h=s?.['handoff-initial'];
 if(!r||r.receiptId!==receipt.reservationReceiptId||r.reservationSha256!==receipt.reservationSha256||
    old?.id!==receipt.successorId||old.status!=='RUNNING'||old.owner!==B006_WORKER||
    evidenceHash(old.lease_token)!==receipt.oldLeaseFenceHash||stamp(old.lease_until)!==stamp(receipt.oldLeaseExpiresAt)||
    stamp(old.lease_until)>=now()||!h?.result||h.result.instructionSha256!==evidenceHash(canonicalJson(h.instruction)+'\n')||
    Object.keys(s).some(k=>!['reserve','claim-initial','handoff-initial'].includes(k)))deny('ORIGINAL_JOURNAL');
 const binding={journalSha256:evidenceHash(originalJournal),receiptSha256:evidenceHash(receipt)};
 const saved=await store.readEntry(file);
 let j=saved.found?saved.value:{version:1,binding,requestedAt:new Date(now()).toISOString()};
 if(j.version!==1||!same(j.binding,binding)||!Number.isFinite(Date.parse(j.requestedAt))||
    Object.keys(j).some(k=>!['version','binding','requestedAt','claim','instruction','handoff'].includes(k)))deny('JOURNAL_CHANGED');
 const persist=async()=>await store.write(file,structuredClone(j));
 const contextFor=claim=>{
  const task=claim?.task;
  if(claim?.accepted!==true||claim.fixtureOnly!==true||claim.reservationSha256!==r.reservationSha256||
     task?.id!==old.id||task.status!=='RUNNING'||task.owner!==old.owner||typeof task.lease_token!=='string'||
     task.lease_token===old.lease_token||stamp(task.lease_until)<=stamp(old.lease_until))deny('CLAIM_BINDING');
  const context={reservationSha256:r.reservationSha256,receiptId:r.receiptId,oldClaimReceiptId:receipt.oldClaimReceiptId,
   newClaimReceiptId:claim.claimReceiptId,oldLeaseFenceHash:receipt.oldLeaseFenceHash,newLeaseFenceHash:evidenceHash(task.lease_token),
   noEffectReceiptSha256:binding.receiptSha256};
  validateContinuationContext(context);return context;
 };
 if(!saved.found){
  // The intent is fsynced by the protected store before the only possible POST.
  await persist();
  try{const response=await postOnce(structuredClone(receipt));contextFor(response);j.claim=response;await persist()}
  catch{return waiting('CONTINUATION_OUTCOME_UNCERTAIN_READBACK_ONLY')}
 }
 // A lost response must never trigger another POST. The independent projection
 // intentionally does not expose a lease token; no handoff can be fabricated.
 const observed=await readCommitted();
 if(!j.claim)return waiting(observed?.physicalEventCount===4?'CONTINUATION_COMMITTED_TOKEN_UNAVAILABLE':'CONTINUATION_UNRESOLVED');
 const context=contextFor(j.claim),namespace=validateContinuationContext(context);
 if(observed?.fixtureOnly!==true||observed.independentOriginAuthenticated!==false||
    observed.physicalEventCount!==4||observed.status!=='RUNNING'||!same(observed.continuationContext,context)||
    observed.continuationBindingSha256!==namespace.bindingSha256||stamp(observed.leaseExpiresAt)!==stamp(j.claim.task.lease_until))deny('INDEPENDENT_READBACK');
 if(stamp(j.claim.task.lease_until)<=now())return waiting('CONTINUATION_LEASE_EXPIRED');
 if(!j.instruction){j.instruction=prepareGeneration3ContinuationInstruction(await buildBase(j.claim.task),context,now());await persist()}
 else inspectGeneration3ContinuationInstruction(j.instruction,context,now());
 const digest=evidenceHash(canonicalJson(j.instruction)+'\n');
 if(j.handoff){if(j.handoff.instructionSha256!==digest)deny('HANDOFF_CHANGED')}
 else{const h=await writeHandoff(namespace,structuredClone(j.instruction));if(h?.instructionSha256!==digest)deny('HANDOFF_READBACK');j.handoff={instructionSha256:digest};await persist()}
 return {fixtureOnly:true,pending:true,instructionSha256:digest,continuationBindingSha256:namespace.bindingSha256,grantsClaim:false,grantsExecution:false,grantsAck:false};
}

// Source-only transport adapter. The root CLI must authenticate exact review,
// checkout and custody before supplying its fixed producer transport. This
// helper never invokes OpenClaw and does not accept a caller-selected receipt.
export async function continueGeneration3TransportLocked({store,originalJournal,request,buildBase,writeHandoff,now=Date.now}={}){
 const name=G3_TRANSPORT_JOURNAL,s=originalJournal?.steps,r=s?.reserve?.result,
  old=s?.['claim-initial']?.result?.task,h=s?.['handoff-initial'];
 const grants=['grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'];
 const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
 const hold=reason=>({waiting:true,reason,grantsClaim:false,grantsExecution:false,grantsAck:false});
 if(r?.receiptId!==G3_REPAIR.receiptId||r.reservationSha256!==G3_REPAIR.reservationSha256||
  old?.id!==G3_REPAIR.successorId||old.status!=='RUNNING'||old.owner!==B006_WORKER||!uuid(old.lease_token)||
  stamp(old.lease_until)>=now()||!h?.result||h.result.instructionSha256!==evidenceHash(canonicalJson(h.instruction)+'\n')||
  Object.keys(s).some(k=>!['reserve','claim-initial','handoff-initial'].includes(k)))deny('TRANSPORT_ORIGINAL_JOURNAL');
 const binding={journalSha256:evidenceHash(originalJournal),reservationSha256:r.reservationSha256,receiptId:r.receiptId};
 if(evidenceHash(canonicalJson(originalJournal)+'\n')===spentStateDigest)
  return inspectSpentArchive({store,originalJournal});
 const checked=async()=>{
  const v=await request('continuation-readback');
  if(v?.fixtureOnly!==false||v.independentDbAuthenticated!==true||v.rootCustodyVerified!==true||
   v.status!=='RUNNING'||![2,4].includes(v.physicalEventCount)||v.reservationSha256!==r.reservationSha256||
   v.receiptId!==r.receiptId||grants.some(k=>v[k]!==false))deny('TRANSPORT_READBACK');
  return v;
 };
 const claimValid=c=>{
  const task=c?.task;
  if(c?.accepted!==true||c.fixtureOnly!==false||c.reservationSha256!==r.reservationSha256||
   !uuid(c.claimReceiptId)||!uuid(c.dispositionId)||c.claimReceiptId===c.dispositionId||
   task?.id!==old.id||task.status!=='RUNNING'||task.owner!==old.owner||!uuid(task.lease_token)||
   task.lease_token===old.lease_token||stamp(task.lease_until)<=stamp(old.lease_until))deny('TRANSPORT_CLAIM');
  return task;
 };
 const saved=await store.readEntry(name);
 let j=saved.found?saved.value:{version:1,binding,requestedAt:new Date(now()).toISOString()};
 if(j?.version!==1||!same(j.binding,binding)||!Number.isFinite(Date.parse(j.requestedAt))||
  Object.keys(j).some(k=>!['version','binding','requestedAt','claim','instruction','handoff'].includes(k))||
  (!j.claim&&(j.instruction||j.handoff))||(!j.instruction&&j.handoff))deny('TRANSPORT_JOURNAL_CHANGED');
 const persist=async()=>{await store.write(name,structuredClone(j));const read=await store.readEntry(name);
  if(!read.found||!same(read.value,j))deny('TRANSPORT_JOURNAL_READBACK')};
 if(!saved.found){
  const before=await checked();
  if(before.physicalEventCount!==2)return hold('CONTINUATION_ALREADY_COMMITTED_TOKEN_UNAVAILABLE');
  await persist();
  try{const response=await request('continue-native-noeffect',{});claimValid(response);j.claim=response;await persist()}
  catch{return hold('CONTINUATION_OUTCOME_UNCERTAIN_READBACK_ONLY')}
 }
 const observed=await checked();
 if(!j.claim)return hold(observed.physicalEventCount===4?'CONTINUATION_COMMITTED_TOKEN_UNAVAILABLE':'CONTINUATION_UNRESOLVED');
 const task=claimValid(j.claim),context=observed.continuationContext;
 if(observed.physicalEventCount!==4||context?.reservationSha256!==r.reservationSha256||context.receiptId!==r.receiptId||
  context.newClaimReceiptId!==j.claim.claimReceiptId||context.oldLeaseFenceHash!==evidenceHash(old.lease_token)||
  context.newLeaseFenceHash!==evidenceHash(task.lease_token)||stamp(observed.leaseExpiresAt)!==stamp(task.lease_until))deny('TRANSPORT_COMMIT_BINDING');
 const namespace=validateContinuationContext(context);
 if(observed.continuationBindingSha256!==namespace.bindingSha256)deny('TRANSPORT_COMMIT_BINDING');
 if(stamp(task.lease_until)<=now())return hold('CONTINUATION_LEASE_EXPIRED');
 if(!j.instruction){j.instruction=prepareGeneration3ContinuationInstruction(await buildBase(task),context,now());await persist()}
 else inspectGeneration3ContinuationInstruction(j.instruction,context,now());
 const digest=evidenceHash(canonicalJson(j.instruction)+'\n');
 if(j.handoff){if(j.handoff.instructionSha256!==digest)deny('TRANSPORT_HANDOFF_CHANGED')}
 else{const out=await writeHandoff(namespace,structuredClone(j.instruction));if(out?.instructionSha256!==digest)deny('TRANSPORT_HANDOFF_READBACK');
  j.handoff={instructionSha256:digest};await persist()}
 return {pending:true,instructionSha256:digest,continuationBindingSha256:namespace.bindingSha256,
  grantsClaim:false,grantsExecution:false,grantsAck:false};
}

// Preserve both spent intents for independent readback.
export const G3_TRANSPORT_RECOVERY_JOURNAL='native-continuation-transport-recovery.json';
async function readApprovedRecoveryEntry({store,originalJournal,review,now=Date.now}){
 const approval=requireAuthenticatedGeneration3TransportRecovery(review,now()),scope=approval.statement.transportRecovery;
 const first=['reserve','claim-initial','handoff-initial'],steps=originalJournal?.steps;
 if(!steps||first.some(k=>!steps[k]?.result))deny('RECOVERY_ORIGINAL_STATE');
 const historical={...originalJournal,steps:Object.fromEntries(first.map(k=>[k,steps[k]]))};
 if(evidenceHash(canonicalJson(historical)+'\n')!==scope.originalCoordinatorJournalFileSha256)deny('RECOVERY_ORIGINAL_STATE');
 const checkOriginal=async()=>{
  const previous=await store.readEntry(G3_TRANSPORT_JOURNAL),j=previous.value;
  const r=historical.steps.reserve.result;
  if(!previous.found||j?.version!==1||Object.keys(j).sort().join(',')!=='binding,requestedAt,version'||
   !Number.isFinite(Date.parse(j.requestedAt))||!same(j.binding,{journalSha256:evidenceHash(historical),reservationSha256:r.reservationSha256,receiptId:r.receiptId})||
   evidenceHash(canonicalJson(j)+'\n')!==scope.originalTransportIntentFileSha256)deny('RECOVERY_ORIGINAL_INTENT');
 };
 await checkOriginal();
 const binding={approvalProofSha256:approval.proofSha256,originalIntentFileSha256:scope.originalTransportIntentFileSha256,
  originalStateFileSha256:scope.originalCoordinatorJournalFileSha256};
 const read=async()=>{
  const x=await store.readEntry(G3_TRANSPORT_RECOVERY_JOURNAL);
  await checkOriginal();
  if(!x.found)return x;
  if(scope.originalCoordinatorJournalFileSha256===spentStateDigest)deny('SPENT_HANDOFF_HOLD');
  if(Object.keys(x.value).sort().join(',')!=='binding,transport'||!same(x.value.binding,binding))deny('RECOVERY_BINDING_CHANGED');
  return {found:true,value:x.value.transport};
 };
 return read();
}

// The coordinator already holds the store lock. Read only the two fixed
// sidecars. Absence, drift or a new approval cannot reset the attempt budget.
export async function reconcileGeneration3TransportLocked({store,originalJournal,review,now=Date.now}={}){
 requireAuthenticatedGeneration3TransportRecovery(review,now());
 return inspectSpentArchive({store,originalJournal});
}

async function inspectSpentArchive({store,originalJournal}){
 const digest=value=>evidenceHash(canonicalJson(value)+'\n');
 const read=async name=>{
  const entry=await store.readEntry(name);
  return entry?.found===true?digest(entry.value):null;
 };
 const stateHash=await read('state.json');
 return classifySpentRecovery({
  stateHash:originalJournal&&stateHash===digest(originalJournal)?stateHash:null,
  intentHash:await read(G3_TRANSPORT_JOURNAL),
  recoveryHash:await read(G3_TRANSPORT_RECOVERY_JOURNAL)
 });
}
export async function readGeneration3RecoveryHandoffLocked({store,originalJournal,review,now=Date.now}={}){
 const entry=await readApprovedRecoveryEntry({store,originalJournal,review,now});
 if(!entry.found)deny('RECOVERY_HANDOFF_REQUIRED');
 return inspectGeneration3TransportHandoff(originalJournal,entry.value);
}

// Legacy protocol simulation only. Never substitutes for the spent live intent.
// Reuse the existing transport and its transactional claim; isolate its journal.
export const G3_TRANSPORT_RECOVERY_QA_JOURNAL='native-continuation-transport-recovery-qa.json';
export async function reconcileGeneration3TransportFixtureLocked({store,originalJournal,recoveryFixture,...opts}={}){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8')deny('RECOVERY_FIXTURE_ONLY');
 const previous=await store.readEntry(G3_TRANSPORT_JOURNAL);
 const j=previous.value,r=originalJournal?.steps?.reserve?.result;
 const binding={journalSha256:evidenceHash(originalJournal),reservationSha256:r?.reservationSha256,receiptId:r?.receiptId};
 if(!previous.found||j?.version!==1||!same(j.binding,binding)||
  !Number.isFinite(Date.parse(j.requestedAt))||Object.keys(j).sort().join(',')!=='binding,requestedAt,version')deny('RECOVERY_ORIGINAL_INTENT');
 const originalIntentSha256=evidenceHash(j);
 const approval={kind:'B00106_G3_RECOVERY_QA_FIXTURE',fixtureOnly:true,originalIntentSha256,
  ...binding,grantsClaim:false,grantsExecution:false,grantsAck:false};
 if(!same(recoveryFixture,approval))deny('RECOVERY_FIXTURE_BINDING');
 const recoveryBinding=evidenceHash(approval);
 const read=async()=>{
  const entry=await store.readEntry(G3_TRANSPORT_RECOVERY_QA_JOURNAL);
  if(!entry.found)return entry;
  if(entry.value?.recoveryBinding!==recoveryBinding||Object.keys(entry.value).sort().join(',')!=='recoveryBinding,transport')
   deny('RECOVERY_JOURNAL_CHANGED');
  return {found:true,value:entry.value.transport};
 };
 const adapter={
  readEntry:async name=>{if(name!==G3_TRANSPORT_JOURNAL)deny('RECOVERY_JOURNAL_SCOPE');return read()},
  write:async(name,value)=>{
   if(name!==G3_TRANSPORT_JOURNAL)deny('RECOVERY_JOURNAL_SCOPE');
   const original=await store.readEntry(G3_TRANSPORT_JOURNAL);
   if(!original.found||evidenceHash(original.value)!==originalIntentSha256)deny('RECOVERY_ORIGINAL_CHANGED');
   await store.write(G3_TRANSPORT_RECOVERY_QA_JOURNAL,{recoveryBinding,transport:value});
  }
 };
 return continueGeneration3TransportLocked({...opts,originalJournal,store:adapter});
}

// The recording step uses the new sidecar, not the expired historical claim.
// Its original journal digest covers only the immutable three historical steps;
// later failure intent/result is appended to the normal journal.
export function inspectGeneration3TransportHandoff(journal,sidecar){
 const s=journal?.steps,first=['reserve','claim-initial','handoff-initial'];
 if(!s||first.some(k=>!s[k]?.result))deny('TRANSPORT_RECORD_JOURNAL');
 const historical={...journal,steps:Object.fromEntries(first.map(k=>[k,s[k]]))};
 const reservation=s.reserve.result,old=s['claim-initial'].result.task,j=sidecar,task=j?.claim?.task,ins=j?.instruction,c=ins?.continuation;
 if(j?.version!==1||!same(j.binding,{journalSha256:evidenceHash(historical),reservationSha256:reservation.reservationSha256,receiptId:reservation.receiptId})||
  reservation.receiptId!==G3_REPAIR.receiptId||reservation.reservationSha256!==G3_REPAIR.reservationSha256||
  old?.id!==G3_REPAIR.successorId||task?.id!==old.id||task.status!=='RUNNING'||task.owner!==old.owner||
  j.claim.accepted!==true||j.claim.fixtureOnly!==false||j.claim.reservationSha256!==reservation.reservationSha256||
  typeof task.lease_token!=='string'||task.lease_token===old.lease_token||c?.oldLeaseFenceHash!==evidenceHash(old.lease_token)||
  c.newLeaseFenceHash!==evidenceHash(task.lease_token)||c.newClaimReceiptId!==j.claim.claimReceiptId||
  stamp(ins.release?.leaseExpiresAt)!==stamp(task.lease_until)||j.handoff?.instructionSha256!==evidenceHash(canonicalJson(ins)+'\n'))deny('TRANSPORT_RECORD_BINDING');
 // Historic evidence may be read after expiration; the live writer checks its
 // own lease on POST, and uncertain outcomes are readback-only.
 const n=inspectGeneration3ContinuationInstruction(ins,c,stamp(ins.release.issuedAt));
 return {task,instruction:ins,instructionSha256:j.handoff.instructionSha256,context:c,bindingSha256:n.bindingSha256};
}
