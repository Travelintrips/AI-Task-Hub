// B001-06 CST-DEV: exactly one additional no-effect reclaim after the first
// approved reclaim expired without a worker effect. No I/O or authority here.
import {createHash} from 'node:crypto';
import {enabledB006Reclaim,B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,
  B006_RECLAIM_CALLBACK,B006_RECLAIM_INSTRUCTION_SHA} from './b00106-noeffect-reclaim.mjs';

const reject=code=>{throw Error('B00106_RECLAIM_RETRY_'+code)};
const sha=v=>createHash('sha256').update(v).digest('hex');
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const kind=(e,k,s)=>e?.kind===k&&e?.sender===s;
export const RETRY_VERIFY_KIND='B00106_NO_EFFECT_RETRY1_VERIFIED';
export const RETRY_OWNER_KIND='B00106_NO_EFFECT_RETRY1_OWNER_APPROVED';

export function enabledRetry1(env) {
  return enabledB006Reclaim(env)&&env.AI_TASK_DEV_B00106_RETRY1_ENABLED==='true';
}
export function baseRetry1(row,events,at,{allowUnexpired=false}={}) {
  if(!row||!Number.isFinite(at)||row.batch_id!==B006_RECLAIM_BATCH||
    row.job_key!=='B001-06'||row.id!==B006_RECLAIM_BRIDGE||
    row.source!=='OPENCLAW'||row.external_id!=='batch:'+B006_RECLAIM_BATCH+':job:B001-06'||
    row.expected_callback_id!==B006_RECLAIM_CALLBACK||
    row.batch_status!=='PENDING'||row.bridge_status!=='RUNNING'||row.owner!=='gpt02-dev'||
    row.callback_id!==null||row.callback_received_at!==null||row.result_verified_at!==null||
    !Array.isArray(row.evidence)||row.evidence.length!==0||
    typeof row.lease_token!=='string'||!date(row.lease_until)||
    (!allowUnexpired&&Date.parse(row.lease_until)>=at))reject('ORIGINAL_STATE_CHANGED');
  if(!Array.isArray(events)||events.length<5||events.length>8)reject('HISTORY_LENGTH');
  const [created,first,custodian,owner,current]=events;
  if(!kind(created,'JOB_CREATED','OPENCLAW')||
    !kind(first,'JOB_CLAIMED','gpt02-dev')||
    !/^claimed:[0-9a-f-]{36}$/.test(first.event_id??'')||
    !kind(custodian,'B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier')||
    custodian.payload?.originalClaimReceiptId!==first.id||
    custodian.payload?.originalFenceSha256!==sha(first.event_id.slice(8))||
    custodian.payload?.instructionSha256!==B006_RECLAIM_INSTRUCTION_SHA||
    !hash(custodian.payload?.evidenceSha256)||
    !kind(owner,'B00106_NO_EFFECT_OWNER_APPROVED','OWNER')||
    owner.payload?.originalClaimReceiptId!==first.id||
    owner.payload?.custodianReceiptId!==custodian.id||
    owner.payload?.evidenceSha256!==custodian.payload.evidenceSha256||
    !kind(current,'JOB_CLAIMED','gpt02-dev')||
    current.payload?.b006NoEffectReclaim!==true||
    current.payload?.originalClaimReceiptId!==first.id||
    current.payload?.custodianReceiptId!==custodian.id||
    current.payload?.ownerReceiptId!==owner.id||
    current.payload?.evidenceSha256!==custodian.payload.evidenceSha256)
      reject('HISTORICAL_RECEIPTS_CHANGED');
  const isReclaimed=events.length===8;
  if(!isReclaimed&&current.event_id!=='claimed:'+row.lease_token)reject('CURRENT_FENCE_CHANGED');
  if(isReclaimed&&events[7]?.event_id!=='claimed:'+row.lease_token)
    reject('FINAL_FENCE_CHANGED');
  return {first,current,originalCustodian:custodian,originalOwner:owner,
    currentFenceSha256:sha(current.event_id.slice(8))};
}
export function retry1CustodianIntent(row,events,body,at) {
  const base=baseRetry1(row,events,at);
  if(events.length!==5||!body||body.currentClaimReceiptId!==base.current.id||
    body.originalClaimReceiptId!==base.first.id||
    body.currentFenceSha256!==base.currentFenceSha256||
    body.instructionSha256!==B006_RECLAIM_INSTRUCTION_SHA||
    !hash(body.evidenceSha256)||!hash(body.successorJournalSha256)||
    !date(body.deviceObservedAt)||at-Date.parse(body.deviceObservedAt)>120000||
    Date.parse(body.deviceObservedAt)>at+5000)
      reject('CUSTODIAN_EVIDENCE');
  return {...base,evidenceSha256:body.evidenceSha256,
    successorJournalSha256:body.successorJournalSha256};
}
export function retry1OwnerIntent(row,events,body,at) {
  const base=baseRetry1(row,events,at);
  if(events.length!==6||!body)return reject('CUSTODIAN_RECEIPT_REQUIRED');
  const receipt=events[5];
  if(!kind(receipt,RETRY_VERIFY_KIND,'cst-dev-independent-source-verifier')||
    receipt.payload?.currentClaimReceiptId!==base.current.id||
    receipt.payload?.originalClaimReceiptId!==base.first.id||
    !hash(receipt.payload?.evidenceSha256)||!hash(receipt.payload?.successorJournalSha256)||
    body.currentClaimReceiptId!==base.current.id||
    body.custodianReceiptId!==receipt.id||
    body.evidenceSha256!==receipt.payload.evidenceSha256||
    !date(receipt.received_at)||at-Date.parse(receipt.received_at)>300000||
    Date.parse(receipt.received_at)>at+5000)reject('CUSTODIAN_STALE_OR_CHANGED');
  return {...base,custodian:receipt};
}
export function retry1ClaimIntent(row,events,body,at) {
  const base=baseRetry1(row,events,at);
  if(events.length!==7||!body||body.leaseSeconds!==600)return reject('CLAIM_PRECONDITIONS');
  const custodian=events[5],owner=events[6];
  if(!kind(custodian,RETRY_VERIFY_KIND,'cst-dev-independent-source-verifier')||
    !kind(owner,RETRY_OWNER_KIND,'OWNER')||
    custodian.payload?.currentClaimReceiptId!==base.current.id||
    custodian.payload?.originalClaimReceiptId!==base.first.id||
    owner.payload?.currentClaimReceiptId!==base.current.id||
    owner.payload?.custodianReceiptId!==custodian.id||
    owner.payload?.evidenceSha256!==custodian.payload.evidenceSha256||
    body.currentClaimReceiptId!==base.current.id||
    body.custodianReceiptId!==custodian.id||
    body.ownerReceiptId!==owner.id||
    body.evidenceSha256!==custodian.payload.evidenceSha256||
    !hash(body.evidenceSha256)||!date(custodian.received_at)||!date(owner.received_at)||
    at-Date.parse(custodian.received_at)>300000||
    at-Date.parse(owner.received_at)>300000||
    Date.parse(owner.received_at)<Date.parse(custodian.received_at)||
    Date.parse(owner.received_at)>at+5000)reject('FRESH_TWO_PARTY_APPROVAL_REQUIRED');
  return {...base,custodian,owner,oldLeaseToken:row.lease_token};
}
export function retry1Readiness(row,events,at) {
  const base=baseRetry1(row,events,at,{allowUnexpired:events.length===8});
  if(events.length===5)return {enabled:true,readiness:'WAITING_RETRY_CUSTODIAN',bridgeJobId:row.id};
  if(events.length===6) {
    const receipt=events[5];
    try {
      retry1OwnerIntent(row,events,{currentClaimReceiptId:base.current.id,
        custodianReceiptId:receipt.id,evidenceSha256:receipt.payload?.evidenceSha256},at);
    }catch{return {enabled:true,readiness:'RETRY_EVIDENCE_EXPIRED_OR_CHANGED',bridgeJobId:row.id}}
    return {enabled:true,readiness:'READY_RETRY_OWNER_APPROVAL',bridgeJobId:row.id,
      originalClaimReceiptId:base.first.id,currentClaimReceiptId:base.current.id,
      custodianReceiptId:receipt.id,evidenceSha256:receipt.payload.evidenceSha256};
  }
  if(events.length===7)return {enabled:true,readiness:'RETRY_OWNER_APPROVED',bridgeJobId:row.id};
  const last=events[7];
  if(!kind(last,'JOB_CLAIMED','gpt02-dev')||last.payload?.b006NoEffectRetry1!==true||
    last.payload?.currentClaimReceiptId!==base.current.id||
    last.payload?.custodianReceiptId!==events[5]?.id||
    last.payload?.ownerReceiptId!==events[6]?.id)
    reject('RETRY_HISTORY_MISMATCH');
  return {enabled:true,readiness:Date.parse(row.lease_until)<=at?
    'RETRY_LEASE_EXPIRED':'RETRY_LEASE_RECLAIMED',bridgeJobId:row.id};
}
