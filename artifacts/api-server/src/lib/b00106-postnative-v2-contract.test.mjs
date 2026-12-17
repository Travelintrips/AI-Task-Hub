import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,
 POSTNATIVE_REFRESH_CUSTODIAN,POSTNATIVE_REFRESH_OWNER,POSTNATIVE_RUN,
 POSTNATIVE_IMMUTABLE} from './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,
 B006_RECLAIM_INSTRUCTION_SHA} from './b00106-noeffect-reclaim.mjs';
import {inspectPostnativeV2 as inspect,V2_CUSTODIAN_KIND,V2_OWNER_KIND,
 V2_CUSTODIAN_EVENT_ID,V2_OWNER_EVENT_ID,V2_SCOPE}
 from './b00106-postnative-v2-contract.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex'),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const at=Date.parse('2026-12-03T16:50:00Z');
const orig='abcdefab-1234-4000-8000-abcdefabcdef',second='00000000-0000-4000-8000-000000000102',third='00000000-0000-4000-8000-000000000103',next='00000000-0000-4000-8000-000000000104';
const stamped=x=>new Date(x).toISOString();
function fixture(stage=8){
 const row={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,
   source:'OPENCLAW',external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',
   expected_callback_id:B006_RECLAIM_CALLBACK,batch_status:'PENDING',bridge_status:'RUNNING',
   owner:'gpt02-dev',callback_id:null,callback_received_at:null,result_verified_at:null,
   evidence:[],lease_token:third,lease_until:stamped(at-1800000)};
 const events=[
  {id:id(1),kind:'JOB_CREATED',sender:'OPENCLAW',event_id:'created:'+B006_RECLAIM_BRIDGE,payload:{}},
  {id:id(2),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+orig,payload:{}},
  {id:id(3),kind:'B00106_NO_EFFECT_VERIFIED',sender:'cst-dev-independent-source-verifier',event_id:'verify-original',payload:{
    originalClaimReceiptId:id(2),originalFenceSha256:sha(orig),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,evidenceSha256:'a'.repeat(64)}},
  {id:id(4),kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',event_id:'owner-original',payload:{
    originalClaimReceiptId:id(2),custodianReceiptId:id(3),evidenceSha256:'a'.repeat(64)}},
  {id:id(5),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+second,payload:{
    b006NoEffectReclaim:true,originalClaimReceiptId:id(2),custodianReceiptId:id(3),ownerReceiptId:id(4),evidenceSha256:'a'.repeat(64)}},
  {id:id(6),kind:'B00106_NO_EFFECT_RETRY1_VERIFIED',sender:'cst-dev-independent-source-verifier',event_id:'verify-retry1',payload:{
    originalClaimReceiptId:id(2),currentClaimReceiptId:id(5),currentFenceSha256:sha(second),
    successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256,evidenceSha256:'b'.repeat(64)}},
  {id:id(7),kind:'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED',sender:'OWNER',event_id:'owner-retry1',payload:{
    currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:'b'.repeat(64)}},
  {id:id(8),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+third,payload:{
    b006NoEffectRetry1:true,currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7),
    evidenceSha256:'b'.repeat(64),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256}}
 ];
 const body={thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,
   ...POSTNATIVE_IMMUTABLE,evidenceSha256:'c'.repeat(64),deviceObservedAt:stamped(at-30000)};
 if(stage>=9)events.push({id:id(9),kind:POSTNATIVE_CUSTODIAN,sender:'cst-dev-independent-source-verifier',
   event_id:'b00106-postnative-verified:'+B006_RECLAIM_BRIDGE,
   received_at:stamped(at-25000),payload:{...body}});
 if(stage>=10)events.push({id:id(10),kind:POSTNATIVE_OWNER,sender:'OWNER',
   event_id:'b00106-postnative-owner-approved:'+B006_RECLAIM_BRIDGE,
   received_at:stamped(at-10000),payload:{
     thirdClaimReceiptId:id(8),custodianReceiptId:id(9),evidenceSha256:body.evidenceSha256,ownerId:'google_owner'}});
 if(stage>=11){
   events.push({id:id(11),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+next,
     payload:{b006PostNativeBlockedRecovery:true,thirdClaimReceiptId:id(8),
       custodianReceiptId:id(9),ownerReceiptId:id(10),evidenceSha256:body.evidenceSha256}});
   row.lease_token=next;row.lease_until=stamped(at+900000);
 }
 return {row,events,body};
}

const renewalAt=at+310000;
function renewal(stage=10){
 const f=fixture(10);
 f.refresh={
   ...POSTNATIVE_IMMUTABLE,
   previousCustodianReceiptId:id(9),
   previousOwnerReceiptId:id(10),
   thirdClaimReceiptId:id(8),
   thirdFenceSha256:sha(third),
   nativeRunId:POSTNATIVE_RUN,
   evidenceSha256:f.body.evidenceSha256,
   deviceObservedAt:stamped(at+280000)
 };
 if(stage>=11){
   f.events.push({id:id(11),kind:POSTNATIVE_REFRESH_CUSTODIAN,
     sender:'cst-dev-independent-source-verifier',
     event_id:'refreshed-custodian-once',
     received_at:stamped(at+285000),
     payload:{...f.refresh}});
 }
 if(stage>=12){
   f.events.push({id:id(12),kind:POSTNATIVE_REFRESH_OWNER,
     sender:'OWNER',event_id:'refreshed-owner-once',
     received_at:stamped(at+300000),
     payload:{
       thirdClaimReceiptId:id(8),
       previousOwnerReceiptId:id(10),
       custodianReceiptId:id(11),
       evidenceSha256:f.body.evidenceSha256,
       ownerId:'genuine-new-owner-session'
     }});
 }
 if(stage>=13){
   f.events.push({id:id(13),kind:'JOB_CLAIMED',
     sender:'gpt02-dev',event_id:'claimed:'+next,
     received_at:stamped(at+305000),
     payload:{
       b006PostNativeBlockedRecovery:true,
       thirdClaimReceiptId:id(8),
       custodianReceiptId:id(11),
       ownerReceiptId:id(12),
       evidenceSha256:f.body.evidenceSha256
     }});
   f.row.lease_token=next;
   f.row.lease_until=stamped(at+1200000);
 }
 return f;
}
const renewalClaimBody=f=>({
  leaseSeconds:900,thirdClaimReceiptId:id(8),
  custodianReceiptId:id(11),ownerReceiptId:id(12),
  evidenceSha256:f.body.evidenceSha256
});

const v2Now=renewalAt+310000;
function v2(stage=12){
 const f=renewal(12),first12=f.events;
 if(stage>=13){
   first12.push({id:id(13),kind:V2_CUSTODIAN_KIND,
    sender:'cst-dev-independent-source-verifier',
    event_id:V2_CUSTODIAN_EVENT_ID,received_at:stamped(v2Now-30000),
    payload:{...POSTNATIVE_IMMUTABLE,scope:V2_SCOPE,
      previousCustodianReceiptId:first12[10].id,
      previousOwnerReceiptId:first12[11].id,
      thirdClaimReceiptId:first12[7].id,
      thirdFenceSha256:sha(first12[7].event_id.slice(8)),
      nativeRunId:POSTNATIVE_RUN,
      evidenceSha256:first12[10].payload.evidenceSha256,
      deviceObservedAt:stamped(v2Now-35000)}
   });
 }
 if(stage>=14){
   first12.push({id:id(14),kind:V2_OWNER_KIND,sender:'OWNER',
     event_id:V2_OWNER_EVENT_ID,received_at:stamped(v2Now-10000),
     payload:{scope:V2_SCOPE,custodianReceiptId:id(13),
       previousOwnerReceiptId:id(12),thirdClaimReceiptId:id(8),
       evidenceSha256:f.body.evidenceSha256,ownerId:'synthetic-real-session-not-authenticated'}
   });
 }
 return f;
}
test('fully checked expired legacy 12 stays NO_GO without consent grants',()=>{
 const f=v2(12),r=inspect({row:f.row,events:f.events,now:v2Now});
 assert.equal(r.readiness,'V2_NEW_TWO_PARTY_REVIEW_REQUIRED');
 assert.equal(r.legacyLineageStructurallyChecked,true);
 assert.equal(r.independentDbAuthenticated,false);
 assert.equal(r.ownerConsentAuthenticated,false);
 assert.equal(r.grantsClaim,false);
 assert.equal(r.grantsExecution,false);
 assert.equal(r.grantsAck,false);
 assert.equal(r.writesPerformed,0);
});
test('new v2 custodian may only be observed, never authorized',()=>{
 const f=v2(13),r=inspect({row:f.row,events:f.events,now:v2Now});
 assert.equal(r.readiness,'V2_OWNER_RECEIPT_REQUIRED');
 assert.equal(r.eventCount,13);
 assert.equal(r.custodianAuthenticated,false);
 assert.equal(r.grantsClaim,false);
});
test('new v2 pair remains passive and does not authenticate Owner',()=>{
 const f=v2(14),r=inspect({row:f.row,events:f.events,now:v2Now});
 assert.equal(r.readiness,'V2_PAIR_STRUCTURALLY_PRESENT_NOT_AUTHENTICATED');
 assert.equal(r.ownerConsentAuthenticated,false);
 assert.equal(r.releaseDecision,'NO_GO_V2_CUSTODY_REVIEW_REQUIRED');
 assert.equal(r.grantLease,false);
});
test('reject extra fifteenth claim and any mutable result',()=>{
 const f=v2(14);f.events.push({id:id(15),kind:'JOB_CLAIMED'});
 assert.throws(()=>inspect({row:f.row,events:f.events,now:v2Now}),/EXACT_12_13_14_ONLY/);
 const g=v2(14);g.row.result_verified_at=stamped(v2Now);
 assert.throws(()=>inspect({row:g.row,events:g.events,now:v2Now}),/LEGACY_TWELVE_EVENT_LINEAGE_CHANGED/);
});
test('reject forged old receipt linkage before examining v2',()=>{
 const f=v2(14);f.events[11].payload.custodianReceiptId=id(99);
 assert.throws(()=>inspect({row:f.row,events:f.events,now:v2Now}),/LEGACY_TWELVE_EVENT_LINEAGE_CHANGED/);
});
test('reject wrong frozen hashes, prior Owner and v2 event identity',()=>{
 const a=v2(13);a.events[12].payload.receiptSha256='e'.repeat(64);
 assert.throws(()=>inspect({row:a.row,events:a.events,now:v2Now}),/V2_CUSTODIAN_LINEAGE_CHANGED/);
 const b=v2(13);b.events[12].payload.previousOwnerReceiptId=id(99);
 assert.throws(()=>inspect({row:b.row,events:b.events,now:v2Now}),/V2_CUSTODIAN_LINEAGE_CHANGED/);
 const c=v2(13);c.events[12].event_id='forged';
 assert.throws(()=>inspect({row:c.row,events:c.events,now:v2Now}),/V2_CUSTODIAN_LINEAGE_CHANGED/);
});
test('case-folded duplicate UUID receipts cannot impersonate a second Owner',()=>{
 const f=v2(14);
 f.events[13].id=f.events[12].id.toUpperCase();
 assert.throws(()=>inspect({row:f.row,events:f.events,now:v2Now}),
  /DUPLICATE_OR_INVALID_EVENT/);
});
test('reject swapped v2 Owner, stale v2 attestations, and duplicate IDs',()=>{
 const a=v2(14);a.events[13].payload.custodianReceiptId=id(99);
 assert.throws(()=>inspect({row:a.row,events:a.events,now:v2Now}),/V2_OWNER_LINEAGE_CHANGED/);
 const b=v2(14);assert.equal(inspect({row:b.row,events:b.events,now:v2Now+160000}).readiness,'V2_RECEIPT_WINDOW_EXPIRED');
 const c=v2(14);c.events[13].id=c.events[12].id;
 assert.throws(()=>inspect({row:c.row,events:c.events,now:v2Now}),/DUPLICATE_OR_INVALID_EVENT/);
});

