import test from 'node:test';
import assert from 'node:assert/strict';
import {bindV2ReceiverPlan} from './b00106-v2-receiver-cli.mjs';
const ID='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',kind='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2';
const fixture=()=>{
 const activeSha='a'.repeat(40),candidateSha='b'.repeat(40),mergeSha='c'.repeat(40),configSha256='d'.repeat(64),manifestSha256='e'.repeat(64),exclusionSha256='f'.repeat(64);
 const statement={kind,candidateSha,mergeSha,manifestSha256,exclusionSha256,consentBaseSha:activeSha,deployedSha:'1'.repeat(40),deadline:'2026-12-22T10:52:51.416Z'};
 const p={version:2,refreshProofDomain:kind,refreshApprovalPr:537,refreshApprovalHead:'2'.repeat(40),refreshConsentBaseSha:statement.consentBaseSha,refreshDeployedSha:statement.deployedSha,refreshDeadline:statement.deadline,refreshProofSha256:'3'.repeat(64)};
 const r={receiptId:'fixture',payload:p,refreshConsumption:{independentReadback:true,proofDomain:kind,proofSha256:p.refreshProofSha256,receiptId:'fixture',grantsClaim:false,grantsExecution:false,grantsAck:false}};
 return {activeSha,plan:{successorId:ID,candidateSha,mergeSha,configSha256,exclusionSha256:'9'.repeat(64)},checkpoint:{successorId:ID,candidateSha,mergeSha,configSha256,manifestSha256,manifest:{exclusionSha256},reservation:r,replacementStatus:'WAITING_FOR_ACK'},release:{environment:'CST-DEV',mergeSha:activeSha,b00106RefreshActivation:{consentPrNumber:537,approvalHead:p.refreshApprovalHead,statement}}};
};
test('V2 receiver binds exact current reviewed release and independent persisted consumption',()=>{
 const x=fixture();assert.equal(bindV2ReceiverPlan(x).exclusionSha256,x.checkpoint.manifest.exclusionSha256);
 x.checkpoint.replacementStatus='COMPLETED';assert.ok(bindV2ReceiverPlan(x));
});
test('V2 receiver denies stale release, V1 proof, wrong scope, unverified consumption and unready state',()=>{
 for(const mutate of [x=>x.activeSha='0'.repeat(40),x=>x.checkpoint.reservation.payload.refreshProofDomain='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1',x=>x.checkpoint.reservation.payload.refreshApprovalPr=534,x=>x.checkpoint.reservation.refreshConsumption.independentReadback=false,x=>x.checkpoint.replacementStatus='RUNNING',x=>x.checkpoint.reservation.refreshConsumption.grantsAck=true,x=>x.checkpoint.manifest.exclusionSha256='0'.repeat(64)]){
  const x=fixture();mutate(x);assert.throws(()=>bindV2ReceiverPlan(x),/V2_RECEIVER_SCOPE_CHANGED/);
 }
});
