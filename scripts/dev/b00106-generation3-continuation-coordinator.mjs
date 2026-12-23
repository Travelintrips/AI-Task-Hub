// Executed inside the existing coordinator lock. Disposable adapter only:
// no live POST route or consent is introduced by this journal.
import {canonicalJson,evidenceHash,B006_WORKER} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {prepareGeneration3ContinuationInstruction,inspectGeneration3ContinuationInstruction,validateContinuationContext} from './b00106-generation3-continuation-worker.mjs';
const deny=x=>{throw Error('B00106_G3_CONTINUATION_COORDINATOR_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const stamp=x=>{const n=Date.parse(x);if(!Number.isFinite(n))deny('CLOCK');return n};
const file='native-continuation.json';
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
