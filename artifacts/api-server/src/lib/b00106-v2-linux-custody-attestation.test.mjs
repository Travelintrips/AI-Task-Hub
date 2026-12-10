import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash,randomBytes} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {inspectB00106LinuxCustodyAttestation as inspect} from './b00106-v2-linux-custody-attestation.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const DOMAIN='CST_DEV_B00106_LINUX_INDEPENDENT_OS_ATTESTATION_V1\n';
function fixture(){
 const kp=generateKeyPairSync('ed25519'),cust=generateKeyPairSync('ed25519');
 const nowMs=Date.parse('2026-12-09T09:30:00.000Z');
 const verifierPublicPem=kp.publicKey.export({type:'spki',format:'pem'});
 const expectedVerifierKeySha256=sha(kp.publicKey.export({type:'spki',format:'der'}));
 const expectedCustodianKeySha256=sha(cust.publicKey.export({type:'spki',format:'der'}));
 const expectedPayloadSha256='a'.repeat(64),expectedSourceSha256='b'.repeat(64);
 const expectedPrincipal='cst-b00106-custodian',expectedUid=1406;
 const attestation={
  version:1,environment:'CST-DEV',platform:'linux',principal:expectedPrincipal,uid:expectedUid,
  jobId:B006_RECLAIM_BRIDGE,eventId:'B00106_V2_CUSTODIAN_EVENT13',
  purpose:'CST_DEV_B00106_EVENT13_LINUX_CUSTODY_ONLY_V1',
  sourceSha256:expectedSourceSha256,payloadSha256:expectedPayloadSha256,
  custodianKeySha256:expectedCustodianKeySha256,
  nonce:randomBytes(32).toString('base64url'),
  observedAt:new Date(nowMs-1000).toISOString(),
  expiresAt:new Date(nowMs+89000).toISOString()
 };
 const resign=()=>sign(null,Buffer.from(DOMAIN+canonicalJson(attestation)+'\n'),kp.privateKey).toString('base64url');
 const args={attestation,signature:resign(),verifierPublicPem,expectedVerifierKeySha256,
  expectedCustodianKeySha256,expectedPayloadSha256,expectedSourceSha256,expectedPrincipal,expectedUid,nowMs};
 return {args,resign,kp,cust};
}
test('Linux independent verifier signature passes only dormant preflight',()=>{
 const f=fixture(),out=inspect(f.args);
 assert.equal(out.independentVerifierSignatureValid,true);
 assert.equal(out.principalAuthenticatedByHost,false);
 assert.equal(out.event13Written,false);
 assert.equal(out.grantsWorker,false);
 assert.match(out.releaseDecision,/^NO_GO_/);
});
test('wrong Windows OS, principal, uid, event, purpose and job all fail closed',()=>{
 for(const [k,v] of [['platform','windows'],['principal','cst-forged'],
  ['uid',0],['eventId','OTHER'],['purpose','OTHER'],['jobId','other']]){
  const f=fixture();f.args.attestation[k]=v;f.args.signature=f.resign();
  assert.throws(()=>inspect(f.args),/SCOPE|PRINCIPAL/);
 }
});
test('unsigned mutation of event hash, source or nonce is rejected',()=>{
 for(const [k,v] of [['payloadSha256','f'.repeat(64)],['sourceSha256','e'.repeat(64)],
  ['nonce',randomBytes(32).toString('base64url')]]){
  const f=fixture();f.args.attestation[k]=v;
  assert.throws(()=>inspect(f.args),/HASH_BINDING|SIGNATURE/);
 }
});
test('even signed wrong hash and expired/future proof are rejected',()=>{
 for(const [k,v] of [['payloadSha256','f'.repeat(64)],
  ['observedAt','2026-12-09T09:25:00.000Z'],
  ['observedAt','2026-12-09T09:35:00.000Z'],
  ['expiresAt','2026-12-09T09:29:00.000Z']]){
  const f=fixture();f.args.attestation[k]=v;f.args.signature=f.resign();
  assert.throws(()=>inspect(f.args),/HASH_BINDING|FRESHNESS/);
 }
});
test('custodian key cannot impersonate independent verifier',()=>{
 const f=fixture(),fake=generateKeyPairSync('ed25519');
 f.args.verifierPublicPem=fake.publicKey.export({type:'spki',format:'pem'});
 assert.throws(()=>inspect(f.args),/INDEPENDENT_KEY_PIN/);
 f.args.verifierPublicPem=f.cust.publicKey.export({type:'spki',format:'pem'});
 f.args.expectedVerifierKeySha256=f.args.expectedCustodianKeySha256;
 assert.throws(()=>inspect(f.args),/INDEPENDENT_KEY_PIN/);
});
test('invalid signature, noncanonical nonce and extra claims fail closed',()=>{
 const f=fixture();f.args.signature='A'.repeat(86);
 assert.throws(()=>inspect(f.args),/SIGNATURE/);
 f.args.signature=f.resign();f.args.attestation.nonce='not-a-nonce';
 assert.throws(()=>inspect(f.args),/NONCE/);
 const g=fixture();g.args.attestation.authenticated=true;g.args.signature=g.resign();
 assert.throws(()=>inspect(g.args),/SCOPE/);
});

