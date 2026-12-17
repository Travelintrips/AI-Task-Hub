// CST-DEV B001-06: passive structural observer for a hypothetical event 15.
// This module has no DB client, endpoint, writer, claim intent or release authority.
// It CANNOT validate signatures, trusted TLS/RLS origin or authenticated Owner consent.
import {createHash} from 'node:crypto';
import {inspectPostnativeV2,V2_SCOPE} from './b00106-postnative-v2-contract.mjs';
const deny=x=>{throw Error('B00106_V2_CLAIM_HISTORY_'+x)};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
export function inspectB00106V2FifteenthEvent({row,events,now}={}){
 if(!row||!Array.isArray(events)||events.length!==15||!Number.isFinite(now))
   deny('EXACT_FIFTEEN_REQUIRED');
 // Refuse invalid legacy lineage or fabricated 13/14 BEFORE inspecting claim 15.
 const pair=inspectPostnativeV2({row,events:events.slice(0,14),now});
 if(pair.readiness!=='V2_PAIR_STRUCTURALLY_PRESENT_NOT_AUTHENTICATED'&&
    pair.readiness!=='V2_RECEIPT_WINDOW_EXPIRED')deny('V2_PAIR_INVALID');
 const custodian=events[12],owner=events[13],claim=events[14];
 const claimAt=Date.parse(claim?.received_at);
 const custodianAt=Date.parse(custodian?.received_at);
 const ownerAt=Date.parse(owner?.received_at);
 const fence=claim?.event_id?.startsWith('claimed:')?claim.event_id.slice(8):null;
 // PostgreSQL UUID identity is case-insensitive: normalize all prior claim fences.
 const priorFences=[events[1],events[4],events[7]].map(e=>
   e?.event_id?.startsWith('claimed:')?e.event_id.slice(8):null);
 const fenceReplay=!uuid(fence)||priorFences.some(old=>
   !uuid(old)||old.toLowerCase()===fence.toLowerCase());
 if(!uuid(claim?.id)||fenceReplay||
    claim.kind!=='JOB_CLAIMED'||claim.sender!=='gpt02-dev'||
    !Number.isFinite(claimAt)||claimAt<ownerAt||claimAt<custodianAt||
    claimAt>now+5000||claimAt-custodianAt>120000||
    claimAt-ownerAt>120000||
    claim.payload?.scope!==V2_SCOPE||
    claim.payload?.b006PostNativeV2Recovery!==true||
    claim.payload?.thirdClaimReceiptId!==events[7].id||
    claim.payload?.custodianReceiptId!==custodian.id||
    claim.payload?.ownerReceiptId!==owner.id||
    claim.payload?.evidenceSha256!==custodian.payload?.evidenceSha256||
    claim.payload?.thirdFenceSha256!==sha(events[7].event_id.slice(8))||
    claim.id.toLowerCase()===custodian.id.toLowerCase()||
    claim.id.toLowerCase()===owner.id.toLowerCase()||
    events.slice(0,14).some(e=>e.id.toLowerCase()===claim.id.toLowerCase()||
      e.event_id===claim.event_id)||
    events.filter(e=>e.kind==='JOB_CLAIMED').length!==4||
    events.slice(0,14).some(e=>e.event_id===claim.event_id))
   deny('FIFTEENTH_CLAIM_LINEAGE_INVALID');
 if(row.result_verified_at!==null||row.callback_received_at!==null)
   deny('RESULT_OR_CALLBACK_ALREADY_PRESENT');
 return Object.freeze({
  kind:'B00106_POSTNATIVE_V2_FIFTEENTH_EVENT_PASSIVE_READBACK',
  eventCount:15,historicalClaims:3,observedFourthClaim:true,
  claimStructurallyPresent:true,claimAuthenticated:false,
  // The legacy 12-event helper requires the *old* lease token on row.
  // This readback therefore cannot certify a live fourth CAS/lease update.
  fourthLeaseBoundToDb:false,producerCasAuthenticated:false,
  custodianAuthenticated:false,ownerConsentAuthenticated:false,
  independentDbAuthenticated:false,independentOsAuthenticated:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_V2_FIFTEENTH_EVENT_NOT_AUTHENTICATED'
 });
}
