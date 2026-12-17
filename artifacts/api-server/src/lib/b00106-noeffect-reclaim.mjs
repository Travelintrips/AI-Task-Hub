// DEV-only pure state guards: callable by separately authenticated HTTP handlers.
// No I/O or authority is created by importing this module.
import {createHash} from 'node:crypto';
export const B006_RECLAIM_BATCH='cca69bba-0582-474b-aec8-1c478afbf09e';
export const B006_RECLAIM_JOB='B001-06';
export const B006_RECLAIM_BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
export const B006_RECLAIM_CALLBACK='b00106-owner-'+B006_RECLAIM_BRIDGE;
export const B006_RECLAIM_SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
export const B006_RECLAIM_INSTRUCTION_SHA='0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c';
const fail=(code)=>{throw Error('B00106_RECLAIM_'+code);};
const sha=(v)=>createHash('sha256').update(v).digest('hex');
const isSha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const isDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const event=(e,kind,sender)=>e?.kind===kind&&e.sender===sender;
export function enabledB006Reclaim(env){
 return env?.NODE_ENV==='development'&&env?.APP_ENV==='development'&&env?.AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED==='true'&&
 env?.AI_TASK_DEV_B00106_SOURCE_COMMIT===B006_RECLAIM_SOURCE&&env?.AI_TASK_DEV_B00106_ENABLED==='true';
}
export function baseB006Reclaim(row,events,at){
 if(!row||!Number.isFinite(at)||row.batch_id!==B006_RECLAIM_BATCH||row.job_key!==B006_RECLAIM_JOB||
 row.id!==B006_RECLAIM_BRIDGE||row.source!=='OPENCLAW'||row.external_id!=='batch:'+B006_RECLAIM_BATCH+':job:'+B006_RECLAIM_JOB||
 row.expected_callback_id!==B006_RECLAIM_CALLBACK)fail('IDENTITY_CHANGED');
 if(row.batch_status!=='PENDING'||row.bridge_status!=='RUNNING'||row.owner!=='gpt02-dev'||row.callback_id!==null||
 row.callback_received_at!==null||row.result_verified_at!==null||!Array.isArray(row.evidence)||row.evidence.length!==0)fail('STATE_CHANGED');
 if(!isDate(row.lease_until)||Date.parse(row.lease_until)>=at||typeof row.lease_token!=='string')fail('LEASE_CHANGED');
 if(!Array.isArray(events)||events.length<2)fail('HISTORY_CHANGED');
 const first=events[0],claim=events[1];
 if(!event(first,'JOB_CREATED','OPENCLAW')||!event(claim,'JOB_CLAIMED','gpt02-dev')||
 claim.event_id!=='claimed:'+row.lease_token||typeof claim.id!=='string')fail('ORIGINAL_CLAIM_MISMATCH');
 return {claim,oldFenceSha256:sha(row.lease_token)};
}
export function verifyCustodianIntent(row,events,body,at){
 const {claim,oldFenceSha256}=baseB006Reclaim(row,events,at);
 if(events.length!==2||!body||body.originalClaimReceiptId!==claim.id||
 body.originalFenceSha256!==oldFenceSha256||
 body.instructionSha256!==B006_RECLAIM_INSTRUCTION_SHA||
 !isSha(body.evidenceSha256)||!isDate(body.deviceObservedAt)||
 at-Date.parse(body.deviceObservedAt)>120000||Date.parse(body.deviceObservedAt)>at+5000)fail('CUSTODIAN_EVIDENCE');
 return {claim,oldFenceSha256,evidenceSha256:body.evidenceSha256};
}
export function verifyOwnerIntent(row,events,body,at){
 const {claim}=baseB006Reclaim(row,events,at);
 if(events.length!==3||!body||body.originalClaimReceiptId!==claim.id)fail('OWNER_LINEAGE');
 const custodian=events[2];
 if(!event(custodian,'B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier')||
 custodian.payload?.originalClaimReceiptId!==claim.id||
 !isSha(custodian.payload?.evidenceSha256)||
 body.custodianReceiptId!==custodian.id||body.evidenceSha256!==custodian.payload.evidenceSha256||
 !isDate(custodian.received_at)||at-Date.parse(custodian.received_at)>300000)fail('CUSTODIAN_NOT_CURRENT');
 return {claim,custodian};
}
export function verifyReclaimIntent(row,events,body,at){
 const {claim}=baseB006Reclaim(row,events,at);
 if(events.length!==4||!body||body.originalClaimReceiptId!==claim.id||
 body.leaseSeconds!==600)fail('ORIGINAL_RECEIPT_OR_DURATION');
 const custodian=events[2],owner=events[3];
 if(!event(custodian,'B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier')||
 !event(owner,'B00106_NO_EFFECT_OWNER_APPROVED','OWNER')||
 custodian.payload?.originalClaimReceiptId!==claim.id||
 owner.payload?.originalClaimReceiptId!==claim.id||
 owner.payload?.custodianReceiptId!==custodian.id||
 !isSha(custodian.payload?.evidenceSha256)||
 owner.payload?.evidenceSha256!==custodian.payload.evidenceSha256||
 body.custodianReceiptId!==custodian.id||body.ownerReceiptId!==owner.id||
 body.evidenceSha256!==custodian.payload.evidenceSha256||
 !isDate(owner.received_at)||!isDate(custodian.received_at)||
 at-Date.parse(owner.received_at)>300000||at-Date.parse(custodian.received_at)>300000||
 Date.parse(owner.received_at)<Date.parse(custodian.received_at))fail('TWO_PARTY_APPROVAL_REQUIRED');
 return {claim,custodian,owner,evidenceSha256:custodian.payload.evidenceSha256,oldLeaseToken:row.lease_token,oldLeaseUntil:row.lease_until};
}
