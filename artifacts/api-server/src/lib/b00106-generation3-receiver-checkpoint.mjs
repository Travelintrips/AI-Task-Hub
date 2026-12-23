// Structural validation only. Admission is private to the authenticated
// Unix socket client, and live ACK requires the separate current checkpoint.
import {inspectPersistedGeneration3ContinuationReceipt,continuationRenewalBinding} from './b00106-generation3-continuation-admission.mjs';
import {inspectContinuationCheckpointBinding} from './b00106-generation3-continuation-history.mjs';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {generation3Identity} from './b00106-generation3-identity.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
const deny=()=>{throw Error('B00106_GENERATION3_RECEIVER_CHECKPOINT_BINDING')};
const ng=['grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===k.slice().sort().join('|');
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x?Date.parse(x):NaN;
const keys=['kind','generation','environment','successorId','parentBridgeId','candidateSha','mergeSha','configSha256','exclusionSha256','reservationSha256',
 'priorDispositionEventId','priorDispositionSha256','phaseBundleSha256','archiveManifestSha256','adminReceiptSha256','failureProofHash','solutionProofHash','executionProofHash',
 'resultReceiptId','callbackId','summaryHash','observedAt','independentDbAuthenticated','rootCustodyVerified','nativeAndQaCrossMatched','syntheticNativeAllowed',...ng];
export function inspectGeneration3ReceiverCheckpoint(p,settings,config,terminal=false,now=Date.now()){
 const i=generation3Identity(),continued=p?.continuationContext!==undefined;
 const renewal=continuationRenewalBinding(settings?.continuationReview,now);
 // Renewal only observes the persisted continuation; no generic ACK authority.
 if(renewal&&(!continued||p.continuationReceipt?.renewalProofSha256!==renewal.renewalProofSha256))deny();
 const extension=continued?['continuationContext','continuationReceipt','continuationBindingSha256','physicalEventCount']:[];
 if(continued){
  const expected=inspectPersistedGeneration3ContinuationReceipt(p.continuationReceipt,settings.continuationReview,p.exclusionSha256);
  inspectContinuationCheckpointBinding({reservationSha256:p.reservationSha256,receiptId:expected.receiptId,continuationContext:p.continuationContext,
   continuationBindingSha256:p.continuationBindingSha256,physicalEventCount:p.physicalEventCount,eventCount:terminal?8:6,status:terminal?'COMPLETED':'WAITING_FOR_ACK'},expected,{terminal});
 }
 if(typeof terminal!=='boolean'||!exact(p,terminal?[...keys,...extension,'ackReceiptId','acceptanceReceiptId','acceptanceProofHash','bridgeStatus','logicalStatus','eventCount']:[...keys,...extension])||
 p.kind!==(terminal?'B00106_GENERATION3_FINAL_READBACK_V3':'B00106_GENERATION3_RECEIVER_READBACK_V3')||p.environment!=='CST-DEV'||p.generation!==3||
 p.successorId!==i.bridgeJobId||p.parentBridgeId!==i.parentBridgeId||p.callbackId!==i.callbackId||
 p.candidateSha!==settings?.review?.candidateSha||p.mergeSha!==settings?.review?.expectedMergeSha||!config||p.configSha256!==evidenceHash(config)||
 !uuid(p.resultReceiptId)||!uuid(p.priorDispositionEventId)||!exact(p.phaseBundleSha256,['initial','solve','execute'])||
 Object.values(p.phaseBundleSha256).some(v=>!hex(v))||p.archiveManifestSha256!==evidenceHash(p.phaseBundleSha256)||
 ['exclusionSha256','reservationSha256','priorDispositionSha256','adminReceiptSha256','failureProofHash','solutionProofHash','executionProofHash','summaryHash'].some(k=>!hex(p[k]))||
 ['independentDbAuthenticated','rootCustodyVerified','nativeAndQaCrossMatched'].some(k=>p[k]!==true)||p.syntheticNativeAllowed!==false||ng.some(k=>p[k]!==false)||
 !Number.isFinite(now)||!Number.isFinite(stamp(p.observedAt))||stamp(p.observedAt)>now||now-stamp(p.observedAt)>120000||
 (!terminal&&(!Number.isFinite(stamp(renewal?.renewalDeadline??settings?.consent?.deadline))||stamp(renewal?.renewalDeadline??settings?.consent?.deadline)<=now)))deny();
 if(terminal&&(!uuid(p.ackReceiptId)||!uuid(p.acceptanceReceiptId)||new Set([p.resultReceiptId,p.ackReceiptId,p.acceptanceReceiptId]).size!==3||
 !hex(p.acceptanceProofHash)||p.bridgeStatus!=='COMPLETED'||p.logicalStatus!=='PASS'||p.eventCount!==8))deny();
 const freeze=o=>{if(o&&typeof o==='object'){for(const v of Object.values(o))freeze(v);Object.freeze(o)}return o};
 return freeze(structuredClone(p));
}
export function assertGeneration3ReceiverBindsCurrentState(proof,checkpoint,now=Date.now()){
 const r=checkpoint?.reservation,s=checkpoint?.state,p=r?.payload;
 if(!proof||!p||s.status!=='WAITING_FOR_ACK'||s.eventCount!==6||
 proof.kind!=='B00106_GENERATION3_RECEIVER_READBACK_V3'||proof.reservationSha256!==r.reservationSha256||
 proof.priorDispositionEventId!==p.priorDispositionEventId||proof.priorDispositionSha256!==p.priorDispositionSha256||
 proof.exclusionSha256!==p.exclusionSha256||
 proof.physicalEventCount!==s.physicalEventCount||proof.continuationBindingSha256!==s.continuationBindingSha256||
 canonicalJson(proof.continuationContext??null)!==canonicalJson(s.continuationContext??null)||
 canonicalJson(proof.continuationReceipt??null)!==canonicalJson(s.continuationReceipt??null)||proof.candidateSha!==p.candidateSha||proof.mergeSha!==p.mergeSha||
 !Number.isFinite(stamp(proof.observedAt))||!Number.isFinite(now)||stamp(proof.observedAt)>now||now-stamp(proof.observedAt)>120000)deny();
 return proof;
}
