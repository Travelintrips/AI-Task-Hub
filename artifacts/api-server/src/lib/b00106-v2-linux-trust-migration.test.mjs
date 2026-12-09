import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {V2_CUSTODIAN_EVENT_ID} from './b00106-postnative-v2-contract.mjs';
import {prepareB00106V2PublicTrustCandidate} from './b00106-v2-public-trust-candidate.mjs';
import {B00106_V2_CONSENT_TRUST_ROOT} from './b00106-postnative-v2-signed-consent.mjs';
import {B00106_V2_LINUX_ENROLLMENT_ROOT,B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256,
 B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256,loadB00106V2LinuxEnrollment}
 from './b00106-v2-linux-enrollment.mjs';
import {B00106_V2_PREVIOUS_MANIFEST_FILE_SHA256,
 prepareB00106V2LinuxTrustMigrationCandidate}
 from './b00106-v2-linux-trust-migration.mjs';

process.env.NODE_ENV='test';
process.env.APP_ENV='development';
const OLD_PUBLIC='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAPE0WuU5QOGtA4kJ2Qeq0DtH1Zu1cfEe5+F+VyP0vaJw=\n-----END PUBLIC KEY-----\n';
const OWNER_PUBLIC='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAYoRVy3d/34yNz/ms88XrlFwbKE3fC1lDrOBxzgn7dG4=\n-----END PUBLIC KEY-----\n';
const sha=value=>createHash('sha256').update(value).digest('hex');
const publicKey=()=>generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'});
function fixture(){
 const base=realpathSync(mkdtempSync(join(tmpdir(),'b00106-linux-migration-')));
 const trustRoot=join(base,'old-trust');
 mkdirSync(trustRoot,{mode:0o700});
 const old=prepareB00106V2PublicTrustCandidate({custodianPublicPem:OLD_PUBLIC,ownerIssuerPublicPem:OWNER_PUBLIC});
 const put=(name,value)=>writeFileSync(join(trustRoot,name),value,{mode:0o600});
 put('manifest.json',old.manifestJson);put('custodian-public.pem',OLD_PUBLIC);
 put('owner-issuer-public.pem',OWNER_PUBLIC);
 const newCustodianPublicPem=publicKey(),verifierPublicPem=publicKey();
 const next=prepareB00106V2PublicTrustCandidate({custodianPublicPem:newCustodianPublicPem,ownerIssuerPublicPem:OWNER_PUBLIC});
 const verifier=prepareB00106V2PublicTrustCandidate({custodianPublicPem:verifierPublicPem,ownerIssuerPublicPem:OWNER_PUBLIC});
 const enrollment={
  kind:'B00106_V2_LINUX_CUSTODY_ENROLLMENT',version:1,environment:'CST-DEV',
  projectRef:'xssrfshdrtdfupgqwfdw',platform:'linux',bridgeJobId:B006_RECLAIM_BRIDGE,
  eventId:V2_CUSTODIAN_EVENT_ID,sourceCommit:POSTNATIVE_SOURCE,
  hostIdentitySha256:sha('SYNTHETIC_MIGRATION_HOST'),principal:'cst_fixture_custodian',
  uid:20001,verifierPrincipal:'cst_fixture_verifier',verifierUid:20002,
  custodianKeySha256:next.manifest.spkiSha256.custodian,
  verifierKeySha256:verifier.manifest.spkiSha256.custodian,
  ownerIssuerKeySha256:B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256
 };
 return {base,trustRoot,old,put,
  options:{newCustodianPublicPem,verifierPublicPem,enrollment,trustRoot,trustOwnerUid:process.getuid?.()??0},
  cleanup(){rmSync(base,{recursive:true,force:true})}};
}
function using(run){const f=fixture();try{return run(f)}finally{f.cleanup()}}

