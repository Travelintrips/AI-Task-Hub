// B001-06 CST-DEV: public-only old-pin -> Linux replacement candidate.
// No key generation, signing, trust installation, account/role changes,
// database activity, automatic CAS application or release authority.
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {prepareB00106V2PublicTrustCandidate} from './b00106-v2-public-trust-candidate.mjs';
import {B00106_V2_CONSENT_TRUST_ROOT} from './b00106-postnative-v2-signed-consent.mjs';
import {
 B00106_V2_LINUX_ENROLLMENT_ROOT,B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256,
 B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256,
 inspectB00106V2LinuxEnrollmentPublicConfiguration,loadB00106V2ConsentPublicSnapshot
} from './b00106-v2-linux-enrollment.mjs';

export const B00106_V2_PREVIOUS_MANIFEST_FILE_SHA256=
 '7ab133cabf68382ff5be82f1e0ae143fb0ba70075d1a3aac40c06c53119722f6';
const fail=code=>{throw Error('B00106_LINUX_TRUST_MIGRATION_'+code)};
const sha=value=>createHash('sha256').update(value).digest('hex');

export function prepareB00106V2LinuxTrustMigrationCandidate(options={}){
 const allowed=['newCustodianPublicPem','verifierPublicPem','enrollment','trustRoot','trustOwnerUid'];
 if(!options||typeof options!=='object'||Array.isArray(options)||
  ![Object.prototype,null].includes(Object.getPrototypeOf(options))||
  Object.values(Object.getOwnPropertyDescriptors(options)).some(d=>!('value' in d))||
  Object.keys(options).some(key=>!allowed.includes(key)))
  fail('EXACT_PUBLIC_OPTIONS_REQUIRED');
 const {newCustodianPublicPem,verifierPublicPem,enrollment,
  trustRoot=B00106_V2_CONSENT_TRUST_ROOT,trustOwnerUid=0}=options;
 const current=loadB00106V2ConsentPublicSnapshot({trustRoot,trustOwnerUid});
 if(current.manifest.spkiSha256.custodian!==B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256||
  current.manifest.spkiSha256.ownerIssuer!==B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256)
  fail('EXACT_CURRENT_PUBLIC_PINS_REQUIRED');
 if(current.manifestFileSha256!==B00106_V2_PREVIOUS_MANIFEST_FILE_SHA256)
  fail('CURRENT_MANIFEST_BYTES_CHANGED');
 const next=prepareB00106V2PublicTrustCandidate({
  custodianPublicPem:newCustodianPublicPem,ownerIssuerPublicPem:current.ownerIssuerPublicPem});
 if(next.manifest.spkiSha256.custodian===current.manifest.spkiSha256.custodian)
  fail('NOOP_MIGRATION_FORBIDDEN');
 const checked=inspectB00106V2LinuxEnrollmentPublicConfiguration({
  enrollment,custodianPublicPem:newCustodianPublicPem,
  ownerIssuerPublicPem:current.ownerIssuerPublicPem,verifierPublicPem});
 if(next.manifest.sourceCommit!==current.manifest.sourceCommit||
  next.manifest.bridgeJobId!==current.manifest.bridgeJobId||
  next.manifest.spkiSha256.ownerIssuer!==current.manifest.spkiSha256.ownerIssuer)
  fail('HISTORICAL_SOURCE_AND_OWNER_MUST_REMAIN_UNCHANGED');
 const enrollmentJson=canonicalJson(checked.enrollment)+'\n';
 const artifact=(root,file,content)=>Object.freeze({
  root,file,content,sha256:sha(content),ownerUid:0,mode:'0444'
 });
 const previousPublicFiles=Object.freeze([
  artifact(B00106_V2_CONSENT_TRUST_ROOT,'manifest.json',current.manifestJson),
  artifact(B00106_V2_CONSENT_TRUST_ROOT,'custodian-public.pem',current.custodianPublicPem),
  artifact(B00106_V2_CONSENT_TRUST_ROOT,'owner-issuer-public.pem',current.ownerIssuerPublicPem)
 ]);
 const publicFiles=Object.freeze([
  artifact(B00106_V2_CONSENT_TRUST_ROOT,'manifest.json',next.manifestJson),
  artifact(B00106_V2_CONSENT_TRUST_ROOT,'custodian-public.pem',newCustodianPublicPem),
  artifact(B00106_V2_CONSENT_TRUST_ROOT,'owner-issuer-public.pem',current.ownerIssuerPublicPem),
  artifact(B00106_V2_LINUX_ENROLLMENT_ROOT,'enrollment.json',enrollmentJson),
  artifact(B00106_V2_LINUX_ENROLLMENT_ROOT,'verifier-public.pem',verifierPublicPem)
 ]);
 return Object.freeze({
  kind:'B00106_V2_LINUX_PUBLIC_TRUST_MIGRATION_CANDIDATE',
  expectedCurrent:Object.freeze({
   root:B00106_V2_CONSENT_TRUST_ROOT,
   manifestSha256:current.manifestSha256,manifestFileSha256:current.manifestFileSha256,
   spkiSha256:current.manifest.spkiSha256,
   custodianPublicPemFileSha256:sha(current.custodianPublicPem),
   ownerIssuerPublicPemFileSha256:sha(current.ownerIssuerPublicPem),
   sourceCommit:current.manifest.sourceCommit
  }),
  targetTrust:Object.freeze({
   manifest:next.manifest,manifestJson:next.manifestJson,
   manifestSha256:next.manifestSha256,manifestFileSha256:next.manifestFileSha256
  }),
  enrollment:checked.enrollment,enrollmentSha256:checked.enrollmentSha256,
  enrollmentJson,enrollmentFileSha256:sha(enrollmentJson),
  verifierPublicPem,publicFiles,previousPublicFiles,
  fixtureMode:current.fixtureMode,
  ownerIssuerPinUnchanged:true,historicalSourceUnchanged:true,
  casApplied:false,trustRootInstalled:false,enrollmentInstalled:false,
  hostIdentityAuthenticated:false,signerPrincipalAuthenticated:false,
  verifierPrincipalAuthenticated:false,privateKeyPossessionAuthenticated:false,
  privateKeysRead:false,privateKeysGenerated:false,signaturesIssued:0,
  noncePersisted:false,event13Written:false,ownerApproved:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_SEPARATE_ENROLLMENT_AND_LIVE_CUSTODY_REQUIRED'
 });
}
