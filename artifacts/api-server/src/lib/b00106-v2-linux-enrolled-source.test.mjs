import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,B006_RECLAIM_INSTRUCTION_SHA} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_REFRESH_CUSTODIAN,POSTNATIVE_REFRESH_OWNER,POSTNATIVE_RUN,POSTNATIVE_SOURCE,POSTNATIVE_IMMUTABLE} from './b00106-postnative-recovery.mjs';
import {V2_CUSTODIAN_KIND,V2_CUSTODIAN_EVENT_ID,V2_SCOPE} from './b00106-postnative-v2-contract.mjs';
import {b00106V2ConsentSigningBytes} from './b00106-postnative-v2-signed-consent.mjs';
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

import {canonicalJson} from './b00106-openai-solution.mjs';
import {prepareB00106V2PublicTrustCandidate} from './b00106-v2-public-trust-candidate.mjs';
import {b00106V2LinuxEnrollmentSha256} from './b00106-v2-linux-enrollment.mjs';
import {prepareB00106V2Event13InsertPlan} from './b00106-v2-event13-insert-plan.mjs';
import {B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN as DOMAIN,
 B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE as PURPOSE}
 from './b00106-v2-linux-custody-attestation.mjs';
import {prepareB00106V2LinuxEnrolledEvent13Source as prepare}
 from './b00106-v2-linux-enrolled-source.mjs';

// Public historical Owner pin only. No Owner private key or live signing.
const OWNER_PUBLIC='-----BEGIN PUBLIC KEY-----\n'+
 'MCowBQYDK2VwAyEAYoRVy3d/34yNz/ms88XrlFwbKE3fC1lDrOBxzgn7dG4=\n'+
 '-----END PUBLIC KEY-----\n';
function fixture(){
 const {row,events}=legacy();
 const dir=mkdtempSync(join(tmpdir(),'b00106-linux-enrolled-source-'));
 const trust=join(dir,'trust'),enroll=join(dir,'enrollment');
 mkdirSync(trust,{mode:0o700});mkdirSync(enroll,{mode:0o700});
 const custodian=generateKeyPairSync('ed25519'),verifier=generateKeyPairSync('ed25519');
 const custodianPem=custodian.publicKey.export({type:'spki',format:'pem'});
 const verifierPem=verifier.publicKey.export({type:'spki',format:'pem'});
 const candidate=prepareB00106V2PublicTrustCandidate({
  custodianPublicPem:custodianPem,ownerIssuerPublicPem:OWNER_PUBLIC});
 for(const [file,content] of [
  ['manifest.json',candidate.manifestJson],['custodian-public.pem',custodianPem],
  ['owner-issuer-public.pem',OWNER_PUBLIC]])
  writeFileSync(join(trust,file),content,{mode:0o600});
 const enrollment={
  kind:'B00106_V2_LINUX_CUSTODY_ENROLLMENT',version:1,environment:'CST-DEV',
  projectRef:'xssrfshdrtdfupgqwfdw',platform:'linux',
  bridgeJobId:B006_RECLAIM_BRIDGE,eventId:V2_CUSTODIAN_EVENT_ID,
  sourceCommit:POSTNATIVE_SOURCE,hostIdentitySha256:sha('synthetic-local-host'),
  principal:'cst-b00106-custodian',uid:20001,
  verifierPrincipal:'cst-b00106-verifier',verifierUid:20002,
  custodianKeySha256:candidate.manifest.spkiSha256.custodian,
  verifierKeySha256:sha(verifier.publicKey.export({type:'spki',format:'der'})),
  ownerIssuerKeySha256:candidate.manifest.spkiSha256.ownerIssuer
 };
 const writeEnrollment=()=>writeFileSync(join(enroll,'enrollment.json'),
  canonicalJson(enrollment)+'\n',{mode:0o600});
 writeEnrollment();
 writeFileSync(join(enroll,'verifier-public.pem'),verifierPem,{mode:0o600});
 const event={
  event_id:V2_CUSTODIAN_EVENT_ID,kind:V2_CUSTODIAN_KIND,sender,
  payload:{...POSTNATIVE_IMMUTABLE,scope:V2_SCOPE,
   previousCustodianReceiptId:events[10].id,previousOwnerReceiptId:events[11].id,
   thirdClaimReceiptId:events[7].id,thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,
   evidenceSha256:events[10].payload.evidenceSha256,deviceObservedAt:stamp(nowMs-35000),
   authProof:{version:1,nonce:randomBytes(32).toString('base64url'),
    issuedAt:stamp(nowMs-36000),expiresAt:stamp(nowMs+50000),signature:''}}
 };
 const resignCustodian=()=>{event.payload.authProof.signature=sign(null,
  b00106V2ConsentSigningBytes('custodian',event),custodian.privateKey).toString('base64url');};
 resignCustodian();
 const sourceArgs=()=>({row,previousEvents:events,signedEvent:event,nowMs,
  trustRoot:trust,trustOwnerUid:process.getuid?.()??0});
 const plan=prepareB00106V2Event13InsertPlan(sourceArgs());
 const attestation={
  version:2,environment:'CST-DEV',platform:'linux',principal:enrollment.principal,
  uid:enrollment.uid,jobId:B006_RECLAIM_BRIDGE,eventId:'B00106_V2_CUSTODIAN_EVENT13',
  purpose:PURPOSE,sourceSha256:sha(POSTNATIVE_SOURCE),
  payloadSha256:plan.signedPayloadSha256,custodianKeySha256:enrollment.custodianKeySha256,
  nonce:randomBytes(32).toString('base64url'),observedAt:stamp(nowMs-1000),
  expiresAt:stamp(nowMs+45000),hostIdentitySha256:enrollment.hostIdentitySha256,
  enrollmentSha256:b00106V2LinuxEnrollmentSha256(enrollment)
 };
 let signature;
 const resignVerifier=()=>{signature=sign(null,Buffer.from(DOMAIN+
  canonicalJson(attestation)+'\n'),verifier.privateKey).toString('base64url');};
 resignVerifier();
 return {row,events,event,attestation,enrollment,trust,enroll,writeEnrollment,
  resignCustodian,resignVerifier,
  args:()=>({...sourceArgs(),attestation,signature,
   enrollmentRoot:enroll,enrollmentOwnerUid:process.getuid?.()??0}),
  cleanup:()=>rmSync(dir,{recursive:true,force:true})
 };
}
function withFixture(fn){const f=fixture();try{return fn(f)}finally{f.cleanup()}}

