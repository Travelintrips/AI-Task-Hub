// B001-06 CST-DEV: source-only joint precheck for signed event13 + independent
// Linux verifier. No key enrollment, signer service, DB connection or dispatch.
// Source signatures do NOT authenticate a Linux OS principal or DB writer.
import {createHash} from 'node:crypto';
import {loadB00106V2ConsentTrust}
 from './b00106-postnative-v2-signed-consent.mjs';
import {prepareB00106V2Event13InsertPlan}
 from './b00106-v2-event13-insert-plan.mjs';
import {inspectB00106LinuxCustodyAttestation}
 from './b00106-v2-linux-custody-attestation.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const reject=x=>{throw Error('B00106_LINUX_EVENT13_SOURCE_COMPOSITION_'+x)};

/**
 * No live principal overrides, synthetic-claim authorization, SQL operations
 * or "approved" output. A future admission caller must obtain verifier trust
 * from a root-controlled independent enrollment and prove real host identity,
 * one-shot nonce persistence, direct-TLS writer and independent DB readback.
 */
export function inspectB00106V2LinuxEvent13SourceComposition({
 row,previousEvents,signedEvent,nowMs,trustRoot,trustOwnerUid,
 attestation,signature,verifierPublicPem,expectedVerifierKeySha256,
 expectedPrincipal,expectedUid,expectedHostIdentitySha256,expectedEnrollmentSha256
}={}){
 const trust=loadB00106V2ConsentTrust({
  ...(trustRoot===undefined?{}:{root:trustRoot}),
  ...(trustOwnerUid===undefined?{}:{ownerUid:trustOwnerUid})
 });
 if(trust?.kind!=='B00106_V2_CONSENT_ROOT_TRUST'||
    trust.noPrivateKeys!==true)
  reject('EXACT_PINNED_TRUST_REQUIRED');
 const candidate=prepareB00106V2Event13InsertPlan({
  row,previousEvents,signedEvent,nowMs,
  ...(trustRoot===undefined?{}:{trustRoot}),
  ...(trustOwnerUid===undefined?{}:{trustOwnerUid})
 });
 if(candidate.signatureCheckedAgainstPinnedPublicKey!==true||
    candidate.historicalTwelveChecked!==true||
    candidate.writesPerformed!==0||candidate.grantsClaim!==false)
  reject('EXACT_EVENT13_SOURCE_REQUIRED');
 if(typeof attestation?.nonce!=='string'||
    attestation.nonce===signedEvent?.payload?.authProof?.nonce)
  reject('INDEPENDENT_NONCE_DOMAIN_REQUIRED');
 const custodianKeySha256=sha(
  trust.publicKeys.custodian.export({format:'der',type:'spki'}));
 // Bind Linux attestation to the exact signed event13 bytes and the source
 // commit already pinned by root-owned trust, never caller-supplied hashes.
 if(candidate.trustManifestSha256!==trust.manifestSha256||
    candidate.pinnedCustodianKeySha256!==custodianKeySha256)
  reject('MIXED_TRUST_SNAPSHOT');
 const pinnedSourceCommitDigest=sha(trust.sourceCommit);
 const independent=inspectB00106LinuxCustodyAttestation({
  attestation,signature,verifierPublicPem,expectedVerifierKeySha256,
  expectedCustodianKeySha256:custodianKeySha256,
  expectedPayloadSha256:candidate.signedPayloadSha256,
  expectedSourceSha256:pinnedSourceCommitDigest,
  expectedPrincipal,expectedUid,expectedHostIdentitySha256,expectedEnrollmentSha256,nowMs
 });
 if(independent.independentVerifierSignatureValid!==true||
    independent.principalAuthenticatedByHost!==false||
    independent.noncePersisted!==false||independent.event13Written!==false||
    independent.grantsClaim!==false)
  reject('NONAUTHORIZING_INDEPENDENT_SOURCE_REQUIRED');
 return Object.freeze({
  kind:'B00106_LINUX_EVENT13_DUAL_SOURCE_PRECHECK_ONLY',
  bridgeJobId:candidate.bridgeJobId,
  eventId:candidate.eventId,
  event13SignedPayloadSha256:candidate.signedPayloadSha256,
  pinnedCustodianKeySha256:custodianKeySha256,
  trustManifestSha256:trust.manifestSha256,
  sourceCommitSha256:pinnedSourceCommitDigest,
  linuxAttestationSha256:independent.attestationSha256,
  separateEd25519ProofsChecked:true,
  hostIdentityIndependentlyAuthenticated:false,
  pinnedLinuxVerifierEnrollmentAuthenticated:false,
  noncePersisted:false,
  custodianPrivateKeyPossessionAuthenticatedByOs:false,
  independentTlsDbWriterAuthenticated:false,
  independentPostCommitReaderAuthenticated:false,
  actualEvent13Recorded:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_LINUX_HOST_ENROLLMENT_NONCE_AND_DB_RECEIPT_REQUIRED'
 });
}
