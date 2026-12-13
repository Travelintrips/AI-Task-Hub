// Structural readback for the new recovery generation. Archived V2 consent
// remains historical; the new Owner confirmation has its own event kind.
// No write, signature issuance, claim authority, or ACK.
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN,POSTNATIVE_IMMUTABLE} from './b00106-postnative-recovery.mjs';
import {inspectPostnativeV2} from './b00106-postnative-v2-contract.mjs';
import {b00106V2CustodianReceiptSha256} from './b00106-postnative-v2-signed-consent.mjs';
export const RECOVERY_CONSENT_KIND='B00106_RECOVERY_OWNER_CONSENT_CONFIRMED';
export const RECOVERY_CONSENT_EVENT_ID='b00106-recovery-owner-confirmed:'+B006_RECLAIM_BRIDGE;
export const RECOVERY_SCOPE='CST-DEV-B00106-RECOVERY-V1';
export const RECOVERY_ACTION='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
const deny=x=>{throw Error('B00106_RECOVERY_CLAIM_LINEAGE_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const stamp=v=>{if(typeof v!=='string'&&!(v instanceof Date))deny('INVALID_CLOCK');const n=new Date(v);if(!Number.isFinite(n.getTime()))deny('INVALID_CLOCK');return n.toISOString()};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const bindings=['candidateSha','snapshotSha256','historicalReceiptSha256','reviewEvidenceSha256',
 'consentSha256','issueNonceSha256','confirmationRecordSha256'];
const ownerFields=['scope','action','thirdClaimReceiptId','historicalCustodianReceiptId',
 'previousLeaseUntil','confirmedAt',...bindings];
const claimFields=['scope','b006RecoveryGeneration','b006PostNativeBlockedRecovery',
 'thirdClaimReceiptId','custodianReceiptId','ownerReceiptId','originalNativeRunId',
 'evidenceSha256','protectedReadbackSha256',...bindings];
export function inspectB00106RecoveryFourthClaim({events,leaseToken}={}){
 if(!Array.isArray(events)||events.length!==15||!uuid(leaseToken))
  deny('EXACT_FIFTEEN_REQUIRED');
 const es=events.map(e=>({...e,received_at:stamp(e.received_at)}));
 if(es.some((e,i)=>!uuid(e.id)||typeof e.event_id!=='string'||!e.event_id||
  (i>0&&Date.parse(e.received_at)<Date.parse(es[i-1].received_at)))||
  new Set(es.map(e=>e.id.toLowerCase())).size!==15||new Set(es.map(e=>e.event_id)).size!==15||
  es.filter(e=>e.kind==='JOB_CLAIMED').length!==4)
  deny('EVENT_IDENTITY_OR_CHRONOLOGY');
 const third=es[7],historical=es[12],owner=es[13],claim=es[14],o=owner.payload,c=claim.payload;
 const old=third.event_id?.startsWith('claimed:')?third.event_id.slice(8):null;
 if(!uuid(old)||[1,4,7].some(i=>es[i].event_id?.toLowerCase()==='claimed:'+leaseToken.toLowerCase())||
  owner.kind!==RECOVERY_CONSENT_KIND||owner.sender!=='OWNER'||owner.event_id!==RECOVERY_CONSENT_EVENT_ID||
  !exact(o,ownerFields)||o.scope!==RECOVERY_SCOPE||o.action!==RECOVERY_ACTION||
  o.thirdClaimReceiptId!==third.id||o.historicalCustodianReceiptId!==historical.id||
  !/^[a-f0-9]{40}$/.test(o.candidateSha??'')||bindings.slice(1).some(k=>!hex(o[k])))
  deny('RECOVERY_CONFIRMATION_BINDING');
 if(o.historicalReceiptSha256!==b00106V2CustodianReceiptSha256(historical))
  deny('HISTORICAL_RECEIPT_CHANGED');
 const confirmed=Date.parse(stamp(o.confirmedAt)),recorded=Date.parse(owner.received_at),
  claimed=Date.parse(claim.received_at),historicalAt=Date.parse(historical.received_at),
  oldUntil=Date.parse(stamp(o.previousLeaseUntil));
 if(confirmed-historicalAt<=600000||oldUntil>=confirmed||recorded<confirmed||
  claimed<recorded||claimed-confirmed>120000)
  deny('FRESH_RECOVERY_CONFIRMATION_REQUIRED');
 // Reconstruct the exact preclaim state, not the current fourth lease.
 // The original 13-event snapshot must match the OTP binding.
 const preclaim={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,
  source:'OPENCLAW',external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',
  expected_callback_id:B006_RECLAIM_CALLBACK,batch_status:'PENDING',bridge_status:'RUNNING',
  owner:'gpt02-dev',callback_id:null,callback_received_at:null,result_verified_at:null,
  evidence:[],lease_token:old,lease_until:stamp(o.previousLeaseUntil)};
 const historicalCheck=inspectPostnativeV2({row:preclaim,events:es.slice(0,13),now:confirmed});
 if(historicalCheck.readiness!=='V2_RECEIPT_WINDOW_EXPIRED'||
  sha(canonicalJson({row:preclaim,events:es.slice(0,13)}))!==o.snapshotSha256)
  deny('HISTORICAL_SNAPSHOT_CHANGED');
 if(claim.kind!=='JOB_CLAIMED'||claim.sender!=='gpt02-dev'||claim.event_id!=='claimed:'+leaseToken||
  !exact(c,claimFields)||c.scope!==RECOVERY_SCOPE||c.b006RecoveryGeneration!==true||
  c.b006PostNativeBlockedRecovery!==true||c.thirdClaimReceiptId!==third.id||
  c.custodianReceiptId!==historical.id||c.ownerReceiptId!==owner.id||
  c.originalNativeRunId!==POSTNATIVE_RUN||c.evidenceSha256!==historical.payload?.evidenceSha256||
  c.protectedReadbackSha256!==POSTNATIVE_IMMUTABLE.protectedReadbackSha256||
  bindings.some(k=>c[k]!==o[k]))deny('FOURTH_CLAIM_BINDING_CHANGED');
 return Object.freeze({kind:'B00106_RECOVERY_FOURTH_CLAIM_STRUCTURAL_READBACK',
  thirdClaimReceiptId:third.id,custodianReceiptId:historical.id,ownerReceiptId:owner.id,
  claimReceiptId:claim.id,leaseFenceSha256:sha(leaseToken),candidateSha:o.candidateSha,
  snapshotSha256:o.snapshotSha256,consentSha256:o.consentSha256,
  historicalSignatureAuthenticated:false,ownerLedgerAuthenticated:false,
  grantsClaim:false,grantsExecution:false,grantsAck:false,releaseDecision:'NO_GO'});
}
