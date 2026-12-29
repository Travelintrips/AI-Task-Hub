// CST-DEV B001-06: passive, source-only diagnostic of exhausted consent.
// This function never authenticates SQL or issues an Owner/producer action.
// A trusted caller must obtain readback independently using scoped TLS/RLS.
// Even if event labels match, lineage and signatures remain UNVERIFIED here.
export const EXPIRED_B00106_EVENT_KINDS=Object.freeze([
 'JOB_CREATED','JOB_CLAIMED','B00106_NO_EFFECT_VERIFIED',
 'B00106_NO_EFFECT_OWNER_APPROVED','JOB_CLAIMED',
 'B00106_NO_EFFECT_RETRY1_VERIFIED',
 'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED','JOB_CLAIMED',
 'B00106_POSTNATIVE_BLOCKED_VERIFIED','B00106_POSTNATIVE_OWNER_APPROVED',
 'B00106_POSTNATIVE_CUSTODIAN_REFRESHED','B00106_POSTNATIVE_OWNER_REAPPROVED'
]);
const deny=reason=>{throw Error('B00106_EXPIRED_RENEWAL_READBACK_'+reason)};
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const millis=value=>typeof value==='string'?Date.parse(value):NaN;
export function inspectExpiredB00106Renewal({
 events,batchStatus,bridgeStatus,leaseUntil,resultVerifiedAt,
 callbackReceivedAt,now
}={}){
 if(!Number.isFinite(now)||!Array.isArray(events)||
    events.length!==EXPIRED_B00106_EVENT_KINDS.length)
   deny('EXACT_TWELVE_EVENTS_REQUIRED');
 if(events.some((event,index)=>!event||typeof event!=='object'||
    event.kind!==EXPIRED_B00106_EVENT_KINDS[index]||
    !uuid(event.id)))
   deny('EVENT_ORDER_OR_IDENTITY_CHANGED');
 if(new Set(events.map(e=>e.id)).size!==events.length)
   deny('DUPLICATE_EVENT_RECEIPT');
 if(events.filter(e=>e.kind==='JOB_CLAIMED').length!==3)
   deny('UNEXPECTED_FOURTH_CLAIM');
 if(events[10].sender!=='cst-dev-independent-source-verifier'||
    events[11].sender!=='OWNER')
   deny('TWO_PARTY_SOURCE_CHANGED');
 const custodianAt=millis(events[10].received_at),
   ownerAt=millis(events[11].received_at),
   leaseEnd=millis(leaseUntil);
 if(!Number.isFinite(custodianAt)||!Number.isFinite(ownerAt)||
    !Number.isFinite(leaseEnd)||custodianAt>ownerAt||
    ownerAt-custodianAt>300000||ownerAt>now+5000)
   deny('RENEWAL_TIMELINE_INVALID');
 if(batchStatus!=='PENDING'||bridgeStatus!=='RUNNING'||
    resultVerifiedAt!==null||callbackReceivedAt!==null||leaseEnd>=now)
   deny('LIVE_RESULT_LEASE_STATE_CHANGED');
 // This passive diagnostic requires the stricter 120-second independent
 // producer-reader window to have expired. It does not retroactively
 // invalidate the recorded Owner signature; only claim authority has lapsed.
 if(now-custodianAt<=120000&&now-ownerAt<=120000)
   deny('FRESH_WINDOW_REQUIRES_EXISTING_GUARDS');
 if(now-custodianAt<0||now-ownerAt<0)
   deny('FUTURE_RECEIPT');
 return Object.freeze({
  kind:'B00106_POSTNATIVE_EXPIRED_RENEWAL_MANUAL_RECONCILIATION',
  eventCount:12,historicalClaims:3,
  custodianEventPresent:true,ownerEventPresent:true,
  // Mere event labels cannot authenticate ownership, prior receipt linkage,
  // native hashes, third claim fence or the DB transport identity. In
  // particular do not treat this passive observation as renewed consent.
  ownerConsentAuthenticated:false,receiptHistoryAuthenticated:false,
  independentDbAuthenticated:false,
  releaseDecision:'NO_GO_MANUAL_RECONCILIATION_REQUIRED',
  grantsClaim:false,grantsExecution:false,grantsResult:false,
  grantsAck:false,writesPerformed:0
 });
}