test('a future observation cannot have a reversed or empty validity interval',()=>{
 for(const delta of [1000,5000]){
  const f=fixture();
  f.args.attestation.observedAt=new Date(f.args.nowMs+5000).toISOString();
  f.args.attestation.expiresAt=new Date(f.args.nowMs+delta).toISOString();
  f.args.signature=f.resign();
  assert.throws(()=>inspect(f.args),/FRESHNESS/);
 }
});
test('private verifier PEM is rejected even if it derives the pinned public key',()=>{
 const f=fixture();
 f.args.verifierPublicPem=f.kp.privateKey.export({type:'pkcs8',format:'pem'});
 assert.throws(()=>inspect(f.args),/VERIFIER_KEY/);
});

function enrolledFixture(){
 const f=fixture();
 f.args.attestation.version=2;
 f.args.attestation.purpose='CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2';
 f.args.expectedHostIdentitySha256='c'.repeat(64);
 f.args.expectedEnrollmentSha256='d'.repeat(64);
 f.args.attestation.hostIdentitySha256=f.args.expectedHostIdentitySha256;
 f.args.attestation.enrollmentSha256=f.args.expectedEnrollmentSha256;
 f.resignV2=()=>sign(null,Buffer.from(
  'CST_DEV_B00106_LINUX_ENROLLED_OS_ATTESTATION_V2\n'+
  canonicalJson(f.args.attestation)+'\n'),f.kp.privateKey).toString('base64url');
 f.args.signature=f.resignV2();
 return f;
}
test('V2 binds host and enrollment configuration without claiming host authentication',()=>{
 const f=enrolledFixture(),out=inspect(f.args);
 assert.equal(out.hostAndEnrollmentClaimsCryptographicallyBound,true);
 assert.equal(out.hostIdentitySha256,f.args.expectedHostIdentitySha256);
 assert.equal(out.enrollmentSha256,f.args.expectedEnrollmentSha256);
 for(const k of ['principalAuthenticatedByHost','noncePersisted',
  'custodianPrivateKeyPossessionAuthenticated','event13Written','ownerApproved'])
  assert.equal(out[k],false,k);
});
test('V2 rejects a valid signature presented against a different enrolled host or configuration',()=>{
 for(const field of ['expectedHostIdentitySha256','expectedEnrollmentSha256']){
  const f=enrolledFixture();f.args[field]='f'.repeat(64);
  assert.throws(()=>inspect(f.args),/ENROLLMENT_BINDING/);
 }
});
test('changing both a V2 claim and its expected hash still invalidates the original signature',()=>{
 for(const field of ['hostIdentitySha256','enrollmentSha256']){
  const f=enrolledFixture();
  f.args.attestation[field]='f'.repeat(64);
  f.args[field==='hostIdentitySha256'?'expectedHostIdentitySha256':'expectedEnrollmentSha256']='f'.repeat(64);
  assert.throws(()=>inspect(f.args),/SIGNATURE/);
 }
});
test('V2 requires exact enrollment inputs and signed fields',()=>{
 for(const field of ['expectedHostIdentitySha256','expectedEnrollmentSha256']){
  const f=enrolledFixture();delete f.args[field];
  assert.throws(()=>inspect(f.args),/ENROLLMENT_BINDING/);
 }
 for(const field of ['hostIdentitySha256','enrollmentSha256']){
  const f=enrolledFixture();delete f.args.attestation[field];f.args.signature=f.resignV2();
  assert.throws(()=>inspect(f.args),/SCOPE/);
 }
});
test('V2 cannot reuse a V1 signing domain or be downgraded to V1',()=>{
 const f=enrolledFixture();f.args.signature=f.resign();
 assert.throws(()=>inspect(f.args),/SIGNATURE/);
 const g=enrolledFixture();g.args.attestation.version=1;
 assert.throws(()=>inspect(g.args),/SCOPE/);
 const h=enrolledFixture();h.args.attestation.version=3;h.args.signature=h.resignV2();
 assert.throws(()=>inspect(h.args),/SCOPE/);
});
test('V2 rejects signed reversed validity and overlong windows',()=>{
 for(const [start,end] of [[5000,1000],[-1000,90000]]){
  const f=enrolledFixture();
  f.args.attestation.observedAt=new Date(f.args.nowMs+start).toISOString();
  f.args.attestation.expiresAt=new Date(f.args.nowMs+end).toISOString();
  f.args.signature=f.resignV2();
  assert.throws(()=>inspect(f.args),/FRESHNESS/);
 }
});