test('candidate pins current raw bytes and keys, preserves Owner/source, and performs no installation',()=>using(f=>{
 const before=['manifest.json','custodian-public.pem','owner-issuer-public.pem']
  .map(name=>sha(readFileSync(join(f.trustRoot,name))));
 const result=prepareB00106V2LinuxTrustMigrationCandidate(f.options);
 assert.equal(result.expectedCurrent.manifestFileSha256,B00106_V2_PREVIOUS_MANIFEST_FILE_SHA256);
 assert.equal(result.expectedCurrent.spkiSha256.custodian,B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256);
 assert.equal(result.expectedCurrent.spkiSha256.ownerIssuer,B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256);
 assert.equal(result.targetTrust.manifest.spkiSha256.ownerIssuer,result.expectedCurrent.spkiSha256.ownerIssuer);
 assert.equal(result.targetTrust.manifest.sourceCommit,POSTNATIVE_SOURCE);
 assert.notEqual(result.targetTrust.manifest.spkiSha256.custodian,result.expectedCurrent.spkiSha256.custodian);
 assert.equal(result.publicFiles.length,5);
 assert.equal(result.previousPublicFiles.length,3);
 assert.equal(result.previousPublicFiles[0].sha256,result.expectedCurrent.manifestFileSha256);
 assert.equal(result.previousPublicFiles[1].sha256,result.expectedCurrent.custodianPublicPemFileSha256);
 assert.equal(result.previousPublicFiles[2].sha256,result.expectedCurrent.ownerIssuerPublicPemFileSha256);
 assert.equal(result.publicFiles.find(x=>x.file==='owner-issuer-public.pem').content,OWNER_PUBLIC);
 for(const file of [...result.publicFiles,...result.previousPublicFiles]){
  assert.equal(file.sha256,sha(file.content));
  assert.equal(file.ownerUid,0);assert.equal(file.mode,'0444');
  assert.ok(file.content.endsWith('\n'));assert.ok(!file.content.includes('PRIVATE KEY'));
  assert.ok([B00106_V2_CONSENT_TRUST_ROOT,B00106_V2_LINUX_ENROLLMENT_ROOT].includes(file.root));
 }
 for(const key of ['casApplied','trustRootInstalled','enrollmentInstalled','hostIdentityAuthenticated',
  'signerPrincipalAuthenticated','verifierPrincipalAuthenticated','privateKeyPossessionAuthenticated',
  'privateKeysRead','privateKeysGenerated','noncePersisted','event13Written','ownerApproved',
  'grantsClaim','grantsWorker','grantsAck'])assert.equal(result[key],false,key);
 assert.equal(result.writesPerformed,0);assert.equal(result.signaturesIssued,0);
 assert.match(result.releaseDecision,/^NO_GO_/);
 assert.deepEqual(['manifest.json','custodian-public.pem','owner-issuer-public.pem']
  .map(name=>sha(readFileSync(join(f.trustRoot,name)))),before);
}));

test('candidate public artifacts round-trip only inside disposable roots and match loader hash',()=>using(f=>{
 const result=prepareB00106V2LinuxTrustMigrationCandidate(f.options);
 const root=join(f.base,'next-enrollment'),trustRoot=join(f.base,'next-trust');
 mkdirSync(root,{mode:0o700});mkdirSync(trustRoot,{mode:0o700});
 for(const artifact of result.publicFiles)
  writeFileSync(join(artifact.root===B00106_V2_CONSENT_TRUST_ROOT?trustRoot:root,artifact.file),
   artifact.content,{mode:0o600});
 const ownerUid=process.getuid?.()??0;
 const loaded=loadB00106V2LinuxEnrollment({root,ownerUid,trustRoot,trustOwnerUid:ownerUid});
 assert.equal(loaded.enrollmentSha256,result.enrollmentSha256);
 assert.equal(loaded.enrollmentFileSha256,result.enrollmentFileSha256);
 assert.equal(loaded.trustManifestFileSha256,result.targetTrust.manifestFileSha256);
 assert.deepEqual(loaded.enrollment,result.enrollment);
 assert.equal(loaded.hostIdentityAuthenticated,false);
 assert.equal(loaded.fixtureMode,true);
}));

test('no-op custodian migration is rejected',()=>using(f=>{
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate({
  ...f.options,newCustodianPublicPem:OLD_PUBLIC}),/NOOP_MIGRATION_FORBIDDEN/);
}));