import {inspectB00106V2FifteenthEvent as inspect15} from './b00106-postnative-v2-claim-history.mjs';
function candidate15(){
 const f=v2(14),claimAt=stamped(v2Now-5000);
 f.events.push({id:id(15),kind:'JOB_CLAIMED',sender:'gpt02-dev',
   event_id:'claimed:00000000-0000-4000-8000-000000000105',
   received_at:claimAt,payload:{
    scope:V2_SCOPE,b006PostNativeV2Recovery:true,
    thirdClaimReceiptId:f.events[7].id,
    custodianReceiptId:f.events[12].id,
    ownerReceiptId:f.events[13].id,
    evidenceSha256:f.events[12].payload.evidenceSha256,
    thirdFenceSha256:sha(f.events[7].event_id.slice(8))}});
 return f;
}
test('v2 hypothetical fourth claim is observable but never authenticated',()=>{
 const f=candidate15(),r=inspect15({row:f.row,events:f.events,now:v2Now});
 assert.equal(r.eventCount,15);
 assert.equal(r.historicalClaims,3);
 assert.equal(r.observedFourthClaim,true);
 assert.equal(r.claimAuthenticated,false);
 assert.equal(r.ownerConsentAuthenticated,false);
 assert.equal(r.fourthLeaseBoundToDb,false);
 assert.equal(r.producerCasAuthenticated,false);
 for(const key of ['grantsClaim','grantLease','grantsExecution','grantsResult','grantsAck'])
  assert.equal(r[key],false);
 assert.equal(r.writesPerformed,0);
});
test('v2 event15 cannot reuse third claim fence or forged Owner receipt',()=>{
 const a=candidate15();a.events[14].event_id=a.events[7].event_id;
 assert.throws(()=>inspect15({row:a.row,events:a.events,now:v2Now}),/FIFTEENTH_CLAIM_LINEAGE_INVALID/);
 const b=candidate15();b.events[14].payload.ownerReceiptId=id(99);
 assert.throws(()=>inspect15({row:b.row,events:b.events,now:v2Now}),/FIFTEENTH_CLAIM_LINEAGE_INVALID/);
});
test('v2 event15 rejects duplicate UUID, extra event and premature claim',()=>{
 const a=candidate15();a.events[14].id=a.events[12].id.toUpperCase();
 assert.throws(()=>inspect15({row:a.row,events:a.events,now:v2Now}),/FIFTEENTH_CLAIM_LINEAGE_INVALID/);
 const b=candidate15();b.events.push({...b.events[14],id:id(16)});
 assert.throws(()=>inspect15({row:b.row,events:b.events,now:v2Now}),/EXACT_FIFTEEN_REQUIRED/);
 const c=candidate15();c.events[14].received_at=stamped(v2Now-45000);
 assert.throws(()=>inspect15({row:c.row,events:c.events,now:v2Now}),/FIFTEENTH_CLAIM_LINEAGE_INVALID/);
});
test('v2 event15 does not backdate an expired two-party pair',()=>{
 const f=candidate15();f.events[14].received_at=stamped(v2Now+150000);
 assert.throws(()=>inspect15({row:f.row,events:f.events,now:v2Now+160000}),/FIFTEENTH_CLAIM_LINEAGE_INVALID/);
});
test('v2 event15 refuses callback or result already recorded',()=>{
 const a=candidate15();a.row.callback_received_at=stamped(v2Now);
 assert.throws(()=>inspect15({row:a.row,events:a.events,now:v2Now}),/LEGACY_TWELVE_EVENT_LINEAGE_CHANGED/);
});

test('v2 fourth claim rejects case-folded replay of original hexadecimal fence',()=>{
 const f=candidate15();
 f.events[14].event_id='claimed:'+orig.toUpperCase();
 assert.throws(()=>inspect15({row:f.row,events:f.events,now:v2Now}),
  /FIFTEENTH_CLAIM_LINEAGE_INVALID/);
});
test('v2 fourth claim rejects case-folded replay of third hexadecimal fence',()=>{
 const f=candidate15(),thirdFence=f.events[7].event_id.slice(8);
 f.events[14].event_id='claimed:'+thirdFence.toUpperCase();
 assert.throws(()=>inspect15({row:f.row,events:f.events,now:v2Now}),
  /FIFTEENTH_CLAIM_LINEAGE_INVALID/);
});

test('v2 event15 never treats a historical lease snapshot as fourth lease proof',()=>{
 const f=candidate15(),r=inspect15({row:f.row,events:f.events,now:v2Now});
 assert.equal(f.row.lease_token,f.events[7].event_id.slice(8));
 assert.equal(r.observedFourthClaim,true);
 assert.equal(r.fourthLeaseBoundToDb,false);
 assert.equal(r.producerCasAuthenticated,false);
 assert.equal(r.grantLease,false);
});

test('v2 passive reader rejects fourth-token row as unverified DB transition',()=>{
 const f=candidate15();
 f.row.lease_token=f.events[14].event_id.slice(8);
 f.row.lease_until=stamped(v2Now+900000);
 assert.throws(()=>inspect15({row:f.row,events:f.events,now:v2Now}),
  /LEGACY_TWELVE_EVENT_LINEAGE_CHANGED/);
});
test('v2 passive reader rejects unexpired old lease even if event15 exists',()=>{
 const f=candidate15();
 f.row.lease_until=stamped(v2Now+900000);
 assert.throws(()=>inspect15({row:f.row,events:f.events,now:v2Now}),
  /LEGACY_TWELVE_EVENT_LINEAGE_CHANGED/);
});

import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,mkdirSync,chmodSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {inspectB00106V2SignedConsent as inspectSigned,
 b00106V2ConsentSigningBytes,b00106V2CustodianReceiptSha256,
 loadB00106V2ConsentTrust}
 from './b00106-postnative-v2-signed-consent.mjs';
function signedConsentFixture(){
 const dir=mkdtempSync(join(tmpdir(),'b00106-v2-consent-'));
 chmodSync(dir,0o700);
 const custodian=generateKeyPairSync('ed25519');
 const issuer=generateKeyPairSync('ed25519');
 const pins={};
 for(const [name,pair] of [['custodian',custodian],['ownerIssuer',issuer]]){
  const pem=pair.publicKey.export({format:'pem',type:'spki'});
  const file=name==='custodian'?'custodian-public.pem':'owner-issuer-public.pem';
  writeFileSync(join(dir,file),pem,{mode:0o600});
  pins[name]=sha(pair.publicKey.export({format:'der',type:'spki'}));
 }
 writeFileSync(join(dir,'manifest.json'),JSON.stringify({
  kind:'B00106_V2_CONSENT_TRUST_MANIFEST',version:1,environment:'CST-DEV',
  bridgeJobId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,
  spkiSha256:pins
 }),{mode:0o600});
 const f=v2(14),nonce='v2_owner_explicit_test_nonce_123456789';
 f.events[13].payload.ownerAuthSupabaseId='11111111-2222-4333-8444-555555555555';
 f.events[13].payload.ownerAuthVerifiedAt=v2Now-20000;
 f.events[12].payload.authProof={
  version:1,nonce,issuedAt:stamped(v2Now-36000),
  expiresAt:stamped(v2Now+50000),signature:''
 };
 f.events[13].payload.authProof={
  version:1,nonce,issuedAt:stamped(v2Now-14000),
  expiresAt:stamped(v2Now+60000),signature:''
 };
 for(const [role,index,pair] of [
  ['custodian',12,custodian],['ownerIssuer',13,issuer]]){
  // The issuer signs the exact custodian receipt AFTER it is recorded.
  if(role==='ownerIssuer')
   f.events[13].payload.custodianReceiptSha256=
    b00106V2CustodianReceiptSha256(f.events[12]);
  f.events[index].payload.authProof.signature=sign(null,
   b00106V2ConsentSigningBytes(role,f.events[index]),
   pair.privateKey).toString('base64url');
 }
 return {dir,...f,pins,issuerPrivateKey:issuer.privateKey,
  cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
function testTrust(f,fn){
 const oldNode=process.env.NODE_ENV,oldApp=process.env.APP_ENV;
 process.env.NODE_ENV='test';process.env.APP_ENV='development';
 try{return fn({row:f.row,events:f.events,now:v2Now,
  trustRoot:f.dir,trustOwnerUid:(typeof process.getuid==='function'?process.getuid():0)})}
 finally{
  if(oldNode===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=oldNode;
  if(oldApp===undefined)delete process.env.APP_ENV;
  else process.env.APP_ENV=oldApp;
  f.cleanup();
 }
}
test('separately signed v2 custodian and Owner-issuer payloads remain NO_GO',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const r=inspectSigned(args);
  assert.equal(r.signedPayloadsVerified,true);
  assert.equal(r.serverOwnedIndependentPublicPinsVerified,true);
  assert.equal(r.ownerIssuerSignedCustodianReceiptSha256,
   b00106V2CustodianReceiptSha256(f.events[12]));
  assert.equal(r.ownerSessionAuthenticated,false);
  assert.equal(r.independentDbAuthenticated,false);
  assert.equal(r.producerCasAuthenticated,false);
  assert.equal(r.grantsClaim,false);
  assert.equal(r.grantLease,false);
  assert.equal(r.writesPerformed,0);
 });
});
test('v2 signed consent rejects forged Owner identity and swapped signatures',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  f.events[13].payload.ownerId='forged-other-identity';
  assert.throws(()=>inspectSigned(args),/SIGNATURE_INVALID/);
  f.events[13].payload.ownerId='synthetic-real-session-not-authenticated';
  const original=f.events[13].payload.authProof.signature;
  f.events[13].payload.authProof.signature=f.events[12].payload.authProof.signature;
  assert.throws(()=>inspectSigned(args),/SIGNATURE_INVALID/);
  f.events[13].payload.authProof.signature=original;
 });
});
test('v2 signatures cannot cross nonce, expire or use wrong pinned fingerprints',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const owner=f.events[13].payload.authProof;
  owner.nonce='forged-different-nonce_123456789';
  assert.throws(()=>inspectSigned(args),/INDEPENDENT_PAIR_NONCE_MISMATCH/);
  owner.nonce=f.events[12].payload.authProof.nonce;
  owner.expiresAt=stamped(v2Now-500);
  assert.throws(()=>inspectSigned(args),/PROOF_EXPIRED_OR_CLOCK_INVALID/);
  owner.expiresAt=stamped(v2Now+60000);
  const manifestPath=join(f.dir,'manifest.json');
  writeFileSync(manifestPath,JSON.stringify({
   kind:'B00106_V2_CONSENT_TRUST_MANIFEST',version:1,
   environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,
   sourceCommit:POSTNATIVE_SOURCE,
   spkiSha256:{custodian:f.pins.custodian,ownerIssuer:f.pins.custodian}
  }),{mode:0o600});
  assert.throws(()=>inspectSigned(args),/MANIFEST_OR_INDEPENDENCE_INVALID/);
 });
});
test('v2 trust overrides require isolated test context',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const trust=loadB00106V2ConsentTrust({
   root:args.trustRoot,ownerUid:args.trustOwnerUid});
  assert.equal(trust.noPrivateKeys,true);
  const prev=process.env.NODE_ENV;process.env.NODE_ENV='production';
  try{
   assert.throws(()=>loadB00106V2ConsentTrust({
    root:args.trustRoot,ownerUid:args.trustOwnerUid}),
    /FIXED_ROOT_AND_OWNER_REQUIRED/);
  }finally{process.env.NODE_ENV=prev}
 });
});

test('signed Owner consent cannot predate the actual custodian receipt',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const owner=f.events[13].payload.authProof;
  owner.issuedAt=stamped(v2Now-31000);
  owner.signature=sign(null,
   b00106V2ConsentSigningBytes('ownerIssuer',f.events[13]),
   f.issuerPrivateKey).toString('base64url');
  assert.throws(()=>inspectSigned(args),
   /OWNER_APPROVAL_PRECEDES_CUSTODIAN/);
 });
});

