// B001-06 Linux custody: pure verification of signed source evidence.
// Configuration binding and valid signatures do not authorize live event13.
import {createHash, createPublicKey, verify} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

const fail=x=>{throw Error('B00106_LINUX_CUSTODY_'+x)};
const hash=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const keys=(o,required)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===required.slice().sort().join('|');
const FIELDS=['version','environment','platform','principal','uid','jobId','eventId',
 'purpose','sourceSha256','payloadSha256','custodianKeySha256','nonce','observedAt','expiresAt'];
const EVENT='B00106_V2_CUSTODIAN_EVENT13';
const PURPOSE='CST_DEV_B00106_EVENT13_LINUX_CUSTODY_ONLY_V1';
const DOMAIN='CST_DEV_B00106_LINUX_INDEPENDENT_OS_ATTESTATION_V1\n';
export const B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE=
 'CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2';
export const B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN=
 'CST_DEV_B00106_LINUX_ENROLLED_OS_ATTESTATION_V2\n';

/**
 * V1 remains a diagnostic source check. V2 additionally signs the host and
 * enrollment-configuration digests; expected values must come from the
 * root-controlled enrollment loader, never a browser claim.
 * Neither protocol proves that a process actually ran as the claimed UID.
 */
export function inspectB00106LinuxCustodyAttestation({attestation,signature,
 verifierPublicPem,expectedVerifierKeySha256,expectedCustodianKeySha256,
 expectedPayloadSha256,expectedSourceSha256,expectedPrincipal,expectedUid,
 expectedHostIdentitySha256,expectedEnrollmentSha256,nowMs}={}){
 const enrolled=attestation?.version===2;
 const fields=enrolled?[...FIELDS,'hostIdentitySha256','enrollmentSha256']:FIELDS;
 const purpose=enrolled?B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE:PURPOSE;
 const domain=enrolled?B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN:DOMAIN;
 if(!keys(attestation,fields)||![1,2].includes(attestation.version)||
  attestation.environment!=='CST-DEV'||attestation.platform!=='linux'||
  attestation.jobId!==B006_RECLAIM_BRIDGE||attestation.eventId!==EVENT||
  attestation.purpose!==purpose)fail('SCOPE');
 if(typeof expectedPrincipal!=='string'||!/^cst[a-z0-9_-]{3,60}$/.test(expectedPrincipal)||
  !Number.isSafeInteger(expectedUid)||expectedUid<=0||
  attestation.principal!==expectedPrincipal||attestation.uid!==expectedUid)
  fail('PRINCIPAL');
 if(![expectedVerifierKeySha256,expectedCustodianKeySha256,expectedPayloadSha256,
  expectedSourceSha256,attestation.sourceSha256,attestation.payloadSha256,
  attestation.custodianKeySha256].every(hex)||
  attestation.sourceSha256!==expectedSourceSha256||
  attestation.payloadSha256!==expectedPayloadSha256||
  attestation.custodianKeySha256!==expectedCustodianKeySha256)
  fail('HASH_BINDING');
 if(enrolled&&(![expectedHostIdentitySha256,expectedEnrollmentSha256,
   attestation.hostIdentitySha256,attestation.enrollmentSha256].every(hex)||
   attestation.hostIdentitySha256!==expectedHostIdentitySha256||
   attestation.enrollmentSha256!==expectedEnrollmentSha256))
  fail('ENROLLMENT_BINDING');
 if(!iso(attestation.observedAt)||!iso(attestation.expiresAt)||
  !Number.isSafeInteger(nowMs)||nowMs<=0||
  Date.parse(attestation.observedAt)>nowMs+5000||
  nowMs-Date.parse(attestation.observedAt)>90000||
  Date.parse(attestation.expiresAt)<=nowMs||
  Date.parse(attestation.expiresAt)<=Date.parse(attestation.observedAt)||
  Date.parse(attestation.expiresAt)-Date.parse(attestation.observedAt)>90000)
  fail('FRESHNESS');
 if(typeof attestation.nonce!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(attestation.nonce)||
  Buffer.from(attestation.nonce,'base64url').length!==32||
  Buffer.from(attestation.nonce,'base64url').toString('base64url')!==attestation.nonce)
  fail('NONCE');
 // createPublicKey also accepts a private PEM; enforce public-only input first.
 if(typeof verifierPublicPem!=='string'||verifierPublicPem.length>4096||
  !/^-----BEGIN PUBLIC KEY-----\r?\n(?:[A-Za-z0-9+/=]+\r?\n)+-----END PUBLIC KEY-----\r?\n?$/.test(verifierPublicPem))
  fail('VERIFIER_KEY');
 let key;
 try {key=createPublicKey(verifierPublicPem)}catch{fail('VERIFIER_KEY')}
 if(key.asymmetricKeyType!=='ed25519'||hash(key.export({format:'der',type:'spki'}))!==expectedVerifierKeySha256||
  expectedVerifierKeySha256===expectedCustodianKeySha256)
  fail('INDEPENDENT_KEY_PIN');
 if(typeof signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signature))fail('SIGNATURE_FORMAT');
 const sig=Buffer.from(signature,'base64url');
 if(sig.length!==64||sig.toString('base64url')!==signature)fail('SIGNATURE_FORMAT');
 const signedBytes=Buffer.from(domain+canonicalJson(attestation)+'\n','utf8');
 if(!verify(null,signedBytes,key,sig))fail('SIGNATURE');
 return Object.freeze({
  kind:'B00106_LINUX_CUSTODY_SOURCE_PRECHECK_ONLY',
  attestationSha256:hash(signedBytes),
  independentVerifierSignatureValid:true,
  linuxPrincipalClaimBound:true,
  ...(enrolled?{hostAndEnrollmentClaimsCryptographicallyBound:true,
    hostIdentitySha256:attestation.hostIdentitySha256,
    enrollmentSha256:attestation.enrollmentSha256}:{}),
  principalAuthenticatedByHost:false,
  noncePersisted:false,
  custodianPrivateKeyPossessionAuthenticated:false,
  databaseWriterAuthenticated:false,
  databaseReaderAuthenticated:false,
  event13Written:false,ownerApproved:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO_LIVE_HOST_ENROLLMENT_AND_DB_RECEIPT_REQUIRED'
 });
}
