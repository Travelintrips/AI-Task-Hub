// DEV-only B001-06 bounded producer claim transport. No CLI, no stored token,
// no retries or automatic invocation. Only the authenticated API may claim.
// The caller must prove that the separate Owner+custodian receipts are fresh
// and must use a root-protected producer secret. This file does NOT mint them.
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';

const DENY=x=>{throw Error('B00106_ROOT_PRODUCER_TRANSPORT_'+x)};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH=/^[0-9a-f]{64}$/;
const API='http://127.0.0.1:18181/api/bridge/dev/batches/'+B006_RECLAIM_BATCH+'/jobs/B001-06/postnative-claim';

// Deliberately single invocation. On any uncertainty, STOP and reconcile
// independent DB receipts; a second call could spend the only remaining fence.
export async function requestFourthClaimOnce({
 producerToken,approval,fetchImpl=globalThis.fetch
}={}){
 // The producer token must be obtained from separately protected custody;
 // the API, not process uid alone, authenticates each producer request.
 if(typeof producerToken!=='string'||producerToken.length<32||
    /\s/.test(producerToken))DENY('SEALED_PRODUCER_SECRET_REQUIRED');
 if(!approval||!UUID.test(approval.thirdClaimReceiptId??'')||
   !UUID.test(approval.custodianReceiptId??'')||
   !UUID.test(approval.ownerReceiptId??'')||
   !HASH.test(approval.evidenceSha256??'')||
   approval.leaseSeconds!==900||
   Object.keys(approval).sort().join('|')!==
     ['thirdClaimReceiptId','custodianReceiptId','ownerReceiptId',
      'evidenceSha256','leaseSeconds'].sort().join('|'))
   DENY('EXACT_CURRENT_TWO_PARTY_RECEIPTS_REQUIRED');
 if(typeof fetchImpl!=='function')DENY('FETCH_REQUIRED');
 // Never permit an injected transport in the real root execution path.
 if(fetchImpl!==globalThis.fetch && process.env.NODE_TEST_CONTEXT!=='child-v8')
   DENY('NON_NATIVE_TRANSPORT_DENIED');
 let response;
 try{
   response=await fetchImpl(API,{
    method:'POST',redirect:'error',cache:'no-store',
    headers:{Authorization:'Bearer '+producerToken,
     'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify(approval),
    signal:AbortSignal.timeout(5000)
   });
 }catch{DENY('CLAIM_DELIVERY_UNCERTAIN_STOP_NO_RETRY')}
 if(response?.status!==200||!response?.ok)
   DENY('CLAIM_REFUSED_STOP_NO_RETRY');
 if(response.headers?.get('content-type')?.split(';')[0]?.trim()!=='application/json')
   DENY('UNVERIFIED_RESPONSE_TYPE');
 let raw;try{raw=await response.text()}catch{DENY('RESPONSE_UNCERTAIN_STOP_NO_RETRY')}
 if(typeof raw!=='string'||raw.length>65536||raw.length<2)
   DENY('BAD_RESPONSE_SIZE');
 let j;try{j=JSON.parse(raw)}catch{DENY('BAD_RESPONSE_JSON')}
 if(j?.accepted!==true||j?.postNative!==true||
    j?.scope!=='CST-DEV-B00106-POSTNATIVE-BLOCKED'||
    j?.task?.id!==B006_RECLAIM_BRIDGE||
    j?.thirdClaimReceiptId!==approval.thirdClaimReceiptId||
    j?.custodianReceiptId!==approval.custodianReceiptId||
    j?.ownerReceiptId!==approval.ownerReceiptId)
   DENY('CLAIM_RECEIPT_MISMATCH');
 // Lease token remains in-process, must never be printed, returned to DELL,
 // sent to model text, or placed in a public artifact.
 return canonicalBytes(j);
}
