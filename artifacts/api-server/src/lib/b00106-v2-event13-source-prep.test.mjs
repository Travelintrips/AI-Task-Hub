import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {prepareB00106UnsignedEvent13Source as prepare}
 from './b00106-v2-event13-source-prep.mjs';
import {inspectB00106SignedCustodianEvent13Admission}
 from './b00106-v2-event13-signed-admission.mjs';
import {inspectPostnativeV2,V2_SCOPE,V2_CUSTODIAN_EVENT_ID}
 from './b00106-postnative-v2-contract.mjs';
import {b00106V2ConsentSigningBytes} from './b00106-postnative-v2-signed-consent.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,B006_RECLAIM_INSTRUCTION_SHA}
 from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_REFRESH_CUSTODIAN,
 POSTNATIVE_REFRESH_OWNER,POSTNATIVE_RUN,POSTNATIVE_IMMUTABLE}
 from './b00106-postnative-recovery.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const stamp=n=>new Date(n).toISOString(),at=Date.parse('2026-12-03T16:50:00Z');
const orig='abcdefab-1234-4000-8000-abcdefabcdef',second=id(102),third=id(103);
const sender='cst-dev-independent-source-verifier';
function legacy(){
 const row={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,
 source:'OPENCLAW',external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',
 expected_callback_id:B006_RECLAIM_CALLBACK,batch_status:'PENDING',
 bridge_status:'RUNNING',owner:'gpt02-dev',callback_id:null,
 callback_received_at:null,result_verified_at:null,evidence:[],lease_token:third,
 lease_until:stamp(at-1800000)};
 const ev=[
 {id:id(1),kind:'JOB_CREATED',sender:'OPENCLAW',event_id:'created:'+B006_RECLAIM_BRIDGE,payload:{}},
 {id:id(2),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+orig,payload:{}},
 {id:id(3),kind:'B00106_NO_EFFECT_VERIFIED',sender,event_id:'verify-original',
  payload:{originalClaimReceiptId:id(2),originalFenceSha256:sha(orig),
  instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,evidenceSha256:'a'.repeat(64)}},
 {id:id(4),kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',event_id:'owner-original',
  payload:{originalClaimReceiptId:id(2),custodianReceiptId:id(3),evidenceSha256:'a'.repeat(64)}},
 {id:id(5),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+second,
  payload:{b006NoEffectReclaim:true,originalClaimReceiptId:id(2),custodianReceiptId:id(3),
  ownerReceiptId:id(4),evidenceSha256:'a'.repeat(64)}},
 {id:id(6),kind:'B00106_NO_EFFECT_RETRY1_VERIFIED',sender,event_id:'verify-retry1',
  payload:{originalClaimReceiptId:id(2),currentClaimReceiptId:id(5),currentFenceSha256:sha(second),
  successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256,evidenceSha256:'b'.repeat(64)}},
 {id:id(7),kind:'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED',sender:'OWNER',event_id:'owner-retry1',
  payload:{currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:'b'.repeat(64)}},
 {id:id(8),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+third,
  payload:{b006NoEffectRetry1:true,currentClaimReceiptId:id(5),custodianReceiptId:id(6),
  ownerReceiptId:id(7),evidenceSha256:'b'.repeat(64),
  successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256}}
 ];
 const body={thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),
  nativeRunId:POSTNATIVE_RUN,...POSTNATIVE_IMMUTABLE,evidenceSha256:'c'.repeat(64),
  deviceObservedAt:stamp(at-30000)};
 ev.push({id:id(9),kind:POSTNATIVE_CUSTODIAN,sender,
  event_id:'b00106-postnative-verified:'+B006_RECLAIM_BRIDGE,received_at:stamp(at-25000),payload:body});
 ev.push({id:id(10),kind:POSTNATIVE_OWNER,sender:'OWNER',
  event_id:'b00106-postnative-owner-approved:'+B006_RECLAIM_BRIDGE,
  received_at:stamp(at-10000),
  payload:{thirdClaimReceiptId:id(8),custodianReceiptId:id(9),
  evidenceSha256:body.evidenceSha256,ownerId:'synthetic-old-owner'}});
 ev.push({id:id(11),kind:POSTNATIVE_REFRESH_CUSTODIAN,sender,
  event_id:'refreshed-custodian-once',received_at:stamp(at+285000),
  payload:{...POSTNATIVE_IMMUTABLE,previousCustodianReceiptId:id(9),
  previousOwnerReceiptId:id(10),thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),
  nativeRunId:POSTNATIVE_RUN,evidenceSha256:body.evidenceSha256,
  deviceObservedAt:stamp(at+280000)}});
 ev.push({id:id(12),kind:POSTNATIVE_REFRESH_OWNER,sender:'OWNER',
  event_id:'refreshed-owner-once',received_at:stamp(at+300000),
  payload:{thirdClaimReceiptId:id(8),previousOwnerReceiptId:id(10),custodianReceiptId:id(11),
   evidenceSha256:body.evidenceSha256,ownerId:'synthetic-renewed-owner'}});
 return {row,events:ev};
}
const now=Date.parse('2026-12-08T00:08:00.000Z');
const nonce=randomBytes(32).toString('base64url');
const inputs=()=>({...legacy(),nowMs:now,deviceObservedAt:stamp(now-700),nonceBase64url:nonce});
test('valid full twelve-event lineage prepares only unsigned B001-06 event13 signing preimage',()=>{
 const s=prepare(inputs());
 assert.equal(s.kind,'B00106_CUSTODIAN_EVENT13_UNSIGNED_SOURCE_ONLY');
 assert.equal(s.historicEventCount,12);
 assert.equal(s.bridgeJobId,B006_RECLAIM_BRIDGE);
 assert.equal(s.unsignedEvent.event_id,V2_CUSTODIAN_EVENT_ID);
 assert.equal(s.unsignedEvent.payload.scope,V2_SCOPE);
 assert.equal(s.unsignedEvent.payload.authProof.signature,'');
 assert.equal(s.unsignedEvent.payload.authProof.expiresAt,stamp(now+90000));
 assert.equal(s.unsignedEvent.payload.deviceObservedAt,stamp(now-700));
 assert.equal(sha(s.signingBytes),s.signingPayloadSha256);
 assert.deepEqual(s.signingBytes,b00106V2ConsentSigningBytes('custodian',s.unsignedEvent));
 assert.match(s.signingBytes.toString(),/^CST_DEV_B00106_V2_CUSTODIAN_CONSENT_V1\n/);
 assert.equal(inspectPostnativeV2({row:inputs().row,events:[...inputs().events,
 {...s.unsignedEvent,id:id(13),received_at:stamp(now)}],now}).readiness,'V2_OWNER_RECEIPT_REQUIRED');
 assert.equal(s.databaseWriterEnabled,false);
 assert.equal(s.osCustodianAuthenticated,false);
 assert.equal(s.cryptographicSignaturePresent,false);
 assert.equal(s.event13Recorded,false);
 assert.equal(s.grantsWorker,false);
 assert.equal(s.releaseDecision,'NO_GO_SIGNER_AND_DB_WRITER_REQUIRED');
});
test('unsigned candidate cannot pass the real signed-admission preflight',()=>{
 const x=inputs(),prepared=prepare(x);
 assert.throws(()=>inspectB00106SignedCustodianEvent13Admission({
  row:x.row,previousEvents:x.events,signedEvent:prepared.unsignedEvent,nowMs:x.nowMs
 }),/CANONICAL_ED25519_SIGNATURE_REQUIRED/);
});
test('independent fresh observation is mandatory; now cannot be substituted automatically',()=>{
 for(const bad of [undefined,'',stamp(now-130000),stamp(now+10000),
  '2026-12-08T00:07:59+00:00']){
  assert.throws(()=>prepare({...inputs(),deviceObservedAt:bad}),
   /FRESH_INDEPENDENT_DEVICE_OBSERVATION_REQUIRED/);
 }
});
test('nonce must have canonical 32-byte format and reject trivial zero or short values',()=>{
 for(const bad of [undefined,'foo','A'.repeat(43),'AAAA=','a'.repeat(86)]){
  assert.throws(()=>prepare({...inputs(),nonceBase64url:bad}),
   /CRYPTOGRAPHIC_256_BIT_NONCE_REQUIRED/);
 }
});
test('reject stale, changed or incomplete historic lineage before producing any bytes',()=>{
 const x=inputs();x.events[11].payload.custodianReceiptId=id(99);
 assert.throws(()=>prepare(x),/LINEAGE_CHANGED|REFRESH_CUSTODIAN_LINEAGE_CHANGED/);
 assert.throws(()=>prepare({...inputs(),events:inputs().events.slice(0,11)}),
  /EXACT_UNCLAIMED_HISTORICAL_TWELVE_REQUIRED/);
 assert.throws(()=>prepare({...inputs(),events:[...inputs().events,{id:id(13)}]}),
  /EXACT_UNCLAIMED_HISTORICAL_TWELVE_REQUIRED/);
 assert.throws(()=>prepare({...inputs(),nowMs:0}),
  /EXACT_UNCLAIMED_HISTORICAL_TWELVE_REQUIRED/);
});
test('no event13 writer, signer key, Owner or network side effects in source module',()=>{
 const src=readFileSync(new URL('./b00106-v2-event13-source-prep.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(src,/\bimport\s+pg\s+from\b|\bnew\s+pg\.Client\b/);
 assert.doesNotMatch(src,/\bINSERT\s+INTO\b|\bALTER\s+ROLE\b|\bCOMMIT\b/);
 assert.doesNotMatch(src,/from ['"]node:(fs|https|http|net|tls|child_process)['"]/);
});