test('valid but unexpected existing custodian pin is rejected',()=>using(f=>{
 const publicPem=publicKey();
 const unexpected=prepareB00106V2PublicTrustCandidate({custodianPublicPem:publicPem,ownerIssuerPublicPem:OWNER_PUBLIC});
 f.put('manifest.json',unexpected.manifestJson);f.put('custodian-public.pem',publicPem);
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate(f.options),/EXACT_CURRENT_PUBLIC_PINS_REQUIRED/);
}));

test('existing Owner pin cannot be replaced as part of custodian migration',()=>using(f=>{
 const publicPem=publicKey();
 const changed=prepareB00106V2PublicTrustCandidate({custodianPublicPem:OLD_PUBLIC,ownerIssuerPublicPem:publicPem});
 f.put('manifest.json',changed.manifestJson);f.put('owner-issuer-public.pem',publicPem);
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate(f.options),/EXACT_CURRENT_PUBLIC_PINS_REQUIRED/);
}));

test('raw current manifest byte changes fail CAS even when semantic trust is unchanged',()=>using(f=>{
 f.put('manifest.json',JSON.stringify(f.old.manifest,null,2)+'\n');
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate(f.options),/CURRENT_MANIFEST_BYTES_CHANGED/);
}));

test('historical source pin cannot be silently advanced to application merge SHA',()=>using(f=>{
 const manifest={...f.old.manifest,sourceCommit:'3fe0c17450f90c5304150950131ef486636e0843'};
 f.put('manifest.json',JSON.stringify(manifest)+'\n');
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate(f.options),/MANIFEST_OR_INDEPENDENCE_INVALID/);
}));

test('new custodian, verifier and Owner key collisions are rejected',()=>using(f=>{
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate({
  ...f.options,newCustodianPublicPem:OWNER_PUBLIC}),/IDENTICAL_PUBLIC_KEYS_FORBIDDEN/);
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate({
  ...f.options,verifierPublicPem:f.options.newCustodianPublicPem,
  enrollment:{...f.options.enrollment,verifierKeySha256:f.options.enrollment.custodianKeySha256}}),
  /DISTINCT_PUBLIC_PINS_AND_HOST_BINDING_REQUIRED/);
}));

test('target public pins must exactly match proposed enrollment',()=>using(f=>{
 for(const field of ['custodianKeySha256','verifierKeySha256'])
  assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate({
   ...f.options,enrollment:{...f.options.enrollment,[field]:sha('wrong '+field)}}),
   /PUBLIC_KEY_BINDING_MISMATCH/);
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate({
  ...f.options,enrollment:{...f.options.enrollment,ownerIssuerKeySha256:sha('new owner')}}),
  /OWNER_ISSUER_PIN_MUST_REMAIN_UNCHANGED/);
}));

test('candidate rejects private PEM, extra fields and option getters',()=>using(f=>{
 const privatePem=generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'});
 for(const field of ['newCustodianPublicPem','verifierPublicPem'])
  assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate({
   ...f.options,[field]:privatePem}),/CANONICAL_PUBLIC_PEM_REQUIRED/);
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate({
  ...f.options,ownerIssuerPublicPem:publicKey()}),/EXACT_PUBLIC_OPTIONS_REQUIRED/);
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate({
  ...f.options,apply:true}),/EXACT_PUBLIC_OPTIONS_REQUIRED/);
 let read=false;
 const options={...f.options};
 Object.defineProperty(options,'newCustodianPublicPem',{enumerable:true,get(){read=true;return privatePem}});
 assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate(options),/EXACT_PUBLIC_OPTIONS_REQUIRED/);
 assert.equal(read,false);
}));

test('fixture trust override is rejected when exact Node test context is absent',()=>using(f=>{
 const previous=process.env.NODE_TEST_CONTEXT;
 try{
  delete process.env.NODE_TEST_CONTEXT;
  assert.throws(()=>prepareB00106V2LinuxTrustMigrationCandidate(f.options),
   /FIXED_ROOT_OWNER_AND_LINUX_REQUIRED/);
 }finally{if(previous===undefined)delete process.env.NODE_TEST_CONTEXT;else process.env.NODE_TEST_CONTEXT=previous}
}));
