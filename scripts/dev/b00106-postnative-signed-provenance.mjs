// CST-DEV B001-06: independent Ed25519 provenance verification, source-only.
// The production trust anchors must be supplied by a separately reviewed,
// server-owned manifest. NEVER accept a public key/pin from the evidence body.
// This is NOT a route, signer, worker result, claim or receiver ACK.
import {createHash,createPublicKey,timingSafeEqual,verify as edVerify} from 'node:crypto';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {verifyPostnativeEvidenceBinding} from './b00106-postnative-evidence-binding.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from
 '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE} from
 '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

const fail=reason=>{throw Error('B00106_POSTNATIVE_SIGNED_PROVENANCE_'+reason)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...keys].sort().join('|');
const iso=x=>typeof x==='string'&&
 /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)&&
 Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const ROLES=Object.freeze({
 native:'B00106_POSTNATIVE_NATIVE_OBSERVER_ATTESTATION_V1',
 custodian:'B00106_POSTNATIVE_DB_CUSTODIAN_ATTESTATION_V1'
});
const DOMAINS=Object.freeze({
 native:'CST_DEV_B00106_POSTNATIVE_NATIVE_OBSERVER_V1\n',
 custodian:'CST_DEV_B00106_POSTNATIVE_DB_CUSTODIAN_V1\n'
});
const CLAIM_FIELDS=Object.freeze([
 'kind','version','environment','sourceCommit','batchId','bridgeJobId',
 'jobKey','generationId','oldNativeRunId','newNativeRunId',
 'claimReceiptId','leaseFenceSha256','rootReleaseSha256',
 'releaseReadbackSha256','observationSha256','trajectorySha256',
 'witnessSha256','currentDbReadbackSha256','nonce','issuedAt','expiresAt'
]);

/**
 * Sign only the immutable claim/receipt facts, not clock_timestamp(). The
 * independent server reader must *separately* prove a fresh observedAt.
 * Without this, two genuine read-only reads can never yield the same SHA.
 * The field is kept for compatibility with the source-only V1 envelope.
 */
export function postnativeStableDbReadbackSha256(db){
 if(!db||typeof db!=='object'||Array.isArray(db)||
    !iso(db.observedAt)||!Number.isFinite(Date.parse(db.leaseUntil)))
   fail('DB_READBACK_TIMESTAMP_INVALID');
 const {observedAt,...claimFacts}=db;
 return sha(canonicalBytes(claimFacts));
}

export function postnativeSignedBytes(role,claims){
 if(!Object.hasOwn(ROLES,role)||!exact(claims,CLAIM_FIELDS)||
    claims.kind!==ROLES[role]||claims.version!==1||
    claims.environment!=='CST-DEV'||claims.sourceCommit!==POSTNATIVE_SOURCE||
    claims.batchId!==B006_RECLAIM_BATCH||
    claims.bridgeJobId!==B006_RECLAIM_BRIDGE||
    claims.jobKey!=='B001-06'||claims.oldNativeRunId!==POSTNATIVE_RUN||
    typeof claims.nonce!=='string'||!/^[A-Za-z0-9_-]{24,80}$/.test(claims.nonce)||
    ['leaseFenceSha256','rootReleaseSha256','releaseReadbackSha256',
     'observationSha256','trajectorySha256','witnessSha256',
     'currentDbReadbackSha256'].some(k=>!hash(claims[k]))||
    !iso(claims.issuedAt)||!iso(claims.expiresAt))
   fail('SIGNED_CLAIMS_NOT_CANONICAL_OR_SCOPED');
 // Explicit domain separation makes a custodian signature invalid for native.
 const ordered=Object.fromEntries(CLAIM_FIELDS.map(k=>[k,claims[k]]));
 return Buffer.from(DOMAINS[role]+JSON.stringify(ordered)+'\n','utf8');
}
function pinnedSigner(spec){
 if(!exact(spec,['publicKeyPem','spkiSha256'])||
    typeof spec.publicKeyPem!=='string'||!hash(spec.spkiSha256))
   fail('SERVER_PIN_REQUIRED');
 let key;
 try{key=createPublicKey(spec.publicKeyPem)}
 catch{fail('SERVER_PUBLIC_KEY_INVALID')}
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')
   fail('ED25519_PUBLIC_KEY_REQUIRED');
 const fingerprint=createHash('sha256').update(
   key.export({format:'der',type:'spki'})).digest();
 if(!timingSafeEqual(fingerprint,Buffer.from(spec.spkiSha256,'hex')))
   fail('SERVER_PIN_MISMATCH');
 return Object.freeze({key,fingerprint:spec.spkiSha256});
}
function verifyEnvelope(role,envelope,pin,expected,now,after,leaseUntil){
 if(!exact(envelope,['claims','signature'])||
    typeof envelope.signature!=='string'||
    !/^[A-Za-z0-9_-]{86}$/.test(envelope.signature))
   fail('MISSING_OR_UNTRUSTED_SIGNATURE');
 const c=envelope.claims,bytes=postnativeSignedBytes(role,c);
 for(const [k,v] of Object.entries(expected))
   if(c[k]!==v)fail('SIGNED_EVIDENCE_OR_LEASE_MISMATCH');
 if(c.issuedAt!==expected.issuedAt||c.expiresAt!==expected.expiresAt)
   fail('SIGNATURE_PAIR_CLOCK_MISMATCH');
 const issued=Date.parse(c.issuedAt),expiry=Date.parse(c.expiresAt);
 if(issued<after||issued>now+5000||expiry<=issued||
    expiry-issued>120000||expiry<=now||
    issued>=leaseUntil||now>=leaseUntil)
   fail('SIGNATURE_OR_LEASE_EXPIRED');
 const sig=Buffer.from(envelope.signature,'base64url');
 if(sig.length!==64||sig.toString('base64url')!==envelope.signature||
    !edVerify(null,bytes,pin.key,sig))
   fail('SIGNATURE_INVALID');
 return sha(bytes);
}

