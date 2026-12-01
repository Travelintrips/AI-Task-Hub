// Pure DEV-only Owner acceptance predicate for a previously registered bridge.
// Never creates a job, lease, callback, receipt or privilege.
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const deny=reason=>({allowed:false,reason});
export function evaluateVerifiedAutonomousBatchAcceptance(input){
 if(!input||typeof input!=='object'||input.devOnly!==true)return deny('DEV_ONLY');
 if(!UUID.test(input.batchId||'')||!/^B[0-9]{3}-[0-9]{2}$/.test(input.jobKey||''))
  return deny('INVALID_BATCH_JOB_ID');
 if(input.tenant!=='default'||input.companyId!=='default')return deny('TENANT_MISMATCH');
 if(input.batchStatus!=='PARTIAL'&&input.batchStatus!=='PASS')
  return deny('BATCH_STATUS_NOT_ELIGIBLE');
 if(!Array.isArray(input.evidence)||input.evidence.length<1||
    input.evidence.some(x=>typeof x!=='string'))return deny('AUDIT_EVIDENCE_REQUIRED');
 const b=input.bridge;
 if(!b||!UUID.test(input.bridgeJobId||'')||input.bridgeJobId!==b.id)
  return deny('BRIDGE_LINK_INVALID');
 if(b.source!=='OPENCLAW'||b.external_id!==`batch:${input.batchId}:job:${input.jobKey}`)
  return deny('BRIDGE_IDENTITY_MISMATCH');
 if(b.status!=='COMPLETED'||!b.result_verified_at||!b.callback_received_at)
  return deny('VERIFIED_RECEIVER_ACK_REQUIRED');
 if(typeof input.bridgeCallbackId!=='string'||!input.bridgeCallbackId||
    input.bridgeCallbackId!==b.callback_id)return deny('CALLBACK_ID_MISMATCH');
 const events=input.events;
 if(!events||events.resultCount!==1||events.ackCount!==1||
    events.receiverIndependent!==true)return deny('INDEPENDENT_RECEIVER_EVENTS_REQUIRED');
 return {allowed:true,reason:'ORIGINAL_BRIDGE_RESULT_AND_RECEIVER_VERIFIED'};
}
