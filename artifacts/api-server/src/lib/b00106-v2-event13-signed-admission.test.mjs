import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,B006_RECLAIM_INSTRUCTION_SHA} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_REFRESH_CUSTODIAN,POSTNATIVE_REFRESH_OWNER,POSTNATIVE_RUN,POSTNATIVE_SOURCE,POSTNATIVE_IMMUTABLE} from './b00106-postnative-recovery.mjs';
import {V2_CUSTODIAN_KIND,V2_CUSTODIAN_EVENT_ID,V2_SCOPE} from './b00106-postnative-v2-contract.mjs';
import {b00106V2ConsentSigningBytes} from './b00106-postnative-v2-signed-consent.mjs';
import {inspectB00106SignedCustodianEvent13Admission as inspect} from './b00106-v2-event13-signed-admission.mjs';
process.env.NODE_ENV='test';process.env.APP_ENV='development';
const sha=s=>createHash('sha256').update(s).digest('hex'),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),stamp=x=>new Date(x).toISOString();
const at=Date.parse('2026-12-03T16:50:00Z'),nowMs=at+620000;
const orig='abcdefab-1234-4000-8000-abcdefabcdef',second=id(102),third=id(103),sender='cst-dev-independent-source-verifier';
function legacy(){
 const row={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,source:'OPENCLAW',external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',expected_callback_id:B006_RECLAIM_CALLBACK,batch_status:'PENDING',bridge_status:'RUNNING',owner:'gpt02-dev',callback_id:null,callback_received_at:null,result_verified_at:null,evidence:[],lease_token:third,lease_until:stamp(at-1800000)};
 const ev=[
  {id:id(1),kind:'JOB_CREATED',sender:'OPENCLAW',event_id:'created:'+B006_RECLAIM_BRIDGE,payload:{}},
  {id:id(2),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+orig,payload:{}},
  {id:id(3),kind:'B00106_NO_EFFECT_VERIFIED',sender,event_id:'verify-original',payload:{originalClaimReceiptId:id(2),originalFenceSha256:sha(orig),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,evidenceSha256:'a'.repeat(64)}},
  {id:id(4),kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',event_id:'owner-original',payload:{originalClaimReceiptId:id(2),custodianReceiptId:id(3),evidenceSha256:'a'.repeat(64)}},
  {id:id(5),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+second,payload:{b006NoEffectReclaim:true,originalClaimReceiptId:id(2),custodianReceiptId:id(3),ownerReceiptId:id(4),evidenceSha256:'a'.repeat(64)}},
  {id:id(6),kind:'B00106_NO_EFFECT_RETRY1_VERIFIED',sender,event_id:'verify-retry1',payload:{originalClaimReceiptId:id(2),currentClaimReceiptId:id(5),currentFenceSha256:sha(second),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256,evidenceSha256:'b'.repeat(64)}},
  {id:id(7),kind:'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED',sender:'OWNER',event_id:'owner-retry1',payload:{currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:'b'.repeat(64)}},
  {id:id(8),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+third,payload:{b006NoEffectRetry1:true,currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7),evidenceSha256:'b'.repeat(64),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256}}
 ];
 const body={thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,...POSTNATIVE_IMMUTABLE,evidenceSha256:'c'.repeat(64),deviceObservedAt:stamp(at-30000)};
 ev.push({id:id(9),kind:POSTNATIVE_CUSTODIAN,sender,event_id:'b00106-postnative-verified:'+B006_RECLAIM_BRIDGE,received_at:stamp(at-25000),payload:body});
 ev.push({id:id(10),kind:POSTNATIVE_OWNER,sender:'OWNER',event_id:'b00106-postnative-owner-approved:'+B006_RECLAIM_BRIDGE,received_at:stamp(at-10000),payload:{thirdClaimReceiptId:id(8),custodianReceiptId:id(9),evidenceSha256:body.evidenceSha256,ownerId:'synthetic-old-owner'}});
 ev.push({id:id(11),kind:POSTNATIVE_REFRESH_CUSTODIAN,sender,event_id:'refreshed-custodian-once',received_at:stamp(at+285000),payload:{...POSTNATIVE_IMMUTABLE,previousCustodianReceiptId:id(9),previousOwnerReceiptId:id(10),thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,evidenceSha256:body.evidenceSha256,deviceObservedAt:stamp(at+280000)}});
 ev.push({id:id(12),kind:POSTNATIVE_REFRESH_OWNER,sender:'OWNER',event_id:'refreshed-owner-once',received_at:stamp(at+300000),payload:{thirdClaimReceiptId:id(8),previousOwnerReceiptId:id(10),custodianReceiptId:id(11),evidenceSha256:body.evidenceSha256,ownerId:'synthetic-renewed-owner'}});
 return {row,events:ev};
}
function fixture(){
 const {row,events}=legacy(),dir=mkdtempSync(join(tmpdir(),'b00106-event13-signed-preflight-'));
 const kp=generateKeyPairSync('ed25519'),owner=generateKeyPairSync('ed25519'),pins={};
 for(const [name,pair] of [['custodian',kp],['ownerIssuer',owner]]){
  writeFileSync(join(dir,name==='custodian'?'custodian-public.pem':'owner-issuer-public.pem'),pair.publicKey.export({format:'pem',type:'spki'}),{mode:0o600});
  pins[name]=sha(pair.publicKey.export({format:'der',type:'spki'}));
 }
 writeFileSync(join(dir,'manifest.json'),JSON.stringify({kind:'B00106_V2_CONSENT_TRUST_MANIFEST',version:1,environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,spkiSha256:pins}),{mode:0o600});
 const event={
  event_id:V2_CUSTODIAN_EVENT_ID,kind:V2_CUSTODIAN_KIND,sender,
  payload:{...POSTNATIVE_IMMUTABLE,scope:V2_SCOPE,
   previousCustodianReceiptId:events[10].id,previousOwnerReceiptId:events[11].id,
   thirdClaimReceiptId:events[7].id,thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,
   evidenceSha256:events[10].payload.evidenceSha256,deviceObservedAt:stamp(nowMs-35000),
   authProof:{version:1,nonce:randomBytes(32).toString('base64url'),issuedAt:stamp(nowMs-36000),
    expiresAt:stamp(nowMs+50000),signature:''}}
 };
 const resign=()=>{event.payload.authProof.signature=sign(null,b00106V2ConsentSigningBytes('custodian',event),kp.privateKey).toString('base64url');};
 resign();
 return {row,events,event,dir,resign,
  args:()=>({row,previousEvents:events,signedEvent:event,nowMs,trustRoot:dir,trustOwnerUid:0}),
  cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
function withFixture(fn){const f=fixture();try{return fn(f)}finally{f.cleanup()}}
test('pinned Ed25519 candidate and 12-event lineage pass only source preflight, never execution',()=>withFixture(f=>{
 const p=inspect(f.args());
 assert.equal(p.kind,'B00106_SIGNED_CUSTODIAN_EVENT13_SOURCE_PRECHECK_ONLY');
 assert.equal(p.previousEventCount,12);
 assert.equal(p.custodianEd25519SignatureVerified,true);
 assert.equal(p.historicalLineageChecked,true);
 assert.match(p.custodianSigningPayloadSha256,/^[a-f0-9]{64}$/);
 for(const k of ['osSignerTokenIndependentlyAuthenticated','independentDatabaseReaderAuthenticated',
  'databaseWriterPrincipalAuthenticated','actualEvent13Recorded','ownerApprovalRecorded',
  'grantsClaim','grantsWorker','grantsAck'])assert.equal(p[k],false);
 assert.equal(p.writesPerformed,0);assert.equal(p.releaseDecision,'NO_GO_OS_CUSTODY_DB_EVENT13_NOT_ATTESTED');
}));
test('forged signature and unsigned modified evidence are refused',()=>withFixture(f=>{
 const old=f.event.payload.authProof.signature;
 f.event.payload.authProof.signature='A'.repeat(86);
 assert.throws(()=>inspect(f.args()),/SIGNATURE_INVALID/);
 f.event.payload.authProof.signature=old;
 f.event.payload.evidenceSha256='f'.repeat(64);
 assert.throws(()=>inspect(f.args()),/LINEAGE_CHANGED|SIGNATURE_INVALID/);
}));
test('even a valid signature cannot replace old receipt IDs',()=>withFixture(f=>{
 f.event.payload.previousOwnerReceiptId=id(99);f.resign();
 assert.throws(()=>inspect(f.args()),/V2_CUSTODIAN_LINEAGE_CHANGED/);
}));
test('forged kind sender or event ID and additional DB receipt fields are refused',()=>withFixture(f=>{
 for(const key of ['sender','kind','event_id']){
  const value=f.event[key];f.event[key]='FORGED';
  assert.throws(()=>inspect(f.args()),/EXACT_EVENT13_SCOPE_REQUIRED/);
  f.event[key]=value;
 }
 assert.throws(()=>inspect({...f.args(),signedEvent:{...f.event,id:id(13)}}),/EXACT_EVENT13_SCOPE_REQUIRED/);
}));
test('expired future noncanonical and malformed signer proof are refused',()=>withFixture(f=>{
 const a=f.event.payload.authProof;
 for(const [key,bad] of [['issuedAt',stamp(nowMs-180000)],['issuedAt',stamp(nowMs+20000)],['expiresAt',stamp(nowMs-1)],['expiresAt',stamp(nowMs+240000)]]){
  const old=a[key];a[key]=bad;assert.throws(()=>inspect(f.args()),/FRESH_SIGNING_WINDOW_REQUIRED/);a[key]=old;
 }
 const good=a.signature;a.signature='invalid';
 assert.throws(()=>inspect(f.args()),/CANONICAL_ED25519_SIGNATURE_REQUIRED/);a.signature=good;
 a.nonce='bad';assert.throws(()=>inspect(f.args()),/PROOF_FORMAT_INVALID/);
}));
test('wrong trust root and unpinned public key are refused',()=>withFixture(f=>{
 assert.throws(()=>inspect({...f.args(),trustRoot:join(f.dir,'missing')}),/TRUST_ROOT_MISSING/);
 writeFileSync(join(f.dir,'manifest.json'),JSON.stringify({kind:'B00106_V2_CONSENT_TRUST_MANIFEST',version:1,environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,spkiSha256:{custodian:'0'.repeat(64),ownerIssuer:'1'.repeat(64)}}));
 assert.throws(()=>inspect(f.args()),/PUBLIC_PIN_MISMATCH/);
}));
test('tampered historical 12 events are refused even with real new signature',()=>withFixture(f=>{
 const old=f.events[11].payload.custodianReceiptId;
 f.events[11].payload.custodianReceiptId=id(99);
 assert.throws(()=>inspect(f.args()),/LEGACY_TWELVE_EVENT_LINEAGE_CHANGED|REFRESH_CUSTODIAN_LINEAGE_CHANGED/);
 f.events[11].payload.custodianReceiptId=old;
 assert.throws(()=>inspect({...f.args(),previousEvents:f.events.slice(0,11)}),/EXACT_TWELVE_HISTORICAL_EVENTS_REQUIRED/);
}));
