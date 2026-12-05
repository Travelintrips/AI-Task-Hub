// CST-DEV B001-06 v2 expiry recovery: SOURCE-ONLY structural preflight.
// No endpoint, token, DB client, signer, claim, worker, result, or ACK.
// A signed and independently authenticated v2 custodian/Owner pair MUST be
// proven by another boundary before this could ever authorize execution.
import {createHash} from 'node:crypto';
import {postnativeReadiness,POSTNATIVE_IMMUTABLE,POSTNATIVE_RUN} from
 './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const fail=code=>{throw Error('B00106_POSTNATIVE_V2_'+code)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const uuid=x=>typeof x==='string'&&
 /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const time=x=>typeof x==='string'?Date.parse(x):NaN;
export const V2_CUSTODIAN_KIND='B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED';
export const V2_OWNER_KIND='B00106_POSTNATIVE_V2_OWNER_APPROVED';
export const V2_CUSTODIAN_EVENT_ID='b00106-postnative-v2-custodian:'+B006_RECLAIM_BRIDGE;
export const V2_OWNER_EVENT_ID='b00106-postnative-v2-owner:'+B006_RECLAIM_BRIDGE;
export const V2_SCOPE='CST-DEV-B00106-POSTNATIVE-V2';
// Status-only verifier for legacy twelve-event evidence and possible
// v2 receipt candidates. Legacy checker verifies original eight event
// hashes and old two-party lineage, not merely labels.
// This never authenticates database identity, signatures or new consent.
// Does NOT accept a fifteenth claim: requires separate reviewed producer.
export function inspectPostnativeV2({row,events,now=Date.now()}={}){
 if(!Number.isFinite(now)||!row||!Array.isArray(events)||
    ![12,13,14].includes(events.length))fail('EXACT_12_13_14_ONLY');
 if(events.some(e=>!e||!uuid(e.id)||typeof e.event_id!=='string')||
    new Set(events.map(e=>e.id.toLowerCase())).size!==events.length||
    new Set(events.map(e=>e.event_id)).size!==events.length)
   fail('DUPLICATE_OR_INVALID_EVENT');
 let legacy;
 try{legacy=postnativeReadiness(row,events.slice(0,12),now)}
 catch{fail('LEGACY_TWELVE_EVENT_LINEAGE_CHANGED')}
 if(legacy?.readiness!=='POSTNATIVE_RENEWAL_EXHAUSTED'||
    legacy.bridgeJobId!==B006_RECLAIM_BRIDGE)
   fail('OLD_CONSENT_NOT_EXPIRED_OR_UNVERIFIED');
 let readiness='V2_NEW_TWO_PARTY_REVIEW_REQUIRED';
 if(events.length>=13){
   const v2=events[12],older=events[10],owner=events[11];
   const received=time(v2.received_at),observed=time(v2.payload?.deviceObservedAt);
   const third=events[7]?.event_id;
   if(v2.kind!==V2_CUSTODIAN_KIND||
      v2.sender!=='cst-dev-independent-source-verifier'||
      v2.event_id!==V2_CUSTODIAN_EVENT_ID||
      v2.payload?.scope!==V2_SCOPE||
      v2.payload?.previousCustodianReceiptId!==older.id||
      v2.payload?.previousOwnerReceiptId!==owner.id||
      v2.payload?.thirdClaimReceiptId!==events[7].id||
      !third?.startsWith('claimed:')||
      v2.payload?.thirdFenceSha256!==sha(third.slice(8))||
      v2.payload?.nativeRunId!==POSTNATIVE_RUN||
      v2.payload?.evidenceSha256!==older.payload?.evidenceSha256||
      Object.entries(POSTNATIVE_IMMUTABLE).some(([k,val])=>v2.payload?.[k]!==val)||
      !Number.isFinite(received)||!Number.isFinite(observed)||
      received<time(owner.received_at)||
      observed>received+5000||received-observed>120000)
     fail('V2_CUSTODIAN_LINEAGE_CHANGED');
   readiness=now-received<=120000&&received<=now+5000?
     'V2_OWNER_RECEIPT_REQUIRED':'V2_RECEIPT_WINDOW_EXPIRED';
   if(events.length===14){
     const renewed=events[13],ownerAt=time(renewed.received_at);
     if(renewed.kind!==V2_OWNER_KIND||renewed.sender!=='OWNER'||
        renewed.event_id!==V2_OWNER_EVENT_ID||
        renewed.payload?.scope!==V2_SCOPE||
        renewed.payload?.custodianReceiptId!==v2.id||
        renewed.payload?.previousOwnerReceiptId!==owner.id||
        renewed.payload?.thirdClaimReceiptId!==events[7].id||
        renewed.payload?.evidenceSha256!==v2.payload.evidenceSha256||
        typeof renewed.payload?.ownerId!=='string'||
        !renewed.payload.ownerId.trim()||!Number.isFinite(ownerAt)||
        ownerAt<received||ownerAt-received>300000)
       fail('V2_OWNER_LINEAGE_CHANGED');
     readiness=now-received<=120000&&now-ownerAt<=120000&&ownerAt<=now+5000?
       'V2_PAIR_STRUCTURALLY_PRESENT_NOT_AUTHENTICATED':
       'V2_RECEIPT_WINDOW_EXPIRED';
   }
 }
 return Object.freeze({
  kind:'B00106_POSTNATIVE_V2_PASSIVE_READBACK',
  readiness,priorEventCount:12,eventCount:events.length,
  legacyLineageStructurallyChecked:true,
  independentDbAuthenticated:false,custodianAuthenticated:false,
  ownerConsentAuthenticated:false,grantLease:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,
  grantsAck:false,releaseDecision:'NO_GO_V2_CUSTODY_REVIEW_REQUIRED',
  writesPerformed:0
 });
}