test('tampering with custodian receipt timestamp cannot bypass signed Owner chronology',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  // A newly signed approval deliberately predates the real custodian receipt.
  const owner=f.events[13].payload.authProof;
  owner.issuedAt=stamped(v2Now-31000);
  owner.signature=sign(null,
   b00106V2ConsentSigningBytes('ownerIssuer',f.events[13]),
   f.issuerPrivateKey).toString('base64url');
  assert.throws(()=>inspectSigned(args),/OWNER_APPROVAL_PRECEDES_CUSTODIAN/);
  // Alter just the DB timestamp. Both signatures remain valid for their own
  // payloads, but the issuer's signed receipt digest must now fail closed.
  f.events[12].received_at=stamped(v2Now-32000);
  assert.throws(()=>inspectSigned(args),/CUSTODIAN_RECEIPT_DIGEST_CHANGED/);
 });
});

// New, source-only session-claims binding checks; not proof that JWT was
// independently verified by Express middleware or accepted by the database.
import {inspectB00106V2OwnerSessionClaims as sessionClaims,
 inspectB00106V2OwnerSignedPreflight as combinedPreflight}
 from './b00106-postnative-v2-owner-session.mjs';
function ownerSessionFixture(f){
 return {user:{
  id:f.events[13].payload.ownerId,email:'owner-fixture@example.invalid',
  companyId:'default',role:'super_admin',
  authSource:'supabase_google_identity',
  authSupabaseId:f.events[13].payload.ownerAuthSupabaseId,
  authVerifiedAt:f.events[13].payload.ownerAuthVerifiedAt
 },events:f.events,now:v2Now,
 env:{NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:'dev-fixture-secret-123456789012345678901234567890'}};
}
test('v2 prospective Owner session claims bind to signed issuer payload without grants',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const signed=inspectSigned(args);
  const s=sessionClaims(ownerSessionFixture(f));
  assert.equal(s.ownerJwtClaimFieldsMatched,true);
  assert.equal(s.ownerJwtSignatureVerifiedByThisModule,false);
  assert.equal(s.ownerSessionAuthenticated,false);
  assert.equal(s.ownerIssuerSignatureVerified,false);
  assert.equal(s.independentDbAuthenticated,false);
  assert.equal(s.producerCasAuthenticated,false);
  assert.equal(s.grantsClaim,false);
  assert.equal(s.grantLease,false);
  assert.equal(s.writesPerformed,0);
  assert.equal(signed.ownerIssuerSignedCustodianReceiptSha256,
   b00106V2CustodianReceiptSha256(f.events[12]));
  assert.equal(signed.grantsClaim,false);
 });
});
test('v2 Owner session fails for wrong actor and different signed Google identity',()=>{
 const f=signedConsentFixture();
 testTrust(f,()=>{
  const args=ownerSessionFixture(f);
  assert.throws(()=>sessionClaims({...args,user:{...args.user,id:'different-owner'}}),
   /OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED/);
  assert.throws(()=>sessionClaims({...args,user:{...args.user,authSupabaseId:'aaaaaaaa-2222-4333-8444-555555555555'}}),
   /OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED/);
  assert.throws(()=>sessionClaims({...args,user:{...args.user,authVerifiedAt:args.user.authVerifiedAt-1}}),
   /OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED/);
 });
});
test('v2 Owner session refuses email-only, stale login and wrong company',()=>{
 const f=signedConsentFixture();
 testTrust(f,()=>{
  const args=ownerSessionFixture(f);
  assert.throws(()=>sessionClaims({...args,user:{...args.user,authSource:'email_otp'}}),
   /RECENT_SIGNED_APP_SESSION_REQUIRED/);
  assert.throws(()=>sessionClaims({...args,user:{...args.user,authVerifiedAt:v2Now-11*60000}}),
   /RECENT_SIGNED_APP_SESSION_REQUIRED/);
  assert.throws(()=>sessionClaims({...args,user:{...args.user,role:'staff'}}),
   /RECENT_SIGNED_APP_SESSION_REQUIRED/);
  assert.throws(()=>sessionClaims({...args,user:{...args.user,companyId:'other-tenant'}}),
   /WRONG_COMPANY/);
  assert.throws(()=>sessionClaims({...args,env:{...args.env,NODE_ENV:'production'}}),
   /RECENT_SIGNED_APP_SESSION_REQUIRED/);
 });
});
test('v2 Owner session refuses mismatched receipt, nonce and expired pair',()=>{
 const f=signedConsentFixture();
 testTrust(f,()=>{
  const args=ownerSessionFixture(f);
  const o=f.events[13].payload;
  const original=o.custodianReceiptSha256;
  o.custodianReceiptSha256='0'.repeat(64);
  assert.throws(()=>sessionClaims(args),/OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED/);
  o.custodianReceiptSha256=original;
  const nonce=o.authProof.nonce;
  o.authProof.nonce='different_nonce_12345678901234567890';
  assert.throws(()=>sessionClaims(args),/OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED/);
  o.authProof.nonce=nonce;
  assert.throws(()=>sessionClaims({...args,now:v2Now+160000}),
   /OWNER_CONSENT_CHRONOLOGY_INVALID/);
 });
});
test('v2 Owner session cannot accept event 15, arbitrary proof or absent user',()=>{
 const f=signedConsentFixture();
 testTrust(f,()=>{
  const args=ownerSessionFixture(f);
  assert.throws(()=>sessionClaims({...args,events:[...args.events,{}]}),
   /EXACT_FOURTEEN_EVENTS_REQUIRED/);
  assert.throws(()=>sessionClaims({...args,user:null}),
   /RECENT_SIGNED_APP_SESSION_REQUIRED/);
  assert.throws(()=>sessionClaims({...args,env:{...args.env,SESSION_SECRET:'short'}}),
   /RECENT_SIGNED_APP_SESSION_REQUIRED/);
 });
});

test('combined signed v2 source and Owner session claims still prohibit claim',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const result=combinedPreflight({...args,...ownerSessionFixture(f)});
  assert.equal(result.signedTwoPartySourceVerified,true);
  assert.equal(result.ownerJwtClaimFieldsMatched,true);
  assert.equal(result.ownerJwtSignatureVerifiedByThisModule,false);
  assert.equal(result.ownerSessionAuthenticated,false);
  assert.equal(result.independentDbAuthenticated,false);
  assert.equal(result.producerCasAuthenticated,false);
  assert.equal(result.grantsClaim,false);
  assert.equal(result.grantsAck,false);
  assert.equal(result.writesPerformed,0);
 });
});
test('combined v2 precheck refuses substituted Owner identity or signed facts',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const session=ownerSessionFixture(f),input={...args,...session};
  const original=f.events[13].payload.ownerAuthSupabaseId;
  f.events[13].payload.ownerAuthSupabaseId='aaaaaaaa-2222-4333-8444-555555555555';
  assert.throws(()=>combinedPreflight(input),/SIGNATURE_INVALID/);
  f.events[13].payload.ownerAuthSupabaseId=original;
  assert.throws(()=>combinedPreflight({...input,user:{...input.user,id:'wrong'}}),
    /OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED/);
 });
});

import {readB00106V2OwnerSignedSnapshot as readOwnerDb}
 from './b00106-postnative-v2-owner-db-reader.mjs';
import {B00106_POSTNATIVE_READER_PRINCIPAL_SQL}
 from './b00106-postnative-reader-principal.mjs';

