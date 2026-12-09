// B001-06 CST-DEV: compose real source-signature checks and the proposed
// nonce record from fixed-root Linux enrollment. No DB connection or signing.
// A valid configuration/signature still does not prove host OS custody.
import {loadB00106V2LinuxEnrollment} from './b00106-v2-linux-enrollment.mjs';
import {inspectB00106V2LinuxEvent13SourceComposition}
 from './b00106-v2-linux-event13-source-compose.mjs';
import {prepareB00106V2Event13InsertPlan} from './b00106-v2-event13-insert-plan.mjs';
import {prepareB00106V2LinuxCustodyNonceRecord}
 from './b00106-v2-linux-custody-nonce-plan.mjs';

const fail=code=>{throw Error('B00106_LINUX_ENROLLED_SOURCE_'+code)};
const OPTIONS=['row','previousEvents','signedEvent','attestation','signature','nowMs',
 'enrollmentRoot','enrollmentOwnerUid','trustRoot','trustOwnerUid'];

export function prepareB00106V2LinuxEnrolledEvent13Source(options={}){
 if(!options||typeof options!=='object'||Array.isArray(options)||
   Object.keys(options).some(key=>!OPTIONS.includes(key))||
   !Object.values(Object.getOwnPropertyDescriptors(options)).every(d=>'value' in d))
  fail('EXACT_SOURCE_OPTIONS_REQUIRED');
 const {row,previousEvents,signedEvent,attestation,signature,nowMs,
  enrollmentRoot,enrollmentOwnerUid,trustRoot,trustOwnerUid}=options;
 if(attestation?.version!==2)fail('ENROLLED_ATTESTATION_V2_REQUIRED');
 // Tests may override fixture paths only through the enrollment loader's
 // explicit Node-test guard. Operational paths/owner are fixed by that loader.
 const loaded=loadB00106V2LinuxEnrollment({
  ...(enrollmentRoot===undefined?{}:{root:enrollmentRoot}),
  ...(enrollmentOwnerUid===undefined?{}:{ownerUid:enrollmentOwnerUid}),
  ...(trustRoot===undefined?{}:{trustRoot}),
  ...(trustOwnerUid===undefined?{}:{trustOwnerUid})
 });
 const input={row,previousEvents,signedEvent,nowMs,
  ...(trustRoot===undefined?{}:{trustRoot}),
  ...(trustOwnerUid===undefined?{}:{trustOwnerUid})};
 const source=inspectB00106V2LinuxEvent13SourceComposition({
  ...input,attestation,signature,
  verifierPublicPem:loaded.verifierPublicPem,
  expectedVerifierKeySha256:loaded.enrollment.verifierKeySha256,
  expectedPrincipal:loaded.enrollment.principal,
  expectedUid:loaded.enrollment.uid,
  expectedHostIdentitySha256:loaded.enrollment.hostIdentitySha256,
  expectedEnrollmentSha256:loaded.enrollmentSha256
 });
 const plan=prepareB00106V2Event13InsertPlan(input);
 const nonceCandidate=prepareB00106V2LinuxCustodyNonceRecord({
  plan,attestation,signature,enrollment:loaded.enrollment,
  enrollmentSha256:loaded.enrollmentSha256
 });
 // Bind all independently computed digests before exposing a SQL proposal.
 if(source.trustManifestSha256!==loaded.trustManifestSha256||
  plan.trustManifestSha256!==loaded.trustManifestSha256||
  source.pinnedCustodianKeySha256!==loaded.enrollment.custodianKeySha256||
  plan.pinnedCustodianKeySha256!==loaded.enrollment.custodianKeySha256)
  fail('MIXED_TRUST_SNAPSHOT');
 if(nonceCandidate.record.attestationSha256!==source.linuxAttestationSha256||
  nonceCandidate.record.payloadSha256!==source.event13SignedPayloadSha256||
  nonceCandidate.record.custodianKeySha256!==source.pinnedCustodianKeySha256||
  nonceCandidate.record.sourceSha256!==source.sourceCommitSha256)
  fail('JOINT_DIGEST_BINDING_REQUIRED');
 return Object.freeze({
  kind:'B00106_LINUX_ENROLLED_EVENT13_SOURCE_PACKAGE_ONLY',
  enrollmentSha256:loaded.enrollmentSha256,
  trustManifestSha256:loaded.trustManifestSha256,
  linuxAttestationSha256:source.linuxAttestationSha256,
  event13SignedPayloadSha256:source.event13SignedPayloadSha256,
  enrollmentConfigurationChecked:true,
  separateEd25519SourceSignaturesChecked:true,
  hostAndEnrollmentClaimsCryptographicallyBound:true,
  fixtureMode:loaded.fixtureMode,
  plan,nonceCandidate,
  hostIdentityAuthenticated:false,signerOsPrincipalAuthenticated:false,
  privateKeyCustodyAuthenticated:false,noncePersisted:false,
  directTlsWriterAuthenticated:false,independentPostCommitReaderAuthenticated:false,
  actualEvent13Recorded:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsLease:false,grantsWorker:false,grantsResult:false,grantsAck:false,
  writesPerformed:0,
  releaseDecision:'NO_GO_HOST_CUSTODY_LIVE_NONCE_ADMISSION_AND_DB_RECEIPT_REQUIRED'
 });
}
