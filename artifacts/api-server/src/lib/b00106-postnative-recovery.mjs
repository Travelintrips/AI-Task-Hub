// CST-DEV B001-06: post-NATIVE BLOCKED recovery generation, distinct from
// the historical no-effect reclaim. Pure validation, no IO, no authority.
import {createHash} from 'node:crypto';
import {b006Admission} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,
  B006_RECLAIM_INSTRUCTION_SHA} from './b00106-noeffect-reclaim.mjs';

const fail=code=>{throw Error('B00106_POSTNATIVE_'+code)};
const sha=s=>createHash('sha256').update(s).digest('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const date=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const exact=(e,k,s)=>e?.kind===k&&e?.sender===s&&uuid(e?.id);
export const POSTNATIVE_CUSTODIAN='B00106_POSTNATIVE_BLOCKED_VERIFIED';
export const POSTNATIVE_OWNER='B00106_POSTNATIVE_OWNER_APPROVED';
export const POSTNATIVE_REFRESH_CUSTODIAN='B00106_POSTNATIVE_CUSTODIAN_REFRESHED';
export const POSTNATIVE_REFRESH_OWNER='B00106_POSTNATIVE_OWNER_REAPPROVED';
export const POSTNATIVE_RUN='3974e24f-803f-44d5-8f92-94632e1ed161';
export const POSTNATIVE_SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
export const POSTNATIVE_IMMUTABLE=Object.freeze({
  instructionSha256:'5ac89adf746c2df4f0d8030446ec9fd0f01d519e3a9bb00beca733d83fae1cdb',
  intentSha256:'facdd1a87ade3b2f108225e618e3513c0d92b19e9d33cfe164f7c57185636831',
  stdoutSha256:'f1c81ce9afca8ed9c5fa85b97a1dd70e0e8a5a2dfba0a38160054b3611f3df2a',
  captureSha256:'6402ec635ced57a001ae5c43e51ca4b64313fd0dd9062f1a7c49eb1195b85467',
  receiptSha256:'38d355134914dede39df6757bc420483548f0976fb2a9a84274e0236e1ff7814',
  originalSha256:'4e527f8436684744858c08bbac0eafcdfed20496108b87a0da0416f40edf72d1',
  qaArtifactSha256:'75f0e37892c9f893b291006f2e68aa54cd72a58867d278458fea39a9cef0de2d',
  protectedReadbackSha256:'3e3dbef2b9d7f74893e9c2647aff4b3574ae5f37b8f294840e67b36e181289d1',
  retry1JournalSha256:'39a3d06b4f3ca60e4aadfaae4c8e8623d1c24cff91b86a4b2b2d4a62e50068a1',
  postnativeJournalSha256:'dc9aae63fa228ca3d0da05c8cd34d1107466b64bcd17aad896f4598967a839f8',
});
const history=[
 ['JOB_CREATED','OPENCLAW'],
 ['JOB_CLAIMED','gpt02-dev'],
 ['B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier'],
 ['B00106_NO_EFFECT_OWNER_APPROVED','OWNER'],
 ['JOB_CLAIMED','gpt02-dev'],
 ['B00106_NO_EFFECT_RETRY1_VERIFIED','cst-dev-independent-source-verifier'],
 ['B00106_NO_EFFECT_RETRY1_OWNER_APPROVED','OWNER'],
 ['JOB_CLAIMED','gpt02-dev']
];
export function enabledPostnative(env) {
 return env?.NODE_ENV==='development'&&env?.APP_ENV==='development'&&
   env.AI_TASK_DEV_B00106_POSTNATIVE_ENABLED==='true'&&
   env.AI_TASK_DEV_B00106_SOURCE_COMMIT===POSTNATIVE_SOURCE&&!!b006Admission(env);
}
export function basePostnative(row,events,at,{allowUnexpired=false}={}) {
 if(!row||!Number.isFinite(at)||row.batch_id!==B006_RECLAIM_BATCH||
  row.job_key!=='B001-06'||row.id!==B006_RECLAIM_BRIDGE||
  row.source!=='OPENCLAW'||row.external_id!=='batch:'+B006_RECLAIM_BATCH+':job:B001-06'||
  row.expected_callback_id!==B006_RECLAIM_CALLBACK||
  row.batch_status!=='PENDING'||row.bridge_status!=='RUNNING'||row.owner!=='gpt02-dev'||
  row.callback_id!==null||row.callback_received_at!==null||row.result_verified_at!==null||
  !Array.isArray(row.evidence)||row.evidence.length!==0||
  !uuid(row.lease_token)||!date(row.lease_until)||
  (!allowUnexpired&&Date.parse(row.lease_until)>=at))
    fail('EXPIRED_THIRD_LEASE_AND_EMPTY_RESULT_REQUIRED');
 // At most ONE authenticated renewal pair and ONE fourth claim.
 // A renewed post-native run has 8 old events, 2 old approvals,
 // 2 new approvals, then one JOB_CLAIMED. No silent fifth claim.
 if(!Array.isArray(events)||events.length<8||events.length>13)
   fail('EXACT_HISTORICAL_EVENT_COUNT_REQUIRED');
 const old=events.slice(0,8);
 if(old.some((e,i)=>!exact(e,...history[i])||typeof e.event_id!=='string')||
   old[0].event_id!=='created:'+B006_RECLAIM_BRIDGE||
   !old[1].event_id.startsWith('claimed:')||
   old[2].payload?.originalClaimReceiptId!==old[1].id||
   old[2].payload?.originalFenceSha256!==sha(old[1].event_id.slice(8))||
   old[2].payload?.instructionSha256!==B006_RECLAIM_INSTRUCTION_SHA||
   old[3].payload?.originalClaimReceiptId!==old[1].id||
   old[3].payload?.custodianReceiptId!==old[2].id||
   old[3].payload?.evidenceSha256!==old[2].payload?.evidenceSha256||
   !old[4].event_id.startsWith('claimed:')||
   old[4].payload?.b006NoEffectReclaim!==true||
   old[4].payload?.originalClaimReceiptId!==old[1].id||
   old[4].payload?.custodianReceiptId!==old[2].id||
   old[4].payload?.ownerReceiptId!==old[3].id||
   old[4].payload?.evidenceSha256!==old[2].payload?.evidenceSha256||
   old[5].payload?.originalClaimReceiptId!==old[1].id||
   old[5].payload?.currentClaimReceiptId!==old[4].id||
   old[5].payload?.currentFenceSha256!==sha(old[4].event_id.slice(8))||
   old[5].payload?.successorJournalSha256!==POSTNATIVE_IMMUTABLE.retry1JournalSha256||
   old[6].payload?.currentClaimReceiptId!==old[4].id||
   old[6].payload?.custodianReceiptId!==old[5].id||
   old[6].payload?.evidenceSha256!==old[5].payload?.evidenceSha256||
   !old[7].event_id.startsWith('claimed:')||
   old[7].payload?.b006NoEffectRetry1!==true||
   old[7].payload?.currentClaimReceiptId!==old[4].id||
   old[7].payload?.custodianReceiptId!==old[5].id||
   old[7].payload?.ownerReceiptId!==old[6].id||
   old[7].payload?.evidenceSha256!==old[5].payload?.evidenceSha256||
   old[7].payload?.successorJournalSha256!==old[5].payload?.successorJournalSha256)
    fail('OLD_CLAIMS_AND_TWO_APPROVALS_CHANGED');
 const hasFourthClaim=(events.length===11&&events[10]?.kind==='JOB_CLAIMED')||
   (events.length===13&&events[12]?.kind==='JOB_CLAIMED');
 if(!hasFourthClaim&&old[7].event_id!=='claimed:'+row.lease_token)
   fail('CURRENT_FENCE_CHANGED');
 if(hasFourthClaim&&events[events.length-1].event_id!=='claimed:'+row.lease_token)
   fail('NEW_FENCE_CHANGED');
 return {first:old[1],third:old[7],oldEvents:old,
   oldFenceSha256:sha(old[7].event_id.slice(8))};
}
export function postnativeCustodianIntent(row,events,body,at) {
 const base=basePostnative(row,events,at);
 if(events.length!==8||!body||body.thirdClaimReceiptId!==base.third.id||
   body.thirdFenceSha256!==base.oldFenceSha256||
   body.nativeRunId!==POSTNATIVE_RUN||
   Object.entries(POSTNATIVE_IMMUTABLE).some(([k,v])=>body[k]!==v)||
   !hash(body.evidenceSha256)||!date(body.deviceObservedAt)||
   at-Date.parse(body.deviceObservedAt)>120000||
   Date.parse(body.deviceObservedAt)>at+5000)
    fail('FRESH_INDEPENDENT_ACTUAL_NATIVE_EVIDENCE_REQUIRED');
 return {...base,attestation:{...Object.fromEntries(Object.entries(POSTNATIVE_IMMUTABLE)),
   thirdClaimReceiptId:base.third.id,thirdFenceSha256:base.oldFenceSha256,
   nativeRunId:POSTNATIVE_RUN,evidenceSha256:body.evidenceSha256,
   deviceObservedAt:body.deviceObservedAt}};
}
export function postnativeOwnerIntent(row,events,body,at) {
 const base=basePostnative(row,events,at);
 if(events.length!==9||!body)return fail('CUSTODIAN_RECEIPT_REQUIRED');
 const c=events[8];
 if(!exact(c,POSTNATIVE_CUSTODIAN,'cst-dev-independent-source-verifier')||
    c.payload?.thirdClaimReceiptId!==base.third.id||
    c.payload?.thirdFenceSha256!==base.oldFenceSha256||
    c.payload?.nativeRunId!==POSTNATIVE_RUN||
    Object.entries(POSTNATIVE_IMMUTABLE).some(([k,v])=>c.payload?.[k]!==v)||
    !hash(c.payload?.evidenceSha256)||
    body.thirdClaimReceiptId!==base.third.id||
    body.custodianReceiptId!==c.id||
    body.evidenceSha256!==c.payload?.evidenceSha256||
    !date(c.received_at)||at-Date.parse(c.received_at)>300000||
    Date.parse(c.received_at)>at+5000)
    fail('FRESH_CUSTODIAN_RECEIPT_REQUIRED');
 return {...base,custodian:c};
}
// Verify frozen original 10-event chain WITHOUT extending its expired authority.
function originalPostnativePair(base,events){
 const custodian=events[8],owner=events[9];
 if(!exact(custodian,POSTNATIVE_CUSTODIAN,'cst-dev-independent-source-verifier')||
   !exact(owner,POSTNATIVE_OWNER,'OWNER')||
   !hash(custodian.payload?.evidenceSha256)||
   custodian.payload?.thirdClaimReceiptId!==base.third.id||
   custodian.payload?.thirdFenceSha256!==base.oldFenceSha256||
   custodian.payload?.nativeRunId!==POSTNATIVE_RUN||
   Object.entries(POSTNATIVE_IMMUTABLE).some(([k,v])=>custodian.payload?.[k]!==v)||
   owner.payload?.thirdClaimReceiptId!==base.third.id||
   owner.payload?.custodianReceiptId!==custodian.id||
   owner.payload?.evidenceSha256!==custodian.payload?.evidenceSha256||
   !date(custodian.received_at)||!date(owner.received_at)||
   Date.parse(owner.received_at)<Date.parse(custodian.received_at)||
   Date.parse(owner.received_at)-Date.parse(custodian.received_at)>300000)
   fail('ORIGINAL_TWO_PARTY_RECEIPTS_CHANGED');
 return {custodian,owner};
}

function freshReceipt(receipt,at){
 return date(receipt?.received_at)&&
   at-Date.parse(receipt.received_at)<=300000&&
   Date.parse(receipt.received_at)<=at+5000;
}

// For expired original consent, require a NEW device observation and a NEW
// authenticated custodian receipt. Never rewrite or renew old receipt timestamps.
// This function is pure: the HTTP handler owns independent custodian auth.
export function postnativeRefreshCustodianIntent(row,events,body,at){
 const base=basePostnative(row,events,at);
 if(events.length!==10||!body)fail('ORIGINAL_OWNER_RECEIPT_REQUIRED');
 const old=originalPostnativePair(base,events);
 if(freshReceipt(old.custodian,at)&&freshReceipt(old.owner,at))
   fail('FRESH_APPROVAL_ALREADY_PRESENT');
 if(body.previousCustodianReceiptId!==old.custodian.id||
   body.previousOwnerReceiptId!==old.owner.id||
   body.thirdClaimReceiptId!==base.third.id||
   body.thirdFenceSha256!==base.oldFenceSha256||
   body.nativeRunId!==POSTNATIVE_RUN||
   body.evidenceSha256!==old.custodian.payload.evidenceSha256||
   Object.entries(POSTNATIVE_IMMUTABLE).some(([k,v])=>body[k]!==v)||
   !date(body.deviceObservedAt)||
   at-Date.parse(body.deviceObservedAt)>120000||
   Date.parse(body.deviceObservedAt)>at+5000)
   fail('NEW_FRESH_INDEPENDENT_EVIDENCE_REQUIRED');
 return {...base,old,attestation:{
   ...Object.fromEntries(Object.entries(POSTNATIVE_IMMUTABLE)),
   previousCustodianReceiptId:old.custodian.id,
   previousOwnerReceiptId:old.owner.id,
   thirdClaimReceiptId:base.third.id,
   thirdFenceSha256:base.oldFenceSha256,
   nativeRunId:POSTNATIVE_RUN,
   evidenceSha256:body.evidenceSha256,
   deviceObservedAt:body.deviceObservedAt
 }};
}

function renewedCustodian(base,events){
 const old=originalPostnativePair(base,events),c=events[10];
 if(!exact(c,POSTNATIVE_REFRESH_CUSTODIAN,'cst-dev-independent-source-verifier')||
    c.payload?.previousCustodianReceiptId!==old.custodian.id||
    c.payload?.previousOwnerReceiptId!==old.owner.id||
    c.payload?.thirdClaimReceiptId!==base.third.id||
    c.payload?.thirdFenceSha256!==base.oldFenceSha256||
    c.payload?.nativeRunId!==POSTNATIVE_RUN||
    c.payload?.evidenceSha256!==old.custodian.payload.evidenceSha256||
    Object.entries(POSTNATIVE_IMMUTABLE).some(([k,v])=>c.payload?.[k]!==v)||
    !date(c.received_at)||!date(c.payload?.deviceObservedAt)||
    Date.parse(c.received_at)<Date.parse(old.owner.received_at)||
    Date.parse(c.received_at)-Date.parse(c.payload.deviceObservedAt)>120000||
    Date.parse(c.payload.deviceObservedAt)>Date.parse(c.received_at)+5000)
   fail('REFRESH_CUSTODIAN_LINEAGE_CHANGED');
 return {old,custodian:c};
}

// Only a NEW authenticated Owner session can consent to the renewed evidence.
export function postnativeRefreshOwnerIntent(row,events,body,at){
 const base=basePostnative(row,events,at);
 if(events.length!==11||events[10]?.kind!==POSTNATIVE_REFRESH_CUSTODIAN||!body)
   fail('RENEWED_CUSTODIAN_RECEIPT_REQUIRED');
 const {old,custodian}=renewedCustodian(base,events);
 if(!freshReceipt(custodian,at)||
   body.thirdClaimReceiptId!==base.third.id||
   body.previousOwnerReceiptId!==old.owner.id||
   body.custodianReceiptId!==custodian.id||
   body.evidenceSha256!==custodian.payload.evidenceSha256)
   fail('RENEWED_OWNER_RECEIPT_REQUIRED');
 return {...base,old,custodian};
}

function renewedPostnativePair(base,events){
 const {old,custodian}=renewedCustodian(base,events),owner=events[11];
 if(!exact(owner,POSTNATIVE_REFRESH_OWNER,'OWNER')||
   owner.payload?.thirdClaimReceiptId!==base.third.id||
   owner.payload?.previousOwnerReceiptId!==old.owner.id||
   owner.payload?.custodianReceiptId!==custodian.id||
   owner.payload?.evidenceSha256!==custodian.payload.evidenceSha256||
   !date(owner.received_at)||
   Date.parse(owner.received_at)<Date.parse(custodian.received_at)||
   Date.parse(owner.received_at)-Date.parse(custodian.received_at)>300000)
   fail('RENEWED_OWNER_LINEAGE_CHANGED');
 return {custodian,owner};
}

export function postnativeClaimIntent(row,events,body,at){
 const base=basePostnative(row,events,at);
 if(![10,12].includes(events.length)||body?.leaseSeconds!==900)
   fail('CLAIM_PRECONDITIONS_REQUIRED');
 const {custodian,owner}=events.length===10?
   originalPostnativePair(base,events):renewedPostnativePair(base,events);
 if(body.thirdClaimReceiptId!==base.third.id||
   body.custodianReceiptId!==custodian.id||
   body.ownerReceiptId!==owner.id||
   body.evidenceSha256!==custodian.payload.evidenceSha256||
   !freshReceipt(custodian,at)||!freshReceipt(owner,at))
   fail('NEW_TWO_PARTY_APPROVAL_REQUIRED');
 return {...base,custodian,owner,oldLeaseToken:row.lease_token};
}
export function postnativeReadiness(row,events,at){
 const last=events?.[events.length-1];
 const hasFourthClaim=(events.length===11||events.length===13)&&
   last?.kind==='JOB_CLAIMED';
 const base=basePostnative(row,events,at,{allowUnexpired:hasFourthClaim});
 if(events.length===8)return {enabled:true,readiness:'WAITING_POSTNATIVE_CUSTODIAN',bridgeJobId:row.id};
 if(events.length===9){
   const c=events[8];
   try{
     postnativeOwnerIntent(row,events,{thirdClaimReceiptId:base.third.id,
       custodianReceiptId:c.id,evidenceSha256:c.payload?.evidenceSha256},at);
   }catch{
     return {enabled:true,readiness:'POSTNATIVE_EVIDENCE_EXPIRED_OR_CHANGED',bridgeJobId:row.id};
   }
   return {enabled:true,readiness:'READY_POSTNATIVE_OWNER',bridgeJobId:row.id,
     thirdClaimReceiptId:base.third.id,custodianReceiptId:c.id,
     evidenceSha256:c.payload.evidenceSha256};
 }
 if(events.length===10){
   const {custodian,owner}=originalPostnativePair(base,events);
   if(!freshReceipt(custodian,at)||!freshReceipt(owner,at))
     return {enabled:true,readiness:'POSTNATIVE_APPROVAL_EXPIRED',bridgeJobId:row.id};
   return {enabled:true,readiness:'POSTNATIVE_OWNER_APPROVED',bridgeJobId:row.id};
 }
 if(events.length===11&&!hasFourthClaim){
   const c=events[10],old=originalPostnativePair(base,events);
   try{
     postnativeRefreshOwnerIntent(row,events,{thirdClaimReceiptId:base.third.id,
       previousOwnerReceiptId:old.owner.id,
       custodianReceiptId:c.id,evidenceSha256:c.payload?.evidenceSha256},at);
   }catch{
     // One renewal event already exists and cannot be overwritten or replayed.
     return {enabled:true,readiness:'POSTNATIVE_RENEWAL_EXHAUSTED',bridgeJobId:row.id};
   }
   return {enabled:true,readiness:'READY_POSTNATIVE_OWNER_REAPPROVAL',
     bridgeJobId:row.id,thirdClaimReceiptId:base.third.id,
     previousOwnerReceiptId:old.owner.id,custodianReceiptId:c.id,
     evidenceSha256:c.payload.evidenceSha256};
 }
 if(events.length===12){
   const {custodian,owner}=renewedPostnativePair(base,events);
   return {enabled:true,readiness:
     freshReceipt(custodian,at)&&freshReceipt(owner,at)?
       'POSTNATIVE_OWNER_REAPPROVED':'POSTNATIVE_RENEWAL_EXHAUSTED',
     bridgeJobId:row.id};
 }
 if(!hasFourthClaim)fail('UNEXPECTED_POSTNATIVE_EVENT_SEQUENCE');
 const claim=events[events.length-1];
 const pair=events.length===11?originalPostnativePair(base,events):
   renewedPostnativePair(base,events);
 if(!exact(claim,'JOB_CLAIMED','gpt02-dev')||
    claim.payload?.b006PostNativeBlockedRecovery!==true||
    claim.payload?.thirdClaimReceiptId!==base.third.id||
    claim.payload?.custodianReceiptId!==pair.custodian.id||
    claim.payload?.ownerReceiptId!==pair.owner.id||
    claim.payload?.evidenceSha256!==pair.custodian.payload.evidenceSha256)
    fail('NEW_LEASE_HISTORY_CHANGED');
 return {enabled:true,readiness:Date.parse(row.lease_until)<=at?
   'POSTNATIVE_LEASE_EXPIRED':'POSTNATIVE_LEASE_CLAIMED',bridgeJobId:row.id};
}