const readerPos=[
 'rolcanlogin','tls_active','public_usage','bridge_usage',
 'batches_select','batch_jobs_select','bridge_jobs_select','events_select',
 'batches_rls','batch_jobs_rls','bridge_jobs_rls','events_rls',
 'batches_scoped_policy','batch_jobs_scoped_policy',
 'bridge_jobs_scoped_policy','events_scoped_policy'
];
const readerNeg=[
 'rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication',
 'public_create','bridge_create','has_role_membership',
 'batches_insert','batches_update','batches_delete','batches_truncate',
 'batches_references','batches_trigger','batches_maintain',
 'batches_column_insert','batches_column_update','batches_column_references',
 'batch_jobs_insert','batch_jobs_update','batch_jobs_delete',
 'batch_jobs_truncate','batch_jobs_references','batch_jobs_trigger',
 'batch_jobs_maintain','batch_jobs_column_insert','batch_jobs_column_update',
 'batch_jobs_column_references','bridge_jobs_insert','bridge_jobs_update',
 'bridge_jobs_delete','bridge_jobs_truncate','bridge_jobs_references',
 'bridge_jobs_trigger','bridge_jobs_maintain','bridge_jobs_column_insert',
 'bridge_jobs_column_update','bridge_jobs_column_references',
 'events_insert','events_update','events_delete','events_truncate',
 'events_references','events_trigger','events_maintain',
 'events_column_insert','events_column_update','events_column_references'
];
async function dbOwnerFixture(f,patch={}){
 const queries=[];
 const role={
  current_role:'ai_task_b00106_observer_dev',
  login_role:'ai_task_b00106_observer_dev',
  transaction_read_only:'on',
  ...Object.fromEntries(readerPos.map(k=>[k,true])),
  ...Object.fromEntries(readerNeg.map(k=>[k,false])),
  ...patch.role
 };
 const client={async query(sql,params){
  queries.push({sql,params});
  if(sql==='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
   return {rowCount:null,rows:[]};
  if(sql==='COMMIT'||sql==='ROLLBACK')
   return {rowCount:null,rows:[]};
  if(sql==='SHOW transaction_isolation')
   return {rowCount:1,rows:[{transaction_isolation:patch.isolation??'repeatable read'}]};
  if(sql==='SHOW transaction_read_only')
   return {rowCount:1,rows:[{transaction_read_only:patch.transactionMode??'on'}]};
  if(sql===B00106_POSTNATIVE_READER_PRINCIPAL_SQL)
   return {rowCount:1,rows:[role]};
  if(sql.startsWith('SELECT a.id::text AS batch_id'))
   return {rowCount:patch.jobCount??1,rows:patch.jobRows??[f.row]};
  if(sql.startsWith('SELECT id::text,event_id,kind,sender,payload,received_at'))
   return {rowCount:patch.eventCount??f.events.length,
    rows:patch.eventRows??f.events};
  if(sql==='SELECT clock_timestamp() AS observed_at')
   return {rowCount:1,rows:[{observed_at:stamped(patch.dbNow??v2Now)}]};
  throw Error('UNEXPECTED_QUERY_'+sql.slice(0,30));
 }};
 return {client,queries};
}
async function withOwnerDbFixture(f,cb){
 const oldNode=process.env.NODE_ENV,oldApp=process.env.APP_ENV;
 process.env.NODE_ENV='test';process.env.APP_ENV='development';
 // Older test fixtures omitted received_at for the initial eight events.
 for(let i=0;i<8;i++)
  f.events[i].received_at=stamped(at-1800000+i*1000);
 const s=ownerSessionFixture(f);
 try{return await cb({row:f.row,events:f.events,user:s.user,
  env:s.env,trustRoot:f.dir,trustOwnerUid:(typeof process.getuid==='function'?process.getuid():0)})}
 finally{
  if(oldNode===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=oldNode;
  if(oldApp===undefined)delete process.env.APP_ENV;
  else process.env.APP_ENV=oldApp;
  f.cleanup();
 }
}
test('read-only PostgreSQL snapshot combines signed v2 source with Owner claims but NO_GO',async()=>{
 const f=signedConsentFixture();
 await withOwnerDbFixture(f,async input=>{
  const {client,queries}=await dbOwnerFixture(f);
  const proof=await readOwnerDb({client,...input});
  assert.equal(proof.kind,'B00106_V2_READ_ONLY_SIGNED_OWNER_DB_PRECHECK');
  assert.equal(proof.eventCount,14);
  assert.equal(proof.scopedDatabaseRoleChecked,true);
  assert.equal(proof.repeatableReadSnapshot,true);
  assert.equal(proof.signedOwnerSourceChecked,true);
  assert.equal(proof.ownerJwtSignatureVerifiedByThisModule,false);
  assert.equal(proof.ownerSessionAuthenticated,false);
  assert.equal(proof.independentDbAuthenticated,false);
  assert.equal(proof.producerCasAuthenticated,false);
  assert.equal(proof.grantsClaim,false);
  assert.equal(proof.grantsAck,false);
  assert.equal(proof.writesPerformed,0);
  assert.ok(queries.every(q=>q.sql.startsWith('SHOW ')||
   q.sql.startsWith('SELECT ')||q.sql.startsWith('BEGIN ')||q.sql==='COMMIT'));
  assert.equal(queries[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(queries.at(-1).sql,'COMMIT');
  assert.ok(queries.some(q=>q.params?.[0]===B006_RECLAIM_BATCH));
  assert.ok(queries.some(q=>q.params?.[0]===B006_RECLAIM_BRIDGE));
 });
});
test('read-only v2 Owner reader rejects weak isolation and read-write before any row access',async()=>{
 for(const patch of [{isolation:'read committed'},{transactionMode:'off'}]){
  const f=signedConsentFixture();
  await withOwnerDbFixture(f,async input=>{
   const {client,queries}=await dbOwnerFixture(f,patch);
   await assert.rejects(readOwnerDb({client,...input}),
    /REPEATABLE_READ_SNAPSHOT_REQUIRED|READ_ONLY_TRANSACTION_REQUIRED/);
   assert.ok(queries.every(q=>q.sql.startsWith('SHOW ')||
    q.sql.startsWith('BEGIN ')||q.sql==='ROLLBACK'));
   assert.equal(queries.at(-1).sql,'ROLLBACK');
  });
 }
});
test('read-only v2 Owner reader rejects wrong database role or absent TLS',async()=>{
 for(const role of [{current_role:'postgres'},{tls_active:false}]){
  const f=signedConsentFixture();
  await withOwnerDbFixture(f,async input=>{
   const {client,queries}=await dbOwnerFixture(f,{role});
   await assert.rejects(readOwnerDb({client,...input}),
    /B00106_POSTNATIVE_READER_PRINCIPAL_/);
   assert.ok(queries.every(q=>q.sql.startsWith('SHOW ')||
    q.sql.startsWith('BEGIN ')||q.sql==='ROLLBACK'||
    q.sql===B00106_POSTNATIVE_READER_PRINCIPAL_SQL));
   assert.equal(queries.at(-1).sql,'ROLLBACK');
  });
 }
});
test('read-only v2 Owner reader rejects 15th claim, duplicate scoped row, stale consent',async()=>{
 for(const patch of [{eventCount:15},{jobCount:2},{dbNow:v2Now+160000}]){
  const f=signedConsentFixture();
  await withOwnerDbFixture(f,async input=>{
   const {client}=await dbOwnerFixture(f,patch);
   await assert.rejects(readOwnerDb({client,...input}),
    /EXACT_NEW_TWO_PARTY_HISTORY_REQUIRED|EXACT_SCOPED_JOB_REQUIRED|FRESH_STRUCTURAL_PAIR_REQUIRED/);
  });
 }
});
test('read-only v2 Owner reader rejects substituted Google Owner account',async()=>{
 const f=signedConsentFixture();
 await withOwnerDbFixture(f,async input=>{
  const {client}=await dbOwnerFixture(f);
  await assert.rejects(readOwnerDb({client,...input,
   user:{...input.user,authSupabaseId:'aaaaaaaa-2222-4333-8444-555555555555'}}),
   /OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED/);
 });
});

test('v2 Owner reader closes its transaction with ROLLBACK after any rejected proof',async()=>{
 const f=signedConsentFixture();
 await withOwnerDbFixture(f,async input=>{
  const {client,queries}=await dbOwnerFixture(f);
  await assert.rejects(readOwnerDb({client,...input,
   user:{...input.user,id:'forged-owner'}}),
   /OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED/);
  assert.equal(queries[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(queries.at(-1).sql,'ROLLBACK');
  assert.ok(!queries.some(q=>q.sql==='COMMIT'));
 });
});

test('dormant v2 Owner nonce SQL reuses only existing single-job role and relation',()=>{
 const src=readFileSync(new URL('../../../../scripts/dev/b00106-v2-owner-issuer-dormant-nonce-rls.sql',import.meta.url),'utf8');
 assert.match(src,/cst\.b00106_v2_owner_nonce_staging/);
 assert.match(src,/DEV_SOURCE_REVIEWED_ONCE/);
 assert.match(src,/ai_task_b00106_v2_owner_issuer_dev/);
 assert.match(src,/v2_owner_nonce_intents/);
 assert.match(src,/c\.relforcerowsecurity/);
 assert.match(src,/NOT rolcanlogin/);
 assert.match(src,/NOT rolinherit/);
 assert.match(src,/NOT rolbypassrls/);
 assert.match(src,/rolconnlimit=0/);
 assert.match(src,/member='postgres'::regrole/);
 assert.match(src,/NOT inherit_option AND NOT set_option/);
 assert.match(src,/B00106_OWNER_NONCE_OTHER_SCHEMA_PRIVILEGES_FORBIDDEN/);
 assert.match(src,/B00106_OWNER_NONCE_OTHER_ROUTINE_EXECUTE_FORBIDDEN/);
 assert.equal((src.match(/CREATE POLICY /g)||[]).length,1);
 assert.match(src,/b00106_v2_owner_nonce_once_insert_dev/);
 assert.match(src,/FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev/);
 assert.match(src,/WITH CHECK \(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid\)/);
 assert.equal((src.match(/GRANT INSERT \(/g)||[]).length,1);
 assert.match(src,/GRANT INSERT \(job_id,nonce_sha256,otp_subject_sha256,\s*explicit_consent_sha256,ticket_jti_sha256\)/);
 for(const denied of [
  /ALTER ROLE\s+ai_task_b00106_v2_owner_issuer_dev\s+LOGIN/i,
  /GRANT\s+SELECT\s+ON\s+ai_task_bridge/i,
  /GRANT\s+UPDATE\s+ON\s+ai_task_bridge/i,
  /GRANT\s+DELETE\s+ON\s+ai_task_bridge/i,
  /GRANT\s+INSERT\s+ON\s+ai_task_bridge\.job_events/i,
  /GRANT\s+.+\s+TO\s+engineering_owner_otp_dev_login\s*;/i,
  /ALTER TABLE\s+ai_task_bridge\.v2_owner_nonce_intents\s+DISABLE\s+ROW\s+LEVEL\s+SECURITY/i,
 ]) assert.doesNotMatch(src,denied);
});

import {randomBytes} from 'node:crypto';
import {inspectB00106V2SignedCustodianForOwnerOtp}
 from './b00106-postnative-v2-signed-consent.mjs';
import {issueB00106V2OwnerCommandOtp,inspectB00106V2OwnerCommandOtp,
 B00106_V2_OWNER_OTP_ACTION} from './b00106-v2-owner-command-otp.mjs';

const testOtpEnv={NODE_ENV:'development',APP_ENV:'development',
 SESSION_SECRET:'synthetic-only-dev-session-secret-32-bytes'};
const testOtpSecret=randomBytes(32).toString('base64url');
const testSessionToken='test-only-signed-app-JWT-placeholder-not-actual-authentication-12345678';
function testTrustAsync(f,fn){
 const oldNode=process.env.NODE_ENV,oldApp=process.env.APP_ENV;
 process.env.NODE_ENV='test';process.env.APP_ENV='development';
 const scope={row:f.row,events:f.events.slice(0,13),now:v2Now,
  trustRoot:f.dir,trustOwnerUid:(typeof process.getuid==='function'?process.getuid():0)};
 return Promise.resolve().then(()=>fn(scope)).finally(()=>{
  if(oldNode===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=oldNode;
  if(oldApp===undefined)delete process.env.APP_ENV;
  else process.env.APP_ENV=oldApp;
  f.cleanup();
 });
}
function ticketArgs(f,input,extra={}){
 return {...input,
  user:{...ownerSessionFixture(f).user},
  sessionToken:testSessionToken,env:testOtpEnv,
  secretBase64url:testOtpSecret,nowMs:v2Now,
  // Synthetic-only stand-in, not a durable shared production limiter.
  reserveIssuePermit:async()=>({accepted:true}),
  ...extra};
}
function testMailBox(){
 let code=null,delivered=0;
 return {
  deliverOtp:async msg=>{
   delivered++;
   assert.equal(msg.to,'owner-fixture@example.invalid');
   assert.match(msg.subject,/B001-06/);
   assert.match(msg.text,/CST-DEV/);
   const m=msg.text.match(/\b\d{8}\b/);
   assert.ok(m,'eight digit OTP must be delivered to email port only');
   code=m[0];return {ok:true};
  },
  get code(){return code},
  get delivered(){return delivered}
 };
}

test('v2 Owner command OTP requires the real signed 13th custodian receipt and never grants',()=>{
 const f=signedConsentFixture();
 testTrust(f,input=>{
  const s=inspectB00106V2SignedCustodianForOwnerOtp({...input,events:f.events.slice(0,13)});
  assert.equal(s.signedCustodianSourceVerified,true);
  assert.equal(s.custodianReceiptSha256,b00106V2CustodianReceiptSha256(f.events[12]));
  assert.equal(s.custodianSignatureExpiresAt,f.events[12].payload.authProof.expiresAt);
  assert.equal(s.grantsClaim,false);
  assert.equal(s.ownerConsentRecorded,false);
  assert.equal(s.independentDbAuthenticated,false);
  assert.equal(s.writesPerformed,0);
 });
});
test('v2 signed custodian-only admission rejects 12, 14, forged or expired records',()=>{
 const f=signedConsentFixture();
 testTrust(f,input=>{
  input={...input,events:f.events.slice(0,13)};
  assert.throws(()=>inspectB00106V2SignedCustodianForOwnerOtp({
   ...input,events:input.events.slice(0,12)}),/THIRTEENTH_CUSTODIAN/);
  assert.throws(()=>inspectB00106V2SignedCustodianForOwnerOtp({
   ...input,now:v2Now+200000}),/FRESH_CUSTODIAN_STRUCTURE_REQUIRED|PROOF_EXPIRED/);
  const sig=f.events[12].payload.authProof.signature;
  f.events[12].payload.authProof.signature='A'.repeat(86);
  assert.throws(()=>inspectB00106V2SignedCustodianForOwnerOtp({
   ...input,events:f.events.slice(0,13)}),/SIGNATURE_INVALID/);
  f.events[12].payload.authProof.signature=sig;
  f.events[12].payload.evidenceSha256='d'.repeat(64);
  assert.throws(()=>inspectB00106V2SignedCustodianForOwnerOtp({
   ...input,events:f.events.slice(0,13)}),/V2_CUSTODIAN_LINEAGE_CHANGED|SIGNATURE_INVALID/);
 });
});
test('command-bound Owner OTP sends code only to email port and returns no approval',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),args=ticketArgs(f,input,{deliverOtp:box.deliverOtp});
  const issued=await issueB00106V2OwnerCommandOtp(args);
  assert.equal(box.delivered,1);
  assert.match(box.code,/^\d{8}$/);
  assert.equal(issued.kind,'B00106_V2_OWNER_COMMAND_OTP_CHALLENGE_ISSUED');
  assert.equal(issued.action,B00106_V2_OWNER_OTP_ACTION);
  assert.equal(issued.ownerOtpDelivered,true);
  assert.equal(issued.ownerSessionAuthenticatedByThisModule,false);
  assert.equal(issued.ownerIssuerSignatureCreated,false);
  assert.equal(issued.ownerApprovalRecorded,false);
  assert.equal(issued.grantsClaim,false);
  assert.equal(issued.writesPerformed,0);
  assert.ok(!JSON.stringify(issued).includes(box.code));
  assert.ok(!JSON.stringify(issued).includes('owner-fixture@example.invalid'));
  const result=inspectB00106V2OwnerCommandOtp({
   ...ticketArgs(f,input),ticket:issued.ticket,
   otp:box.code,explicitAction:B00106_V2_OWNER_OTP_ACTION
  });
  assert.equal(result.kind,'B00106_V2_OWNER_OTP_COMMAND_SOURCE_PRECHECK');
  assert.equal(result.ownerOtpCodeMatched,true);
  assert.equal(result.custodialSignatureSourceVerified,true);
  for(const name of ['nonceSha256','otpSubjectSha256',
    'explicitConsentSha256','ticketJtiSha256'])
   assert.match(result[name],/^[a-f0-9]{64}$/);
  assert.equal(result.noncePersistedOrConsumed,false);
  assert.equal(result.googleProviderAuthenticatedByThisModule,false);
  assert.equal(result.ownerApprovalRecorded,false);
  assert.equal(result.grantsClaim,false);
  assert.equal(result.grantsAck,false);
  assert.equal(result.writesPerformed,0);
 });
});
test('Owner command ticket is bound to receipt, Google app session, explicit action and OTP',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),args=ticketArgs(f,input);
  const issued=await issueB00106V2OwnerCommandOtp({...args,deliverOtp:box.deliverOtp});
  const valid={...args,ticket:issued.ticket,otp:box.code,
   explicitAction:B00106_V2_OWNER_OTP_ACTION};
  const inspectBad=change=>assert.throws(
   ()=>inspectB00106V2OwnerCommandOtp({...valid,...change}),/B00106_V2_(OWNER_COMMAND_OTP|SIGNED_CONSENT)_/);
  inspectBad({otp:'00000000'===box.code?'00000001':'00000000'});
  inspectBad({otp:'bad'});
  inspectBad({explicitAction:'APPROVED_DESIGN_ONLY'});
  inspectBad({explicitAction:'APPROVE_ALL_DEV_JOBS'});
  inspectBad({sessionToken:args.sessionToken+'-changed'});
  inspectBad({user:{...args.user,id:'other-owner'}});
  inspectBad({user:{...args.user,role:'company_admin'}});
  inspectBad({user:{...args.user,authSource:'email_otp'}});
  inspectBad({user:{...args.user,authSupabaseId:'aaaaaaaa-2222-4333-8444-555555555555'}});
  inspectBad({secretBase64url:randomBytes(32).toString('base64url')});
  inspectBad({ticket:issued.ticket.slice(0,-1)+(issued.ticket.at(-1)==='A'?'B':'A')});
  inspectBad({ticket:'APPROVED_DESIGN_ONLY'});
  inspectBad({events:input.events.slice(0,12)});
  const mutated=input.events.map(e=>({...e,payload:{...e.payload}}));
  mutated[12].received_at=new Date(Date.parse(mutated[12].received_at)-1000).toISOString();
  inspectBad({events:mutated});
 });
});
test('valid OTP ticket expires with the short custodial evidence window',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),base=ticketArgs(f,input);
  const issued=await issueB00106V2OwnerCommandOtp({...base,deliverOtp:box.deliverOtp});
  const expiry=Date.parse(issued.expiresAt);
  assert.ok(expiry>v2Now&&expiry-v2Now<=90000);
  const next={...base,nowMs:expiry,
   ticket:issued.ticket,otp:box.code,explicitAction:B00106_V2_OWNER_OTP_ACTION};
  assert.throws(()=>inspectB00106V2OwnerCommandOtp(next),
   /OTP_TICKET_EXPIRED_OR_FUTURE|FRESH_CUSTODIAN_STRUCTURE_REQUIRED|PROOF_EXPIRED/);
 });
});
test('no signed custodian, no existing dedicated email port, or failed delivery means no ticket',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),base=ticketArgs(f,input);
  await assert.rejects(issueB00106V2OwnerCommandOtp({
   ...base,events:input.events.slice(0,12),deliverOtp:box.deliverOtp}),/THIRTEENTH_CUSTODIAN/);
  assert.equal(box.delivered,0);
  await assert.rejects(issueB00106V2OwnerCommandOtp(base),/EXISTING_EMAIL_PORT_REQUIRED/);
  await assert.rejects(issueB00106V2OwnerCommandOtp({
   ...base,deliverOtp:async()=>({ok:false})}),/EMAIL_DELIVERY_NOT_CONFIRMED/);
 });
});
test('the new OTP contract does not share a purpose with DESIGN_ONLY or sign a v2 Owner event',()=>{
 const fsSource=readFileSync(new URL('./b00106-v2-owner-command-otp.mjs',import.meta.url),'utf8');
 assert.match(fsSource,/APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT/);
 assert.match(fsSource,/NO_GO_LEDGER_CAS_AND_OWNER_ISSUER_SIGNATURE_REQUIRED/);
 for(const forbidden of ['APPROVED_DESIGN_ONLY','sign(null','db.insert(', 'ALTER ROLE',
  'setTimeout(', 'grantLease:true','grantsClaim:true'])
  assert.ok(!fsSource.includes(forbidden));
});

