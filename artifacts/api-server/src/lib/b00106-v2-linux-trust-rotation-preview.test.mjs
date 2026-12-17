import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {prepareB00106LinuxTrustRotationPreview as preview} from './b00106-v2-linux-trust-rotation-preview.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const make=()=>{const k=generateKeyPairSync('ed25519');const pem=k.publicKey.export({format:'pem',type:'spki'});return {pem,fp:hash(k.publicKey.export({format:'der',type:'spki'}))}};
function fixture(){
 const old=make(),owner=make(),next=make(),verifier=make();
 return {installedManifest:{kind:'B00106_V2_CONSENT_TRUST_MANIFEST',version:1,
  environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,
  spkiSha256:{custodian:old.fp,ownerIssuer:owner.fp}},
  installedCustodianPublicPem:old.pem,installedOwnerIssuerPublicPem:owner.pem,
  newLinuxCustodianPublicPem:next.pem,newIndependentVerifierPublicPem:verifier.pem,
  expectedInstalledCustodianSha256:old.fp,expectedInstalledOwnerIssuerSha256:owner.fp};
}
test('new Linux custodian and independent verifier are a nonauthorizing public-only preview',()=>{
 const x=preview(fixture());assert.equal(x.installedTrustModified,false);
 assert.equal(x.privateKeysGenerated,false);assert.equal(x.writesPerformed,0);
 assert.equal(x.grantsWorker,false);assert.equal(x.event13Written,false);
 assert.equal(x.keyPossessionVerified,false);assert.match(x.releaseDecision,/^NO_GO_/);
});
test('rotating custodian cannot silently rotate the Owner issuer',()=>{
 const f=fixture();f.installedManifest.spkiSha256.ownerIssuer='0'.repeat(64);
 assert.throws(()=>preview(f),/INSTALLED_TRUST_BASELINE_MISMATCH/);
});
test('stale or forged installed public pins are rejected',()=>{
 const f=fixture();f.expectedInstalledCustodianSha256='a'.repeat(64);
 assert.throws(()=>preview(f),/INSTALLED_TRUST_BASELINE_MISMATCH/);
 const g=fixture();g.installedCustodianPublicPem=make().pem;
 assert.throws(()=>preview(g),/INSTALLED_TRUST_BASELINE_MISMATCH/);
});
test('reusing old key, Owner key or verifier as custodian fails',()=>{
 for(const kind of ['installedCustodianPublicPem','installedOwnerIssuerPublicPem','newIndependentVerifierPublicPem']){
  const f=fixture();f.newLinuxCustodianPublicPem=f[kind];
  assert.throws(()=>preview(f),/DISTINCT_KEY_HOLDERS_REQUIRED/);
 }
});
test('verifier cannot reuse old custodian or Owner identity',()=>{
 for(const kind of ['installedCustodianPublicPem','installedOwnerIssuerPublicPem']){
  const f=fixture();f.newIndependentVerifierPublicPem=f[kind];
  assert.throws(()=>preview(f),/DISTINCT_KEY_HOLDERS_REQUIRED/);
 }
});
test('private and malformed key input is rejected before a trust candidate',()=>{
 const f=fixture();f.newLinuxCustodianPublicPem=generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'});
 assert.throws(()=>preview(f),/PUBLIC_KEYS_ONLY/);
 const g=fixture();g.newIndependentVerifierPublicPem='bogus';
 assert.throws(()=>preview(g),/INVALID_PUBLIC_KEY/);
});
test('wrong bridge job, source commit and extra manifest field fail closed',()=>{
 for(const [key,v] of [['bridgeJobId','random'],['sourceCommit','0'.repeat(40)],['extra',true]]){
  const f=fixture();f.installedManifest[key]=v;
  assert.throws(()=>preview(f),/SCOPE_OR_OWNER_PIN_CHANGED|PINNED_MANIFEST_REQUIRED/);
 }
});