test('enrolled source package verifies both signatures and derives a separate exact-purpose nonce proposal',()=>withFixture(f=>{
 const out=prepare(f.args());
 assert.equal(out.enrollmentConfigurationChecked,true);
 assert.equal(out.separateEd25519SourceSignaturesChecked,true);
 assert.equal(out.hostAndEnrollmentClaimsCryptographicallyBound,true);
 assert.equal(out.nonceCandidate.record.enrollmentSha256,b00106V2LinuxEnrollmentSha256(f.enrollment));
 assert.equal(out.nonceCandidate.record.hostIdentitySha256,f.enrollment.hostIdentitySha256);
 assert.equal(out.nonceCandidate.record.attestationSha256,out.linuxAttestationSha256);
 assert.equal(out.nonceCandidate.record.nonceSha256,sha(Buffer.from(f.attestation.nonce,'base64url')));
 assert.equal(out.plan.values.length,5);
 assert.equal(out.fixtureMode,true);
 for(const name of ['hostIdentityAuthenticated','signerOsPrincipalAuthenticated',
  'privateKeyCustodyAuthenticated','noncePersisted','directTlsWriterAuthenticated',
  'independentPostCommitReaderAuthenticated','actualEvent13Recorded','ownerApprovalRecorded',
  'grantsClaim','grantsLease','grantsWorker','grantsResult','grantsAck'])
  assert.equal(out[name],false,name);
 assert.equal(out.writesPerformed,0);
 assert.match(out.releaseDecision,/^NO_GO_/);
}));
test('a forged custodian signature cannot produce a joint source package',()=>withFixture(f=>{
 f.event.payload.authProof.signature='A'.repeat(86);
 assert.throws(()=>prepare(f.args()),/SIGNATURE_INVALID/);
}));
test('a forged verifier signature cannot produce a nonce package',()=>withFixture(f=>{
 assert.throws(()=>prepare({...f.args(),signature:'A'.repeat(86)}),/SIGNATURE/);
}));
test('caller-supplied trust pins and authentication booleans are not wrapper options',()=>withFixture(f=>{
 for(const addition of [
  {expectedVerifierKeySha256:'a'.repeat(64)},{verifierPublicPem:OWNER_PUBLIC},
  {expectedHostIdentitySha256:'b'.repeat(64)},{hostAuthenticated:true},
  {enrollment:f.enrollment},{liveAuthorized:true}
 ])assert.throws(()=>prepare({...f.args(),...addition}),/EXACT_SOURCE_OPTIONS_REQUIRED/);
}));
test('a signed proof for a different host is rejected by the loaded enrollment',()=>withFixture(f=>{
 f.attestation.hostIdentitySha256='f'.repeat(64);f.resignVerifier();
 assert.throws(()=>prepare(f.args()),/ENROLLMENT_BINDING/);
}));
test('a signed proof for a different enrollment digest is rejected',()=>withFixture(f=>{
 f.attestation.enrollmentSha256='e'.repeat(64);f.resignVerifier();
 assert.throws(()=>prepare(f.args()),/ENROLLMENT_BINDING/);
}));
test('configuration changes invalidate a previously signed V2 attestation',()=>withFixture(f=>{
 f.enrollment.verifierUid=20003;f.writeEnrollment();
 assert.throws(()=>prepare(f.args()),/ENROLLMENT_BINDING/);
}));
test('V1 diagnostics cannot be upgraded into an enrolled source package',()=>withFixture(f=>{
 f.attestation.version=1;
 assert.throws(()=>prepare(f.args()),/ENROLLED_ATTESTATION_V2_REQUIRED/);
}));
test('custody and Owner-consent nonce domains stay separate',()=>withFixture(f=>{
 f.attestation.nonce=f.event.payload.authProof.nonce;f.resignVerifier();
 assert.throws(()=>prepare(f.args()),/INDEPENDENT_NONCE_DOMAIN_REQUIRED/);
}));
test('the enrolled wrapper still requires all twelve historical events',()=>withFixture(f=>{
 assert.throws(()=>prepare({...f.args(),previousEvents:f.events.slice(1)}),
  /EXACT_TWELVE_HISTORICAL_EVENTS_REQUIRED/);
}));
test('expired V2 evidence cannot become a source package',()=>withFixture(f=>{
 f.attestation.expiresAt=stamp(nowMs);f.resignVerifier();
 assert.throws(()=>prepare(f.args()),/FRESHNESS/);
}));
test('a public key replacement without the matching pinned configuration is rejected',()=>withFixture(f=>{
 const wrong=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'});
 writeFileSync(join(f.enroll,'verifier-public.pem'),wrong);
 assert.throws(()=>prepare(f.args()),/PUBLIC_KEY_BINDING_MISMATCH/);
}));

test('a trust-key rotation between enrollment and signature reads cannot mix key epochs',()=>withFixture(f=>{
 const other=generateKeyPairSync('ed25519');
 const otherPem=other.publicKey.export({type:'spki',format:'pem'});
 const changedTrust=prepareB00106V2PublicTrustCandidate({
  custodianPublicPem:otherPem,ownerIssuerPublicPem:OWNER_PUBLIC});
 // This signature is valid under B, while enrollment and Linux proof pin A.
 // Its signing-payload digest is unchanged because the signature itself is excluded.
 f.event.payload.authProof.signature=sign(null,
  b00106V2ConsentSigningBytes('custodian',f.event),other.privateKey).toString('base64url');
 let changed=false;
 Object.defineProperty(f.row,'batch_status',{enumerable:true,configurable:true,get(){
  if(!changed){
   changed=true;
   writeFileSync(join(f.trust,'manifest.json'),changedTrust.manifestJson);
   writeFileSync(join(f.trust,'custodian-public.pem'),otherPem);
  }
  return 'PENDING';
 }});
 assert.throws(()=>prepare(f.args()),/MIXED_TRUST_SNAPSHOT/);
 assert.equal(changed,true);
}));