import {inspectB00106V2OwnerCommandOtpOnce} from './b00106-v2-owner-command-otp.mjs';

test('B001-06 one-shot OTP burns first wrong attempt without creating Owner approval',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),base=ticketArgs(f,input);
  const issued=await issueB00106V2OwnerCommandOtp({...base,deliverOtp:box.deliverOtp});
  const rows=new Map();let calls=0;
  const reserveAttemptOnce=async record=>{
   calls++;
   assert.deepEqual(Object.keys(record).sort(),[
    'jobId','nonceSha256','otpSubjectSha256','explicitConsentSha256','ticketJtiSha256'].sort());
   assert.equal(record.jobId,B006_RECLAIM_BRIDGE);
   for(const [name,value] of Object.entries(record)){
    if(name!=='jobId')assert.match(value,/^[0-9a-f]{64}$/);
   }
   if(rows.has(record.jobId))return {accepted:false,rowCount:0};
   rows.set(record.jobId,record);
   return {accepted:true,rowCount:1};
  };
  const args={...base,reserveAttemptOnce,ticket:issued.ticket,
   explicitAction:B00106_V2_OWNER_OTP_ACTION};
  const wrong='00000000'===box.code?'00000001':'00000000';
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({...args,otp:wrong}),
   /OTP_INVALID_ONE_SHOT_BURNED/);
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({...args,otp:box.code}),
   /ATOMIC_ATTEMPT_NOT_UNIQUELY_RECORDED/);
  assert.equal(calls,2);
  assert.equal(rows.size,1);
  assert.equal(box.delivered,1);
 });
});
test('B001-06 concurrent correct OTP confirmation has at most one one-shot source precheck',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),base=ticketArgs(f,input);
  const issued=await issueB00106V2OwnerCommandOtp({...base,deliverOtp:box.deliverOtp});
  let occupied=false;
  const reserveAttemptOnce=async()=>{
   await Promise.resolve(); // concurrent tasks take turns at the shared test ledger
   if(occupied)return {accepted:false,rowCount:0};
   occupied=true;return {accepted:true,rowCount:1};
  };
  const args={...base,reserveAttemptOnce,ticket:issued.ticket,otp:box.code,
   explicitAction:B00106_V2_OWNER_OTP_ACTION};
  const r=await Promise.allSettled([
   inspectB00106V2OwnerCommandOtpOnce(args),
   inspectB00106V2OwnerCommandOtpOnce(args)
  ]);
  const ok=r.filter(x=>x.status==='fulfilled');
  const denied=r.filter(x=>x.status==='rejected');
  assert.equal(ok.length,1);
  assert.equal(denied.length,1);
  assert.match(String(denied[0].reason),/ATOMIC_ATTEMPT_NOT_UNIQUELY_RECORDED/);
  assert.equal(ok[0].value.otpAttemptReservationPortReported,true);
  assert.equal(ok[0].value.otpAttemptConsumptionIndependentlyVerified,false);
  assert.equal(ok[0].value.ownerApprovalRecorded,false);
  assert.equal(ok[0].value.ownerIssuerSignatureCreated,false);
  assert.equal(ok[0].value.grantsClaim,false);
  assert.equal(ok[0].value.grantsAck,false);
  assert.match(ok[0].value.releaseDecision,/^NO_GO_/);
 });
});
test('one-shot OTP refuses missing, unverified, ambiguous or throwing attempt port',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),base=ticketArgs(f,input);
  const issued=await issueB00106V2OwnerCommandOtp({...base,deliverOtp:box.deliverOtp});
  const args={...base,ticket:issued.ticket,otp:box.code,
   explicitAction:B00106_V2_OWNER_OTP_ACTION};
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce(args),
   /ATOMIC_DB_ATTEMPT_PORT_REQUIRED/);
  for(const value of [null,{},false,{accepted:true,rowCount:0},
    {accepted:true,rowCount:2},{accepted:'true',rowCount:1}]){
   await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({
    ...args,reserveAttemptOnce:async()=>value}),
    /ATOMIC_ATTEMPT_NOT_UNIQUELY_RECORDED/);
  }
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({
   ...args,reserveAttemptOnce:async()=>{throw Error('TEST_DB_ERROR')}}),
   /ATOMIC_ATTEMPT_RESERVATION_UNAVAILABLE/);
 });
});
test('invalid authentication, custodian, purpose or expired ticket never burns a one-shot attempt',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),base=ticketArgs(f,input);
  const issued=await issueB00106V2OwnerCommandOtp({...base,deliverOtp:box.deliverOtp});
  let invoked=0;
  const reserveAttemptOnce=async()=>{invoked++;return {accepted:true,rowCount:1}};
  const args={...base,ticket:issued.ticket,otp:box.code,reserveAttemptOnce,
   explicitAction:B00106_V2_OWNER_OTP_ACTION};
  for(const updates of [
   {explicitAction:'APPROVED_DESIGN_ONLY'},
   {user:{...args.user,id:'different-owner'}},
   {events:input.events.slice(0,12)},
   {ticket:issued.ticket.slice(1)},
   {nowMs:Date.parse(issued.expiresAt)}
  ]){
   await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({...args,...updates}));
  }
  assert.equal(invoked,0);
 });
});

