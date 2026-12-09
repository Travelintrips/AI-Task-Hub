// CST-DEV B001-06: PUBLIC-ONLY replacement Linux custodian trust rotation preview.
// Deliberately no key creation, signing, file writes, DB access or release grants.
import {createHash,createPublicKey} from 'node:crypto';
import {prepareB00106V2PublicTrustCandidate} from './b00106-v2-public-trust-candidate.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const deny=code=>{throw Error('B00106_LINUX_ROTATION_'+code)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(o,n)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===n.slice().sort().join('|');
const FIELDS=['kind','version','environment','bridgeJobId','sourceCommit','spkiSha256'];
function pubHash(pem){
 if(typeof pem!=='string'||pem.includes('PRIVATE KEY'))deny('PUBLIC_KEYS_ONLY');
 let key;try{key=createPublicKey(pem)}catch{deny('INVALID_PUBLIC_KEY')}
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519'||
  key.export({type:'spki',format:'pem'})!==pem)deny('CANONICAL_ED25519_PUBLIC_KEY_REQUIRED');
 return sha(key.export({type:'spki',format:'der'}));
}
export function prepareB00106LinuxTrustRotationPreview({
 installedManifest,installedCustodianPublicPem,installedOwnerIssuerPublicPem,
 newLinuxCustodianPublicPem,newIndependentVerifierPublicPem,
 expectedInstalledCustodianSha256,expectedInstalledOwnerIssuerSha256
}={}){
 if(!exact(installedManifest,FIELDS)||installedManifest.kind!=='B00106_V2_CONSENT_TRUST_MANIFEST'||
  installedManifest.version!==1||installedManifest.environment!=='CST-DEV'||
  !exact(installedManifest.spkiSha256,['custodian','ownerIssuer']))deny('PINNED_MANIFEST_REQUIRED');
 const oldCustodian=pubHash(installedCustodianPublicPem);
 const owner=pubHash(installedOwnerIssuerPublicPem);
 if(!hex(expectedInstalledCustodianSha256)||!hex(expectedInstalledOwnerIssuerSha256)||
  installedManifest.spkiSha256.custodian!==expectedInstalledCustodianSha256||
  installedManifest.spkiSha256.ownerIssuer!==expectedInstalledOwnerIssuerSha256||
  oldCustodian!==expectedInstalledCustodianSha256||owner!==expectedInstalledOwnerIssuerSha256)
  deny('INSTALLED_TRUST_BASELINE_MISMATCH');
 const nextCustodian=pubHash(newLinuxCustodianPublicPem);
 const verifier=pubHash(newIndependentVerifierPublicPem);
 if(new Set([oldCustodian,owner,nextCustodian,verifier]).size!==4)
  deny('DISTINCT_KEY_HOLDERS_REQUIRED');
 const preview=prepareB00106V2PublicTrustCandidate({
  custodianPublicPem:newLinuxCustodianPublicPem,
  ownerIssuerPublicPem:installedOwnerIssuerPublicPem
 });
 if(preview.manifest.bridgeJobId!==installedManifest.bridgeJobId||
  preview.manifest.sourceCommit!==installedManifest.sourceCommit||
  preview.manifest.spkiSha256.ownerIssuer!==owner||
  preview.manifest.spkiSha256.custodian!==nextCustodian)
  deny('SCOPE_OR_OWNER_PIN_CHANGED');
 return Object.freeze({
  kind:'B00106_LINUX_TRUST_ROTATION_PUBLIC_PREVIEW_ONLY',
  installedCustodianSha256:oldCustodian,retainedOwnerIssuerSha256:owner,
  proposedLinuxCustodianSha256:nextCustodian,
  proposedIndependentVerifierSha256:verifier,
  proposedManifestSha256:preview.manifestSha256,
  proposedManifestFileSha256:preview.manifestFileSha256,
  sourceCommit:preview.manifest.sourceCommit,bridgeJobId:preview.manifest.bridgeJobId,
  installedTrustModified:false,privateKeysGenerated:false,privateKeysRead:false,
  linuxHostAuthenticated:false,keyPossessionVerified:false,
  verifierEnrolled:false,noncePersisted:false,databaseChanged:false,
  event13Written:false,ownerApproved:false,
  writesPerformed:0,grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO_EXPLICIT_ROTATION_AUTHORIZATION_AND_INDEPENDENT_ENROLLMENT_REQUIRED'
 });
}
