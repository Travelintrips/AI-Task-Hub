// CST-DEV B001-06: PURE, NO-EFFECT signed custodian event13 admission.
// Reuses existing 12-event lineage, pinned V2 Ed25519 public trust, and exact
// signing-byte contract. Neither a filesystem report nor a model statement
// authenticates the signer's host OS principal (Linux or Windows).
// Never writes to the database.
import {createHash,verify as verifyEd25519} from 'node:crypto';
import {inspectPostnativeV2,V2_CUSTODIAN_KIND,V2_CUSTODIAN_EVENT_ID}
 from './b00106-postnative-v2-contract.mjs';
import {b00106V2ConsentSigningBytes,loadB00106V2ConsentTrust}
 from './b00106-postnative-v2-signed-consent.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

const fail=code=>{throw Error('B00106_V2_CUSTODIAN_EVENT13_ADMISSION_'+code)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const ISO=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&
  new Date(s).toISOString()===s;
const PROVISIONAL='00000000-0000-4000-8000-000000000013';
const SENDER='cst-dev-independent-source-verifier';
const AUTH=['version','nonce','issuedAt','expiresAt','signature'];

/**
 * Pre-insert check only. Real caller MUST additionally prove:
 * - signer process OS principal and independent reviewer source provenance,
 * - direct TLS/least-privilege writer identity (NOT SET ROLE),
 * - fresh dedicated RLS reader snapshot from live CST-DEV,
 * - unique immutable event write + independent post-COMMIT readback.
 * NO synthetic trust roots or user-supplied role overriding in live runtime.
 */
export function inspectB00106SignedCustodianEvent13Admission({
 row,previousEvents,signedEvent,nowMs,trustRoot,trustOwnerUid
}={}){
 if(!Number.isSafeInteger(nowMs)||nowMs<=0||
    !Array.isArray(previousEvents)||previousEvents.length!==12)
  fail('EXACT_TWELVE_HISTORICAL_EVENTS_REQUIRED');
 if(!exact(signedEvent,['event_id','kind','sender','payload'])||
    signedEvent.event_id!==V2_CUSTODIAN_EVENT_ID||
    signedEvent.kind!==V2_CUSTODIAN_KIND||
    signedEvent.sender!==SENDER||
    !signedEvent.payload||typeof signedEvent.payload!=='object'||
    Array.isArray(signedEvent.payload))
  fail('EXACT_EVENT13_SCOPE_REQUIRED');
 const auth=signedEvent.payload.authProof;
 if(!exact(auth,AUTH)||auth.version!==1||!ISO(auth.issuedAt)||
    !ISO(auth.expiresAt))
  fail('SIGNED_PROOF_SHAPE_REQUIRED');
 const issued=Date.parse(auth.issuedAt),expiry=Date.parse(auth.expiresAt);
 if(issued>nowMs+5000||nowMs-issued>120000||
    expiry<=nowMs||expiry<=issued||expiry-issued>120000)
  fail('FRESH_SIGNING_WINDOW_REQUIRED');
 if(typeof auth.signature!=='string'||
    !/^[A-Za-z0-9_-]{86}$/.test(auth.signature))
  fail('CANONICAL_ED25519_SIGNATURE_REQUIRED');
 const signature=Buffer.from(auth.signature,'base64url');
 if(signature.length!==64||signature.toString('base64url')!==auth.signature)
  fail('CANONICAL_ED25519_SIGNATURE_REQUIRED');
 // Verify the PRE-EXISTING signed legacy chain and the fresh 13th-event
 // structural candidate without claiming that a synthetic id/timestamp
 // is a genuine PostgreSQL receipt. The real DB supplies those on INSERT.
 const preliminary=inspectPostnativeV2({row,events:previousEvents,now:nowMs});
 if(preliminary.readiness!=='V2_NEW_TWO_PARTY_REVIEW_REQUIRED'||
    preliminary.grantsClaim!==false)
  fail('EXPIRED_LEGACY_TWELVE_REQUIRED');
 const preview={...signedEvent,id:PROVISIONAL,
  received_at:new Date(nowMs).toISOString()};
 const structural=inspectPostnativeV2({row,
  events:[...previousEvents,preview],now:nowMs});
 if(structural.readiness!=='V2_OWNER_RECEIPT_REQUIRED'||
    structural.grantsClaim!==false)
  fail('FRESH_THIRTEENTH_LINEAGE_REQUIRED');
 const trust=loadB00106V2ConsentTrust({
  ...(trustRoot===undefined?{}:{root:trustRoot}),
  ...(trustOwnerUid===undefined?{}:{ownerUid:trustOwnerUid})
 });
 if(trust?.kind!=='B00106_V2_CONSENT_ROOT_TRUST'||
    trust.noPrivateKeys!==true)
  fail('PINNED_CUSTODIAN_PUBLIC_TRUST_REQUIRED');
 const bytes=b00106V2ConsentSigningBytes('custodian',signedEvent);
 if(!verifyEd25519(null,bytes,trust.publicKeys.custodian,signature))
  fail('ED25519_SIGNATURE_INVALID');
 return Object.freeze({
  kind:'B00106_SIGNED_CUSTODIAN_EVENT13_SOURCE_PRECHECK_ONLY',
  bridgeJobId:B006_RECLAIM_BRIDGE,sourceCommit:trust.sourceCommit,
  custodianSigningPayloadSha256:sha(bytes),
  trustManifestSha256:trust.manifestSha256,
  pinnedCustodianKeySha256:sha(trust.publicKeys.custodian.export({format:'der',type:'spki'})),
  signedCandidateEventId:signedEvent.event_id,
  previousEventCount:12,
  syntheticPreviewReceiptWasPersisted:false,
  historicalLineageChecked:true,
  custodianEd25519SignatureVerified:true,
  rootPinnedIndependentPublicKeysVerified:true,
  osSignerTokenIndependentlyAuthenticated:false,
  independentDatabaseReaderAuthenticated:false,
  databaseWriterPrincipalAuthenticated:false,
  actualEvent13Recorded:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsLease:false,grantsWorker:false,grantsAck:false,
  writesPerformed:0,
  releaseDecision:'NO_GO_OS_CUSTODY_DB_EVENT13_NOT_ATTESTED'
 });
}