/**
 * Recompute ALL structural native/OS/DB bindings before verifying separately
 * signed native observer and database custodian receipts. Does not attest
 * the runtime principal, consume a nonce, or authorize recording WORKER_FAILED.
 */
export function verifyPostnativeSignedProvenance({
 bundle,nativeAttestation,custodianAttestation,trustedPins,now=Date.now()
}={}){
 if(!Number.isSafeInteger(now)||now<0)fail('TRUSTED_CLOCK_REQUIRED');
 const cross=verifyPostnativeEvidenceBinding({...bundle,now});
 if(cross.kind!=='B00106_POSTNATIVE_EVIDENCE_CROSS_BOUND'||
    cross.classification!=='PROVISIONAL_FAILURE_NOT_AUTHENTICATED'||
    cross.modelOutcome!=='FAILED'||cross.observedNativeExecExitCode!==65||
    cross.claimLeaseActiveAtInspection!==true||cross.releaseDecision!=='NO_GO')
   fail('NATIVE_FAILURE_NOT_PROVEN');
 const ins=JSON.parse(bundle.instructionBytes.toString('utf8'));
 const obs=bundle.observation,db=bundle.currentDbReadback;
 if(obs.forensicReadbackAfterLease!==false||obs.provisionalFailure!==true)
   fail('INELIGIBLE_FORENSIC_ONLY_OBSERVATION');
 if(!exact(trustedPins,['native','custodian']))
   fail('INDEPENDENT_SERVER_TRUST_PINS_REQUIRED');
 const native=pinnedSigner(trustedPins.native);
 const custodian=pinnedSigner(trustedPins.custodian);
 if(native.fingerprint===custodian.fingerprint)
   fail('INDEPENDENT_SIGNER_KEYS_REQUIRED');
 const first=nativeAttestation?.claims,second=custodianAttestation?.claims;
 if(!first||!second||first.nonce!==second.nonce||
    first.issuedAt!==second.issuedAt||first.expiresAt!==second.expiresAt)
   fail('TWO_PARTY_RECEIPT_CHALLENGE_MISMATCH');
 const expected={
  version:1,environment:'CST-DEV',sourceCommit:POSTNATIVE_SOURCE,
  batchId:B006_RECLAIM_BATCH,bridgeJobId:B006_RECLAIM_BRIDGE,
  jobKey:'B001-06',generationId:cross.generationId,
  oldNativeRunId:POSTNATIVE_RUN,newNativeRunId:obs.newNativeRunId,
  claimReceiptId:db.claimReceiptId,leaseFenceSha256:db.leaseFenceSha256,
  rootReleaseSha256:ins.release.rootReleaseSha256,
  releaseReadbackSha256:sha(bundle.releaseReadbackBytes),
  observationSha256:sha(canonicalBytes(obs)),
  trajectorySha256:sha(canonicalBytes(bundle.trajectory)),
  witnessSha256:sha(bundle.witnessBytes),
  currentDbReadbackSha256:postnativeStableDbReadbackSha256(db),
  nonce:first.nonce,issuedAt:first.issuedAt,expiresAt:first.expiresAt
 };
 const lease=Date.parse(db.leaseUntil);
 if(!Number.isFinite(lease)||!Number.isFinite(Date.parse(obs.observedAt)))
   fail('UNVERIFIED_OBSERVATION_CLOCK');
 const earliest=Date.parse(obs.observedAt);
 const nativeProof=verifyEnvelope('native',nativeAttestation,native,
   {...expected,kind:ROLES.native},now,earliest,lease);
 const custodianProof=verifyEnvelope('custodian',custodianAttestation,custodian,
   {...expected,kind:ROLES.custodian},now,earliest,lease);
 return Object.freeze({
  kind:'B00106_POSTNATIVE_SIGNED_PROVENANCE_REVIEW',
  generationId:cross.generationId,
  nativeObserverSignatureVerified:true,
  independentCustodianSignatureVerified:true,
  distinctPinnedSignerKeysVerified:true,
  nativeSigningBytesSha256:nativeProof,
  custodianSigningBytesSha256:custodianProof,
  leaseActiveAtInspection:true,
  serverDedicatedDbPrincipalVerified:false,
  nonceAtomicallyConsumed:false,
  workerFailureAccepted:false,
  receiverAckVerified:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
