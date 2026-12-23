// Structural continuation receipt binding. Cannot confer independent root or
// DB authority; the existing authenticated root receiver remains mandatory.
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {validateContinuationContext,G3_OLD_NATIVE_RUN,G3_OLD_NATIVE_SESSION} from './b00106-generation3-continuation-worker.mjs';
const deny=x=>{throw Error('B00106_G3_CONTINUATION_RECEIVER_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
export function inspectGeneration3ContinuationReceiverBinding({registry,receipt,context,initialReadback}={}){
 const n=validateContinuationContext(context),f=registry?.failureProof;
 const terminal=registry?.bridgeStatus==='COMPLETED',r=receipt;
 if(registry?.successorId!==G3_REPAIR.successorId||registry.reservationSha256!==G3_REPAIR.reservationSha256||
 !['WAITING_FOR_ACK','COMPLETED'].includes(registry.bridgeStatus)||registry.eventCount!==(terminal?8:6)||
 registry.physicalEventCount!==(terminal?10:8)||!same(registry.continuationContext,context)||
 f?.normalClaimReceiptId!==context.newClaimReceiptId||f.leaseFenceHash!==context.newLeaseFenceHash||
 f.report?.release?.leaseFenceHash!==context.newLeaseFenceHash||
 f.native?.runId===G3_OLD_NATIVE_RUN||f.native?.result?.meta?.agentMeta?.terminalReceipt?.sessionId===G3_OLD_NATIVE_SESSION||
 r?.continuationBindingSha256!==n.bindingSha256||r.noEffectReceiptSha256!==context.noEffectReceiptSha256||
 r.reservationSha256!==registry.reservationSha256||r.resultReceiptId!==registry.resultReceiptId||
 initialReadback?.continuationBindingSha256!==n.bindingSha256||
 !same(initialReadback.parsed?.native,f.native)||!same(initialReadback.parsed?.report,f.report)||
 !same(initialReadback.parsed?.observation,f.observation))deny('EXACT_CHAIN');
 return Object.freeze({kind:'B00106_G3_CONTINUATION_RECEIVER_BINDING_ONLY',continuationBindingSha256:n.bindingSha256,
  physicalEventCount:registry.physicalEventCount,logicalEventCount:registry.eventCount,
  independentDbAuthenticated:false,rootCustodyVerified:false,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
