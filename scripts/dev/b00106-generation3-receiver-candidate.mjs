// Separate generation-3 structural receiver/final ACK adapter.
// No live registry or root custody here: cannot be used to write ACK.
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {CLICK_KIND} from '../../artifacts/api-server/src/lib/b00106-generation3-click-review.mjs';
import {inspectSuccessorReceiverArchive} from './b00106-successor-root-receiver.mjs';
const deny=x=>{throw Error('B00106_GENERATION3_RECEIVER_'+x)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/.test(x);
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const grants=Object.freeze({grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
export function inspectGeneration3ReceiverReservation({plan,registry,reservation,consumption,terminal=false}={}){
 const i=generation3Identity(),p=reservation?.payload,l=consumption;
 if(!plan||plan.successorId!==i.bridgeJobId||plan.generation!==3||plan.environment!=='CST-DEV'||
 !registry||registry.successorId!==i.bridgeJobId||registry.parentBridgeId!==i.parentBridgeId||registry.callbackId!==i.callbackId||
 registry.bridgeStatus!==(terminal?'COMPLETED':'WAITING_FOR_ACK')||registry.logicalStatus!==(terminal?'PASS':'PENDING')||
 registry.eventCount!==(terminal?8:6)||!uuid(registry.resultReceiptId)||
 !p||p.generation!==3||p.version!==3||p.refreshProofDomain!==CLICK_KIND||
 p.kind!=='B00106_SUCCESSOR_RESERVED'||p.bridgeJobId!==i.bridgeJobId||p.archivedSuccessorId!==i.archivedSuccessorId||
 p.parentBridgeId!==i.parentBridgeId||p.externalId!==i.externalId||p.idempotencyKey!==i.idempotencyKey||
 reservation.kind!=='B00106_SUCCESSOR_RESERVED'||reservation.eventId!==i.reservationEventId||reservation.sender!=='cst-dev-successor-producer'||
 !uuid(reservation.id)||evidenceHash(p)!==registry.reservationSha256||!sha(p.priorDispositionSha256)||!sha(p.priorR11LedgerSha256)||
 !sha(p.refreshProofSha256)||!uuid(p.priorDispositionEventId)||p.refreshApprovalPr===549||p.globalWorkers!==false||p.productionChanges!==false||
 ['grantsClaim','grantsExecution','grantsResult','grantsAck'].some(k=>p[k]!==false))deny('EXACT_GENERATION');
 if(!l||l.replacementId!==i.bridgeJobId||l.receiptId!==reservation.id||l.proofDomain!==CLICK_KIND||
 l.proofSha256!==p.refreshProofSha256||l.priorDispositionEventId!==p.priorDispositionEventId||l.priorDispositionSha256!==p.priorDispositionSha256||
 l.approvalPr!==p.refreshApprovalPr||l.approvalHead!==p.refreshApprovalHead||l.manifestSha256!==p.authorizationManifestSha256||
 registry.authorizationManifestSha256!==p.authorizationManifestSha256||registry.candidateSha!==p.candidateSha||
 plan.candidateSha!==p.candidateSha||plan.mergeSha!==p.mergeSha||plan.exclusionSha256!==p.exclusionSha256||
 registry.exclusionSha256!==p.exclusionSha256||
 !Number.isFinite(Date.parse(l.reviewedAt))||!Number.isFinite(Date.parse(l.deadline))||!Number.isFinite(Date.parse(l.consumedAt))||
 Date.parse(l.deadline)>Date.parse(l.reviewedAt)+14400000||Date.parse(l.consumedAt)>=Date.parse(l.deadline)||
 Date.parse(l.consumedAt)<Date.parse(l.reviewedAt)||Math.abs(Date.parse(reservation.receivedAt)-Date.parse(l.consumedAt))>5000||
 Object.keys(grants).filter(k=>k!=='grantsReservation').some(k=>l[k]!==false))deny('LEDGER_PAIR');
 return Object.freeze({kind:'B00106_GENERATION3_RECEIVER_RESERVATION_BINDING_ONLY',generation:3,
 successorId:i.bridgeJobId,reservationReceiptId:reservation.id,reservationSha256:registry.reservationSha256,
 priorDispositionEventId:p.priorDispositionEventId,priorDispositionSha256:p.priorDispositionSha256,
 structuralOnly:true,independentDbAuthenticated:false,...grants});
}
export function inspectGeneration3ReceiverArchive(input={}){
 const binding=inspectGeneration3ReceiverReservation(input);
 // Reuse actual byte-level native/QA proof matching, not a new weaker verifier.
 const a=inspectSuccessorReceiverArchive({plan:input.plan,registry:input.registry,bundles:input.bundles,receipt:input.receipt,continuationContext:input.continuationContext,now:input.now});
 if(a.successorId!==binding.successorId||a.reservationSha256!==binding.reservationSha256)deny('ARCHIVE_CHAIN');
 return Object.freeze({...a,kind:'B00106_GENERATION3_RECEIVER_ARCHIVE_BINDING_ONLY',generation:3,
 priorDispositionEventId:binding.priorDispositionEventId,priorDispositionSha256:binding.priorDispositionSha256,
 structuralOnly:true,independentOriginAuthenticated:false,rootCustodyVerified:false,...grants});
}
export function inspectGeneration3FinalAck(input={}){
 const a=inspectGeneration3ReceiverArchive({...input,terminal:true}),r=input.registry,ack=r.receiverProof;
 if(!uuid(r.ackReceiptId)||!uuid(r.acceptanceReceiptId)||new Set([r.resultReceiptId,r.ackReceiptId,r.acceptanceReceiptId]).size!==3||
 !sha(r.acceptanceProofHash)||!ack||ack.kind!=='B00106_GENERATION3_RECEIVER_READBACK_V3'||ack.generation!==3||
 ack.successorId!==a.successorId||ack.reservationSha256!==a.reservationSha256||
 ack.priorDispositionEventId!==a.priorDispositionEventId||ack.priorDispositionSha256!==a.priorDispositionSha256||
 !same(ack.phaseBundleSha256,a.phaseBundleSha256)||ack.archiveManifestSha256!==a.archiveManifestSha256||ack.adminReceiptSha256!==a.adminReceiptSha256||
 ack.resultReceiptId!==a.resultReceiptId||ack.executionProofHash!==a.executionProofHash||
 (a.continuationBindingSha256!==undefined&&(ack.continuationBindingSha256!==a.continuationBindingSha256||ack.physicalEventCount!==8))||
 ack.callbackId!==r.callbackId||ack.summaryHash!==a.summaryHash||ack.syntheticNativeAllowed!==false)deny('FINAL_ACK_CHAIN');
 return Object.freeze({...a,kind:'B00106_GENERATION3_FINAL_ACK_BINDING_ONLY',ackReceiptId:r.ackReceiptId,
 acceptanceReceiptId:r.acceptanceReceiptId,acceptanceProofHash:r.acceptanceProofHash,
 actualFinalAckVerified:false,logicalPassVerified:false,rootCustodyVerified:false,...grants});
}
