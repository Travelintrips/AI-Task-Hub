// B001-06 Linux custody: pure, source-only verification of independent OS evidence.
// A signed statement is NOT sufficient to authorize a live event13 or Owner OTP.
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

/**
 * Independent verifier must use a separately pinned trust root, not a caller
 * supplied boolean. Operational enrollment, trusted clock, replay registry,
 * direct TLS writer/reader and actual receipt still require separate gates.
 */
export function inspectB00106LinuxCustodyAttestation({attestation,signature,
 verifierPublicPem,expectedVerifierKeySha256,expectedCustodianKeySha256,
 expectedPayloadSha256,expectedSourceSha256,expectedPrincipal,expectedUid,
 nowMs}={}){
 if(!keys(attestation,FIELDS)||attestation.version!==1||
  attestation.environment!=='CST-DEV'||attestation.platform!=='linux'||
  attestation.jobId!==B006_RECLAIM_BRIDGE||attestation.eventId!==EVENT||
  attestation.purpose!==PURPOSE)fail('SCOPE');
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
 if(!iso(attestation.observedAt)||!iso(attestation.expiresAt)||
  !Number.isSafeInteger(nowMs)||nowMs<=0||
  Date.parse(attestation.observedAt)>nowMs+5000||
  nowMs-Date.parse(attestation.observedAt)>90000||
  Date.parse(attestation.expiresAt)<=nowMs||
  Date.parse(attestation.expiresAt)-Date.parse(attestation.observedAt)>90000)
  fail('FRESHNESS');
 if(typeof attestation.nonce!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(attestation.nonce)||
  Buffer.from(attestation.nonce,'base64url').length!==32||
  Buffer.from(attestation.nonce,'base64url').toString('base64url')!==attestation.nonce)
  fail('NONCE');
 let key;
 try {key=createPublicKey(verifierPublicPem)}catch{fail('VERIFIER_KEY')}
 if(key.asymmetricKeyType!=='ed25519'||hash(key.export({format:'der',type:'spki'}))!==expectedVerifierKeySha256||
  expectedVerifierKeySha256===expectedCustodianKeySha256)
  fail('INDEPENDENT_KEY_PIN');
 if(typeof signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signature))fail('SIGNATURE_FORMAT');
 const sig=Buffer.from(signature,'base64url');
 if(sig.length!==64||sig.toString('base64url')!==signature)fail('SIGNATURE_FORMAT');
 const signedBytes=Buffer.from(DOMAIN+canonicalJson(attestation)+'\n','utf8');
 if(!verify(null,signedBytes,key,sig))fail('SIGNATURE');
 return Object.freeze({
  kind:'B00106_LINUX_CUSTODY_SOURCE_PRECHECK_ONLY',
  attestationSha256:hash(signedBytes),
  independentVerifierSignatureValid:true,
  linuxPrincipalClaimBound:true,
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