test('OTP issuance refuses missing, rejected or failing server-only rate-limit port before email',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),base=ticketArgs(f,input,{deliverOtp:box.deliverOtp});
  await assert.rejects(issueB00106V2OwnerCommandOtp({
   ...base,reserveIssuePermit:undefined}),/DURABLE_OTP_ISSUE_RATE_LIMIT_PORT_REQUIRED/);
  await assert.rejects(issueB00106V2OwnerCommandOtp({
   ...base,reserveIssuePermit:async()=>({accepted:false})}),/OTP_ISSUE_RATE_LIMIT_NOT_RESERVED/);
  await assert.rejects(issueB00106V2OwnerCommandOtp({
   ...base,reserveIssuePermit:async()=>null}),/OTP_ISSUE_RATE_LIMIT_NOT_RESERVED/);
  await assert.rejects(issueB00106V2OwnerCommandOtp({
   ...base,reserveIssuePermit:async()=>{throw Error('test-only-storage-down')}}),
   /OTP_ISSUE_RATE_LIMIT_UNAVAILABLE/);
  assert.equal(box.delivered,0);
 });
});
test('same signed custodian Owner OTP delivery scope can be issued only once with shared rate permit',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),seen=new Set();
  const reserveIssuePermit=async fields=>{
   assert.equal(fields.jobId,B006_RECLAIM_BRIDGE);
   assert.deepEqual(Object.keys(fields).sort(),
    ['jobId','ownerIdSha256','ownerSessionSha256','reviewSha256',
     'custodianReceiptSha256','ticketIdSha256','nonceSha256','issuedAt',
     'expiresAt'].sort());
   for(const k of ['ownerIdSha256','ownerSessionSha256','reviewSha256',
    'custodianReceiptSha256','ticketIdSha256','nonceSha256'])
    assert.match(fields[k],/^[a-f0-9]{64}$/);
   assert.equal(Date.parse(fields.expiresAt)>Date.parse(fields.issuedAt),true);
   assert.equal(Date.parse(fields.expiresAt)-Date.parse(fields.issuedAt)<=90000,true);
   // Actual scoped issue ledger consumes the B001-06 job once, even if an
   // attacker requests a second ticket ID or reuses a custodian receipt.
   const unique=fields.jobId;
   if(seen.has(unique))return {accepted:false};
   seen.add(unique);return {accepted:true};
  };
  const base=ticketArgs(f,input,{reserveIssuePermit,deliverOtp:box.deliverOtp});
  const issued=await issueB00106V2OwnerCommandOtp(base);
  assert.equal(issued.ownerOtpDelivered,true);
  assert.equal(issued.issueRateLimitPortReportedAccepted,true);
  assert.equal(issued.issueRateLimitIndependentlyVerified,false);
  assert.equal(issued.ownerApprovalRecorded,false);
  assert.equal(issued.grantsClaim,false);
  await assert.rejects(issueB00106V2OwnerCommandOtp(base),
   /OTP_ISSUE_RATE_LIMIT_NOT_RESERVED/);
  assert.equal(box.delivered,1);
  assert.equal(seen.size,1);
 });
});
test('if email delivery fails, issued rate-limit reservation is not automatically released for retry',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  let issued=0,send=0;
  const reserveIssuePermit=async()=>({accepted:++issued===1});
  const deliverOtp=async()=>{send++;return {ok:false}};
  const base=ticketArgs(f,input,{reserveIssuePermit,deliverOtp});
  await assert.rejects(issueB00106V2OwnerCommandOtp(base),
   /EMAIL_DELIVERY_NOT_CONFIRMED/);
  await assert.rejects(issueB00106V2OwnerCommandOtp(base),
   /OTP_ISSUE_RATE_LIMIT_NOT_RESERVED/);
  assert.equal(issued,2);
  assert.equal(send,1);
 });
});

import {inspectB00106V2RecordedCustodianForOwnerOtp as recordedIssue,
 inspectB00106V2RecordedOwnerOtpConfirmationWindow as recordedConfirm}
 from './b00106-v2-recorded-custodian-otp-window.mjs';

test('Issue #413: recorded event13 is verified at database receipt time without renewing signer transport',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const at=Date.parse(args.events[12].received_at);
  const issue=recordedIssue({...args,events:args.events.slice(0,13),
   dbObservedAt:stamped(at+299000)});
  assert.equal(issue.receiptVerifiedAtRecordedTime,true);
  assert.equal(issue.signerSignatureExpiryExtended,false);
  assert.equal(issue.signerTransportReopened,false);
  assert.equal(issue.ownerOtpMaxAgeMs,300000);
  assert.equal(issue.ownerOtpIssued,false);
  assert.equal(issue.livePostgresReaderAuthenticatedByThisModule,false);
  assert.equal(issue.grantsClaim,false);
  assert.equal(issue.grantsWorker,false);
  assert.equal(issue.grantsAck,false);
  assert.throws(()=>recordedIssue({...args,events:args.events.slice(0,13),
   dbObservedAt:stamped(at+301000)}),/RECORDED_CUSTODIAN_ISSUE_WINDOW_EXPIRED/);
  assert.throws(()=>recordedIssue({...args,events:args.events.slice(0,13),
   dbObservedAt:stamped(at-1)}),/RECORDED_CUSTODIAN_ISSUE_WINDOW_EXPIRED/);
 });
});
test('Issue #413: owner can finish at 299 sec, but 300 sec and >300 sec are denied',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const at=Date.parse(args.events[12].received_at);
  const events=args.events.slice(0,13);
  const issue=stamped(at+299000),expires=stamped(at+599000);
  const x=recordedConfirm({...args,events,dbObservedAt:stamped(at+598000),
   ticketIssuedAt:issue,ticketExpiresAt:expires});
  assert.equal(x.ticketTimeWindowOnlyVerified,true);
  assert.equal(x.ticketMacVerified,false);
  assert.equal(x.otpCodeVerified,false);
  assert.equal(x.ownerApprovalRecorded,false);
  assert.equal(x.grantsClaim,false);
  assert.throws(()=>recordedConfirm({...args,events,
   dbObservedAt:stamped(at+599000),ticketIssuedAt:issue,ticketExpiresAt:expires}),
   /OWNER_OTP_WINDOW_EXPIRED_OR_UNBOUND/);
  assert.throws(()=>recordedConfirm({...args,events,
   dbObservedAt:stamped(at+599000),ticketIssuedAt:issue,
   ticketExpiresAt:stamped(at+600001)}),/OWNER_OTP_WINDOW_EXPIRED_OR_UNBOUND/);
  assert.throws(()=>recordedConfirm({...args,events,
   dbObservedAt:stamped(at+599000),ticketIssuedAt:stamped(at+301000),
   ticketExpiresAt:stamped(at+600000)}),/OWNER_OTP_WINDOW_EXPIRED_OR_UNBOUND/);
 });
});
test('Issue #413: forged receipt / wrong event count / invalid database time are denied',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const events=args.events.slice(0,13);
  const at=Date.parse(events[12].received_at);
  const base={...args,events,dbObservedAt:stamped(at+1000)};
  assert.throws(()=>recordedIssue({...base,events:events.slice(0,12)}),
   /EXACT_THIRTEENTH_EVENT_REQUIRED/);
  assert.throws(()=>recordedIssue({...base,dbObservedAt:'2026-12-09'}),
   /DATABASE_CLOCK_REQUIRED/);
  const changed=events.map(e=>({...e,payload:{...e.payload}}));
  changed[12].payload={...changed[12].payload,authProof:{
   ...changed[12].payload.authProof,signature:'A'.repeat(86)}};
  assert.throws(()=>recordedIssue({...base,events:changed}),
   /SIGNATURE_INVALID/);
  assert.throws(()=>recordedConfirm({...base,events:changed,
    ticketIssuedAt:stamped(at+1000),ticketExpiresAt:stamped(at+2000)}),
   /SIGNATURE_INVALID/);
 });
});

test('Issue #413: recorded V2 OTP uses five-minute ticket and separate action-ledger fields',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),issuedAt=v2Now+120000,dbIssued=stamped(issuedAt);
  let issueRows=0;
  const reserveIssuePermit=async record=>{
   issueRows++;
   assert.deepEqual(Object.keys(record).sort(),[
    'jobId','action','custodianReceiptSha256','ownerSessionSha256',
    'ticketSha256','issueNonceSha256','issuedAt','expiresAt'].sort());
   assert.equal(record.action,B00106_V2_OWNER_OTP_ACTION);
   assert.equal(record.issuedAt,dbIssued);
   assert.equal(Date.parse(record.expiresAt)-Date.parse(record.issuedAt),300000);
   return {accepted:true,rowCount:1};
  };
  const args=ticketArgs(f,input,{nowMs:issuedAt,recordedV2Ticket:true,
   recordedReceiptDbObservedAt:dbIssued,reserveIssuePermit,
   deliverOtp:box.deliverOtp});
  const issued=await issueB00106V2OwnerCommandOtp(args);
  assert.equal(issueRows,1);assert.equal(box.delivered,1);
  assert.equal(issued.ownerOtpMaxAgeMs,300000);
  assert.match(issued.ticket,/^b00106-otp-v2\./);
  assert.equal(issued.ownerApprovalRecorded,false);
  const now=issuedAt+299000;
  const checked=inspectB00106V2OwnerCommandOtp({...args,
   ticket:issued.ticket,otp:box.code,
   explicitAction:B00106_V2_OWNER_OTP_ACTION,nowMs:now,
   recordedReceiptDbObservedAt:stamped(now)});
  assert.equal(checked.ownerOtpCodeMatched,true);
  assert.equal(checked.grantsClaim,false);
  const recorded=[];
  const once=await inspectB00106V2OwnerCommandOtpOnce({...args,
   ticket:issued.ticket,otp:box.code,
   explicitAction:B00106_V2_OWNER_OTP_ACTION,nowMs:now,
   recordedReceiptDbObservedAt:stamped(now),
   reserveAttemptOnce:async rec=>{
    recorded.push(rec);return {accepted:true,rowCount:1};
   }});
  assert.equal(recorded.length,1);
  assert.deepEqual(Object.keys(recorded[0]).sort(),[
   'jobId','action','issueNonceSha256','consentSha256',
   'otpAttemptSha256','custodianReceiptSha256'].sort());
  assert.equal(once.ownerApprovalRecorded,false);
  assert.equal(once.grantsClaim,false);
  assert.equal(once.grantsAck,false);
 });
});
test('Issue #413: recorded OTP after 300sec and malformed source are rejected without attempt',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),at=v2Now+120000;
  const issued=await issueB00106V2OwnerCommandOtp(ticketArgs(f,input,{
   nowMs:at,recordedV2Ticket:true,recordedReceiptDbObservedAt:stamped(at),
   reserveIssuePermit:async()=>({accepted:true,rowCount:1}),
   deliverOtp:box.deliverOtp}));
  let called=0;
  const bad={...ticketArgs(f,input),ticket:issued.ticket,otp:box.code,
   explicitAction:B00106_V2_OWNER_OTP_ACTION,nowMs:at+300000,
   recordedReceiptDbObservedAt:stamped(at+300000),
   reserveAttemptOnce:async()=>{called++;return {accepted:true,rowCount:1}}};
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce(bad),/OTP_TICKET_EXPIRED_OR_FUTURE/);
  assert.equal(called,0);
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({...bad,
   nowMs:at+299000,recordedReceiptDbObservedAt:stamped(at+299000),
   events:input.events.slice(0,12)}),/EXACT_THIRTEENTH_EVENT_REQUIRED/);
  assert.equal(called,0);
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({...bad,
   nowMs:at+299000,recordedReceiptDbObservedAt:stamped(at-10000)}),
   /RECORDED_DB_CLOCK_NOT_BOUND_TO_SERVER/);
  assert.equal(called,0);
 });
});

