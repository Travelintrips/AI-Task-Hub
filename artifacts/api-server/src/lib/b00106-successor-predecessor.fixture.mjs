// Synthetic B001-05 evidence for isolated successor tests only.
import {randomUUID} from 'node:crypto';
import {B005_BATCH,B005_JOB,B005_NORMAL,B005_RECOVERY,b005FailureReason,readB005Proof,
 parseB005Recovered,buildB005Summary,makeB005Proof} from './b00105-failed-recovery.mjs';
import {failedFixture,proofFixture,recoveredFixture,nativeFileFixture}
 from '../../../../scripts/dev/b00105-evidence-fixture.mjs';
import {B00106_PREDECESSOR_BRIDGE as bridge,B00106_PREDECESSOR_ADMISSION as admission}
 from './b00106-successor-predecessor.mjs';
const stamp=n=>new Date(Date.UTC(2026,11,1,1,n)).toISOString();
export function predecessorFixture(){
 const scope={batchId:B005_BATCH,jobKey:B005_JOB,bridgeJobId:bridge,callbackId:'fixture-b005-callback'};
 const initial=failedFixture(scope),base=proofFixture(initial);
 const proof=makeB005Proof({...base,scope,admissionId:admission});
 const evidence=[JSON.stringify(proof)],checked=readB005Proof(evidence,scope,admission);
 const native=recoveredFixture(checked),parsed=parseB005Recovered(native,scope,checked);
 const summary=buildB005Summary({...parsed,proof:checked,nativeReceiptFile:nativeFileFixture(native)});
 const result=JSON.parse(summary),id=randomUUID(),ackId=randomUUID();
 const acc={kind:'B00105_FUNCTIONAL_ACCEPTANCE',admissionId:admission,failureProofHash:proof.failureProofHash,
 failureRunId:proof.workerRun.runId,recoveryRunId:result.runId,resultReceiptId:id,ackReceiptId:ackId,
 receiver:'cst-dev-independent-source-verifier',checks:result.checks,evidenceFile:result.evidenceFile,nativeReceiptFile:result.nativeReceiptFile};
 evidence.push(JSON.stringify(acc));
 const e=(kind,sender,receivedAt,extra={})=>({id:randomUUID(),kind,sender,receivedAt,eventId:'fixture:'+randomUUID(),payload:{},...extra});
 const binding={failedRecovery:true,admissionId:admission,failureProofHash:proof.failureProofHash};
 const events=[e('JOB_CREATED','OPENCLAW',stamp(0)),
 e('JOB_CLAIMED',B005_NORMAL,proof.normalClaim.receivedAt,{id:proof.normalClaim.id,eventId:null,normalClaimIdShape:true}),
 e('WORKER_FAILED',B005_NORMAL,proof.failureReceipt.receivedAt,{id:proof.failureReceipt.id,eventId:proof.failureReceipt.eventId,payload:{reason:b005FailureReason(proof.workerRun,scope)}}),
 e('JOB_CLAIMED',B005_RECOVERY,stamp(3),{eventId:null}),
 e('JOB_CLAIMED',B005_RECOVERY,stamp(4),{eventId:null,currentRecoveryFence:true,payload:{...binding,batchId:B005_BATCH,jobKey:B005_JOB}}),
 e('RESULT_RECORDED',B005_RECOVERY,stamp(5),{id,eventId:'b00105-recovery-result:'+result.runId,resultHashMatches:true,payload:{...binding,callbackId:scope.callbackId,resultHash:'d'.repeat(64)}}),
 e('CALLBACK_ACK',acc.receiver,stamp(6),{id:ackId,payload:{callbackId:scope.callbackId}})];
 return {batchId:B005_BATCH,jobKey:B005_JOB,companyId:'default',bridgeId:bridge,source:'OPENCLAW',
 externalId:'batch:'+B005_BATCH+':job:'+B005_JOB,batchStatus:'PASS',bridgeStatus:'COMPLETED',owner:B005_RECOVERY,
 checkpoint:'FUNCTIONAL_COMPLETE_B00105 '+result.runId+'; fixture',evidence,
 expectedCallbackId:scope.callbackId,callbackId:scope.callbackId,resultSummary:summary,
 resultVerifiedAt:stamp(6),callbackReceivedAt:stamp(6),outboxStatus:'DELIVERED',events,dbObservedAt:stamp(7)};
}