test('Issue #413: first wrong recorded OTP consumes attempt and replay is denied',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),at=v2Now+120000;
  const issued=await issueB00106V2OwnerCommandOtp(ticketArgs(f,input,{
   nowMs:at,recordedV2Ticket:true,recordedReceiptDbObservedAt:stamped(at),
   reserveIssuePermit:async()=>({accepted:true,rowCount:1}),
   deliverOtp:box.deliverOtp}));
  const attempts=new Map();
  const reserveAttemptOnce=async rec=>{
   if(attempts.has(rec.jobId+'|'+rec.action))return {accepted:false,rowCount:0};
   attempts.set(rec.jobId+'|'+rec.action,rec);return {accepted:true,rowCount:1};
  };
  const confirm={...ticketArgs(f,input),ticket:issued.ticket,
   explicitAction:B00106_V2_OWNER_OTP_ACTION,nowMs:at+120000,
   recordedReceiptDbObservedAt:stamped(at+120000),reserveAttemptOnce};
  const wrong=box.code==='00000000'?'00000001':'00000000';
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({...confirm,otp:wrong}),
   /OTP_INVALID_ONE_SHOT_BURNED/);
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({...confirm,otp:box.code}),
   /ATOMIC_ATTEMPT_NOT_UNIQUELY_RECORDED/);
  assert.equal(attempts.size,1);assert.equal(box.delivered,1);
 });
});
test('Issue #413: recorded OTP refuses forged source and alternate session before issue/consumption',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const box=testMailBox(),at=v2Now+120000;
  let reservations=0;
  const args=ticketArgs(f,input,{nowMs:at,recordedV2Ticket:true,
   recordedReceiptDbObservedAt:stamped(at),
   reserveIssuePermit:async()=>{reservations++;return {accepted:true,rowCount:1}},
   deliverOtp:box.deliverOtp});
  const broken=input.events.map(e=>({...e,payload:{...e.payload}}));
  broken[12].payload.authProof={...broken[12].payload.authProof,
   signature:'A'.repeat(86)};
  await assert.rejects(issueB00106V2OwnerCommandOtp({...args,events:broken}),
   /SIGNATURE_INVALID/);
  assert.equal(reservations,0);assert.equal(box.delivered,0);
  const issued=await issueB00106V2OwnerCommandOtp(args);
  let attempts=0;
  await assert.rejects(inspectB00106V2OwnerCommandOtpOnce({
   ...args,ticket:issued.ticket,otp:box.code,
   explicitAction:B00106_V2_OWNER_OTP_ACTION,nowMs:at+120000,
   recordedReceiptDbObservedAt:stamped(at+120000),
   sessionToken:args.sessionToken+'tampered',
   reserveAttemptOnce:async()=>{attempts++;return {accepted:true,rowCount:1}}
  }),/OWNER_SESSION_TICKET_CHANGED/);
  assert.equal(attempts,0);
 });
});


import {inspectB00106ExpiredV2RecoveryCheckpoint as expiredCheckpoint}
 from './b00106-v2-recorded-custodian-otp-window.mjs';

test('expired V2 checkpoint preserves authentic event13 without creating authority',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const events=args.events.slice(0,13),observed=stamped(Date.parse(events[12].received_at)+600001);
  const input={...args,events,dbObservedAt:observed};
  const before=JSON.stringify({row:args.row,events});
  const r=expiredCheckpoint(input);
  assert.equal(r.historicalSignatureVerifiedAtReceipt,true);
  assert.equal(r.eventCount,13);assert.equal(r.historicalClaimCount,3);
  assert.match(r.snapshotSha256,/^[a-f0-9]{64}$/);
  assert.equal(r.requiresNewReviewedGeneration,true);
  assert.equal(r.requiresFreshOwnerConsent,true);
  for(const k of ['oldReceiptReusableForOtp','oldReceiptReusableForExecution',
   'databaseTransportAuthenticatedByThisModule','generationReserved','ownerApprovalRecorded',
   'ownerOtpIssued','grantsClaim','grantsLease','grantsWorker','grantsAck'])assert.equal(r[k],false,k);
  assert.equal(r.writesPerformed,0);
  assert.equal(r.releaseDecision,'NO_GO_NEW_GENERATION_AND_FRESH_CONSENT_REQUIRED');
  assert.equal(JSON.stringify({row:args.row,events}),before);
  assert.equal(expiredCheckpoint(input).snapshotSha256,r.snapshotSha256);
  assert.equal(Object.hasOwn(r,'lease_token'),false);
  assert.equal(Object.hasOwn(r,'custodianNonce'),false);
 });
});

test('expired V2 checkpoint refuses fresh window, missing/extra event, and forged historical signature',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const events=args.events.slice(0,13),at=Date.parse(events[12].received_at);
  const base={...args,events,dbObservedAt:stamped(at+600001)};
  assert.throws(()=>expiredCheckpoint({...base,dbObservedAt:stamped(at+600000)}),/EXISTING_V2_WINDOW_NOT_EXHAUSTED/);
  assert.throws(()=>expiredCheckpoint({...base,dbObservedAt:'invalid'}),/DATABASE_CLOCK_REQUIRED/);
  assert.throws(()=>expiredCheckpoint({...base,events:events.slice(0,12)}),/EXACT_THIRTEENTH_EVENT_REQUIRED/);
  assert.throws(()=>expiredCheckpoint({...base,events:args.events}),/EXACT_THIRTEENTH_EVENT_REQUIRED/);
  const forged=structuredClone(events);forged[12].payload.authProof.signature='A'.repeat(86);
  assert.throws(()=>expiredCheckpoint({...base,events:forged}),/SIGNATURE_INVALID/);
 });
});

test('expired V2 checkpoint rejects changed live lease or any result/callback state',()=>{
 const f=signedConsentFixture();
 testTrust(f,args=>{
  const events=args.events.slice(0,13),at=Date.parse(events[12].received_at);
  const base={...args,events,dbObservedAt:stamped(at+600001)};
  for(const change of [{lease_until:stamped(at+900000)}, {callback_id:'unexpected'},
   {callback_received_at:stamped(at+1000)},{result_verified_at:stamped(at+1000)},
   {batch_status:'PASS'},{bridge_status:'COMPLETED'}]){
   assert.throws(()=>expiredCheckpoint({...base,row:{...args.row,...change}}),/B00106_/);
  }
 });
});

import {issueB00106RecoveryOwnerOtp,confirmB00106RecoveryOwnerOtpOnce,
 B00106_RECOVERY_OWNER_OTP_ACTION} from './b00106-v2-owner-command-otp.mjs';

function recoveryArgs(f,input){
 const at=v2Now+700000,candidateSha='9'.repeat(40);
 const args=ticketArgs(f,input,{nowMs:at,dbObservedAt:stamped(at),
  explicitAction:B00106_RECOVERY_OWNER_OTP_ACTION,candidateSha,
  reviewEvidence:{headSha:candidateSha,ciHeadSha:candidateSha,author:'author-test',
   reviewer:'reviewer-test',reviewId:'123456',state:'APPROVED',ciConclusion:'success',
   reviewedAt:stamped(at-1000)}});
 args.user={...args.user,authVerifiedAt:at-1000};
 return args;
}
test('new recovery action issues a distinct five-minute OTP and consumes a single bound attempt',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const args=recoveryArgs(f,input),box=testMailBox();let issue,consumed;
  const issued=await issueB00106RecoveryOwnerOtp({...args,deliverOtp:box.deliverOtp,
   reserveIssuePermit:async r=>{issue=r;return {accepted:true,rowCount:1}}});
  assert.equal(box.delivered,1);assert.match(issued.ticket,/^b00106-recovery-v1\./);
  assert.equal(issued.ownerApprovalRecorded,false);assert.equal(issued.grantsClaim,false);
  assert.equal(Date.parse(issued.expiresAt)-args.nowMs,300000);
  assert.equal(issue.action,B00106_RECOVERY_OWNER_OTP_ACTION);
  assert.notEqual(issue.issueNonceSha256,sha(input.events[12].payload.authProof.nonce));
  assert.equal(issue.ticketSha256,sha(issued.ticket));
  const confirm={...args,nowMs:args.nowMs+1000,dbObservedAt:stamped(args.nowMs+1000),
   ticket:issued.ticket,otp:box.code,reserveAttemptOnce:async r=>{
    if(consumed)return {accepted:false,rowCount:0};
    consumed=r;return {accepted:true,rowCount:1};
   }};
  const result=await confirmB00106RecoveryOwnerOtpOnce(confirm);
  assert.equal(result.ownerOtpCodeMatched,true);
  assert.equal(result.ownerApprovalRecorded,false);assert.equal(result.grantsExecution,false);
  assert.equal(result.ledgerIndependentlyVerified,false);
  for(const k of ['action','ticketSha256','issueNonceSha256','candidateSha',
   'historicalReceiptSha256','snapshotSha256','reviewEvidenceSha256'])
   assert.equal(consumed[k],issue[k]);
  await assert.rejects(confirmB00106RecoveryOwnerOtpOnce(confirm),/RECOVERY_ATTEMPT_NOT_UNIQUELY_RESERVED/);
 });
});
test('recovery issuance refuses missing or same-author review, changed SHA, and old action before sending email',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const args=recoveryArgs(f,input),box=testMailBox();let reservations=0;
  const base={...args,deliverOtp:box.deliverOtp,
   reserveIssuePermit:async()=>{reservations++;return {accepted:true,rowCount:1}}};
  for(const override of [{reviewEvidence:null},{reviewEvidence:{...args.reviewEvidence,reviewer:args.reviewEvidence.author}},
   {reviewEvidence:{...args.reviewEvidence,ciHeadSha:'8'.repeat(40)}},
   {explicitAction:B00106_V2_OWNER_OTP_ACTION},{dbObservedAt:stamped(args.nowMs-10000)}]){
   await assert.rejects(issueB00106RecoveryOwnerOtp({...base,...override}),/B00106_/);
  }
  assert.equal(reservations,0);assert.equal(box.delivered,0);
 });
});
test('recovery confirmation rejects tampered ticket, changed review or session and expiry before charging attempt',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const args=recoveryArgs(f,input),box=testMailBox();
  const issued=await issueB00106RecoveryOwnerOtp({...args,deliverOtp:box.deliverOtp,
   reserveIssuePermit:async()=>({accepted:true,rowCount:1})});
  let attempts=0;
  const base={...args,ticket:issued.ticket,otp:box.code,
   reserveAttemptOnce:async()=>{attempts++;return {accepted:true,rowCount:1}}};
  const changed=structuredClone(args.events);changed[12].payload.authProof.signature='A'.repeat(86);
  for(const override of [{ticket:issued.ticket.replace(/.$/,'!')},{sessionToken:testSessionToken+'changed'},
   {reviewEvidence:{...args.reviewEvidence,reviewId:'999'}},{events:changed},
   {nowMs:args.nowMs+300000,dbObservedAt:stamped(args.nowMs+300000)}]){
   await assert.rejects(confirmB00106RecoveryOwnerOtpOnce({...base,...override}),/B00106_/);
  }
  assert.equal(attempts,0);
 });
});
test('wrong recovery OTP burns one attempt, no second issue or approval from a fake result',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const args=recoveryArgs(f,input),box=testMailBox();let issuedOnce=false,consumed=false;
  const issueArgs={...args,deliverOtp:box.deliverOtp,reserveIssuePermit:async()=>{
   if(issuedOnce)return {accepted:false,rowCount:0};issuedOnce=true;return {accepted:true,rowCount:1};
  }};
  const issued=await issueB00106RecoveryOwnerOtp(issueArgs);
  await assert.rejects(issueB00106RecoveryOwnerOtp(issueArgs),/RECOVERY_ISSUE_NOT_UNIQUELY_RESERVED/);
  assert.equal(box.delivered,1);
  const base={...args,ticket:issued.ticket,reserveAttemptOnce:async()=>{
   if(consumed)return {accepted:false,rowCount:0};consumed=true;return {accepted:true,rowCount:1};
  }};
  await assert.rejects(confirmB00106RecoveryOwnerOtpOnce({...base,otp:box.code==='00000000'?'00000001':'00000000'}),/RECOVERY_OTP_INVALID_ONE_SHOT_BURNED/);
  await assert.rejects(confirmB00106RecoveryOwnerOtpOnce({...base,otp:box.code}),/RECOVERY_ATTEMPT_NOT_UNIQUELY_RESERVED/);
 });
});

import {createB00106RecoveryOtpHandlers} from './b00106-recovery-owner-otp-http.mjs';
function recoveryHttpFixture(f,input,changes={}){
 const args=recoveryArgs(f,input),box=testMailBox(),rows=new Map(),trace=[];
 const env={...args.env,B00106_RECOVERY_OTP_HTTP_ENABLED:'true',
  AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',
  B00106_OWNER_CSRF_SECRET_BASE64URL:randomBytes(32).toString('base64url')};
 const jwt='a'.repeat(24)+'.'+'b'.repeat(24)+'.'+'c'.repeat(24);
 const user=args.user;let tick=args.nowMs;
 const mkClient=(reader,consentWriter=false)=>({async query(sql,params){
  if(sql.startsWith('BEGIN')||sql==='ROLLBACK'||sql==='COMMIT')return {rowCount:0,rows:[]};
  if(sql.includes('current_user::text AS current_role')){
   const role=reader?'ai_task_b00106_owner_approval_reader_dev':consentWriter?'ai_task_b00106_consent_writer_dev':'ai_task_b00106_v2_owner_issuer_dev';
   return {rowCount:1,rows:[{current_role:role,login_role:role,db:'postgres',
    isolation:reader?'repeatable read':'serializable',readonly:reader?'on':'off',
    tls:true,rolcanlogin:true,rolconnlimit:consentWriter?2:1,rolsuper:false,rolbypassrls:false,rolinherit:false}]};
  }
  if(sql.startsWith('SELECT c.relrowsecurity'))return {rowCount:1,rows:[{
   rls:true,force_rls:true,can_insert:!reader,can_select:reader,can_update:false,
   can_delete:false,can_trigger:false,can_truncate:false,can_create:false}]};
  if(sql.startsWith('INSERT INTO ai_task_bridge.b00106_recovery_otp_')){
   assert.equal(reader,false);
   const match=sql.match(/INSERT INTO (\S+)\s*\(([^)]+)\)/),table=match[1];
   if(rows.has(table)){const e=Error('duplicate');e.code='23505';throw e}
   rows.set(table,Object.fromEntries(match[2].split(',').map((k,i)=>[k.trim(),params[i]])));
   assert.equal(consentWriter,table.endsWith('confirmations'));
   trace.push(table.endsWith('issues')?'issue-write':table.endsWith('confirmations')?'confirm-write':'attempt-write');
   return {rowCount:1,rows:[]};
  }
  if(sql.startsWith('SELECT ')&&sql.includes('FROM ai_task_bridge.b00106_recovery_otp_')){
   assert.equal(reader,true);
   const table=sql.match(/ FROM (\S+)/)[1],r=rows.get(table);
   trace.push(table.endsWith('issues')?'issue-read':table.endsWith('confirmations')?'confirm-read':'attempt-read');
   return r?{rowCount:1,rows:[{...r,...(changes.corruptReadback?{snapshot_sha256:'0'.repeat(64)}:{})}]}:{rowCount:0,rows:[]};
  }
  throw Error('unexpected synthetic SQL');
 },async end(){}});
 const ports={candidateSha:args.candidateSha,secretBase64url:args.secretBase64url,
  preflightLedger:async()=>true,reserveHttpAttemptOnce:async()=>true,
  readCurrentSnapshot:async()=>({row:args.row,events:args.events,dbObservedAt:stamped(tick),
   trustRoot:args.trustRoot,trustOwnerUid:args.trustOwnerUid}),
  readCurrentReview:async()=>args.reviewEvidence,withIssuer:async()=>mkClient(false),
  withReader:async()=>mkClient(true),withConsentWriter:async()=>mkClient(false,true),deliverOwnerOtp:async()=>async msg=>{
   trace.push('mail');return box.deliverOtp(msg)
  },...changes.ports};
 const verifyOwner=async()=>({verifiedGoogleOwner:true,googleIdentityProof:{verifiedGoogleOwner:true},
  user,verifiedOwnerEmail:user.email,sessionToken:jwt});
 const handlers=createB00106RecoveryOtpHandlers({env:{...env,...changes.env},
  getPorts:async()=>ports,verifyOwner:changes.verifyOwner??verifyOwner,now:()=>tick});
 const headers={authorization:'Bearer '+jwt,host:'dev-ai-task.cstlogistic.co.id',
  origin:'https://dev-ai-task.cstlogistic.co.id'};
 async function call(name,body={},override={}){
  let code,payload;
  const res={set(){return this},status(n){code=n;return this},json(x){payload=x;return this}};
  await handlers[name]({method:name==='status'?'GET':'POST',headers:{...headers,...override.headers},
   user:override.user??user,body},res);
  return {code,payload};
 }
 async function requestBody(){
  const status=await call('status');assert.equal(status.code,200);
  headers['x-b00106-recovery-csrf']=status.payload.csrf;
  return {csrf:status.payload.csrf,googleAccessToken:'synthetic-google-access-token',explicitAction:B00106_RECOVERY_OWNER_OTP_ACTION};
 }
 return {call,requestBody,box,trace,rows,ports,setTick:x=>{tick=x},at:args.nowMs};
}
test('recovery HTTP fixture composes issue, independent readback, mail, and confirm in order',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const h=recoveryHttpFixture(f,input),body=await h.requestBody();
  const issued=await h.call('issue',body);assert.equal(issued.code,202,JSON.stringify(issued.payload));
  assert.deepEqual(h.trace,['issue-write','issue-read','mail']);
  h.setTick(h.at+1000);
  const confirmed=await h.call('confirm',{...body,ticket:issued.payload.ticket,otp:h.box.code});
  assert.equal(confirmed.code,200,JSON.stringify(confirmed.payload));
  assert.deepEqual(h.trace,['issue-write','issue-read','mail','attempt-write','attempt-read','confirm-write','confirm-read']);
  assert.equal(confirmed.payload.ownerOtpCodeMatched,true);
  assert.equal(confirmed.payload.successfulConsentPersisted,false);
  assert.equal(confirmed.payload.fixtureConfirmationReadback,true);
  assert.equal(confirmed.payload.ownerApprovalRecorded,false);assert.equal(confirmed.payload.grantsWorker,false);
 });
});
test('recovery HTTP fixture refuses forged HTTP scope, default off, and failed independent readback',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const h=recoveryHttpFixture(f,input,{corruptReadback:true}),body=await h.requestBody();
  const bad=await h.call('issue',{...body,candidateSha:'9'.repeat(40)});
  assert.equal(bad.code,403);assert.deepEqual(h.trace,[]);
  assert.equal((await h.call('issue',body,{headers:{origin:'https://other.invalid'}})).code,403);
  const denied=await h.call('issue',body);assert.equal(denied.code,409,JSON.stringify(denied.payload));
  assert.deepEqual(h.trace,['issue-write','issue-read']);assert.equal(h.box.delivered,0);
  const off=recoveryHttpFixture(f,input,{env:{B00106_RECOVERY_OTP_HTTP_ENABLED:'false'}});
  assert.equal((await off.call('status')).code,404);
 });
});
test('recovery HTTP fixture rejects rate denial, unverified owner and wrong OTP without a second attempt',async()=>{
 const f=signedConsentFixture();
 await testTrustAsync(f,async input=>{
  const rate=recoveryHttpFixture(f,input,{ports:{reserveHttpAttemptOnce:async()=>false}});
  assert.equal((await rate.call('issue',await rate.requestBody())).code,429);
  assert.equal(rate.trace.length,0);
  const identity=recoveryHttpFixture(f,input,{verifyOwner:async()=>null});
  assert.equal((await identity.call('issue',await identity.requestBody())).code,403);
  assert.equal(identity.trace.length,0);
  const h=recoveryHttpFixture(f,input),body=await h.requestBody(),issued=await h.call('issue',body);
  assert.equal(issued.code,202,JSON.stringify(issued.payload));
  const wrong=h.box.code==='00000000'?'00000001':'00000000';
  const denied=await h.call('confirm',{...body,ticket:issued.payload.ticket,otp:wrong});
  assert.equal(denied.code,409);assert.match(denied.payload.error,/OTP_INVALID_ONE_SHOT_BURNED/);
  const repeat=await h.call('confirm',{...body,ticket:issued.payload.ticket,otp:h.box.code});
  assert.equal(repeat.code,409);assert.match(repeat.payload.error,/ATTEMPT_NOT_UNIQUELY_RESERVED/);
  assert.equal(h.trace.filter(x=>x==='attempt-write').length,1);
  assert.equal(h.trace.includes('confirm-write'),false);
 });
});

import './b00106-successor-namespace.test.mjs';
import './b00106-successor-predecessor.test.mjs';
import './b00106-successor-reservation.test.mjs';
import './b00106-successor-otp.test.mjs';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {inspectB00106RecoveryFourthClaim,RECOVERY_CONSENT_KIND,RECOVERY_CONSENT_EVENT_ID,
 RECOVERY_SCOPE,RECOVERY_ACTION} from './b00106-recovery-claim-lineage.mjs';
function recoveryClaimFixture(){
 const f=v2(13),now=v2Now+700000;
 for(let i=0;i<8;i++)f.events[i].received_at=stamped(at-900000+i*1000);
 const historical=f.events[12],old=f.events[7];
 const bindings={candidateSha:'a'.repeat(40),snapshotSha256:sha(canonicalJson({row:f.row,events:f.events})),
 historicalReceiptSha256:b00106V2CustodianReceiptSha256(historical),reviewEvidenceSha256:'b'.repeat(64),
 consentSha256:'c'.repeat(64),issueNonceSha256:'d'.repeat(64),confirmationRecordSha256:'e'.repeat(64)};
 f.events.push({id:id(14),event_id:RECOVERY_CONSENT_EVENT_ID,kind:RECOVERY_CONSENT_KIND,sender:'OWNER',
 received_at:stamped(now+1000),payload:{scope:RECOVERY_SCOPE,action:RECOVERY_ACTION,
 thirdClaimReceiptId:old.id,historicalCustodianReceiptId:historical.id,previousLeaseUntil:f.row.lease_until,
 confirmedAt:stamped(now),...bindings}});
 f.events.push({id:id(15),event_id:'claimed:'+next,kind:'JOB_CLAIMED',sender:'gpt02-dev',
 received_at:stamped(now+2000),payload:{scope:RECOVERY_SCOPE,b006RecoveryGeneration:true,
 b006PostNativeBlockedRecovery:true,thirdClaimReceiptId:old.id,custodianReceiptId:historical.id,
 ownerReceiptId:id(14),originalNativeRunId:POSTNATIVE_RUN,evidenceSha256:historical.payload.evidenceSha256,
 protectedReadbackSha256:POSTNATIVE_IMMUTABLE.protectedReadbackSha256,...bindings}});
 return f;
}
test('recovery fourth claim has its own event, exact archived snapshot and no implied authorization',()=>{
 const f=recoveryClaimFixture(),r=inspectB00106RecoveryFourthClaim({events:f.events,leaseToken:next});
 assert.equal(r.claimReceiptId,id(15));assert.equal(r.ownerReceiptId,id(14));
 assert.equal(r.historicalSignatureAuthenticated,false);assert.equal(r.ownerLedgerAuthenticated,false);
 assert.equal(r.grantsClaim,false);assert.equal(r.grantsAck,false);
});
for(const [name,mutate] of [
 ['old event reused as Owner',f=>f.events[13].kind=V2_OWNER_KIND],
 ['wrong consent',f=>f.events[14].payload.consentSha256='f'.repeat(64)],
 ['wrong confirmation record',f=>f.events[14].payload.confirmationRecordSha256='f'.repeat(64)],
 ['altered old snapshot',f=>f.events[13].payload.snapshotSha256='f'.repeat(64)],
 ['changed old receipt',f=>f.events[12].payload.evidenceSha256='f'.repeat(64)],
 ['late claim',f=>f.events[14].received_at=stamped(v2Now+900000)],
 ['unexpected extra event',f=>f.events.push({...f.events[14]})],
 ['missing confirmation',f=>f.events.splice(13,1)],
 ['replayed fence',f=>f.events[14].event_id='claimed:'+third],
 ['duplicate receipt',f=>f.events[14].id=f.events[13].id],
 ['missing prior timestamp',f=>f.events[0].received_at=null]
]){
 test('recovery lineage rejects '+name,()=>{const f=recoveryClaimFixture();mutate(f);
 assert.throws(()=>inspectB00106RecoveryFourthClaim({events:f.events,leaseToken:next}),/B00106_/);});
}

// Ensure successor runtime fail-closed boundaries remain in the required composition suite.
import './b00106-successor-runtime.test.mjs';

import '../../../../scripts/dev/b00106-successor-coordinator.test.mjs';
