// CST-DEV B001-06: prepare ONLY canonical unsigned custodian bytes for the
// existing Windows signer. Pure computation: no key, OS impersonation, DB, IO,
// event13 insert, Owner consent, claim, Worker or ACK. Not an authorization.
import {createHash} from 'node:crypto';
import {inspectPostnativeV2,V2_SCOPE,V2_CUSTODIAN_KIND,V2_CUSTODIAN_EVENT_ID}
 from './b00106-postnative-v2-contract.mjs';
import {POSTNATIVE_IMMUTABLE,POSTNATIVE_RUN}
 from './b00106-postnative-recovery.mjs';
import {b00106V2ConsentSigningBytes}
 from './b00106-postnative-v2-signed-consent.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

const fail=code=>{throw Error('B00106_V2_SIGNER_SOURCE_PREP_'+code)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const validIso=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&
 new Date(s).toISOString()===s;

/** A caller must supply a *real*, independent device observation. This helper
 * must not fabricate it by setting deviceObservedAt=now.
 * A result is deliberately UNSIGNED; it cannot pass event13 RLS.
 */
export function prepareB00106UnsignedEvent13Source({
 row,events,nowMs,nonceBase64url,deviceObservedAt
}={}){
 if(!Number.isSafeInteger(nowMs)||nowMs<=0||!Array.isArray(events)||
    events.length!==12||row?.id!==B006_RECLAIM_BRIDGE)
   fail('EXACT_UNCLAIMED_HISTORICAL_TWELVE_REQUIRED');
 const check=inspectPostnativeV2({row,events,now:nowMs});
 if(check.readiness!=='V2_NEW_TWO_PARTY_REVIEW_REQUIRED'||
    check.grantsClaim!==false)
   fail('EXPIRED_TWO_PARTY_REVIEW_REQUIRED');
 if(typeof nonceBase64url!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(nonceBase64url))
   fail('CRYPTOGRAPHIC_256_BIT_NONCE_REQUIRED');
 const nonce=Buffer.from(nonceBase64url,'base64url');
 if(nonce.length!==32||nonce.toString('base64url')!==nonceBase64url||
    nonce.every(byte=>byte===nonce[0]))
   fail('CRYPTOGRAPHIC_256_BIT_NONCE_REQUIRED');
 if(!validIso(deviceObservedAt)||
    Date.parse(deviceObservedAt)>nowMs+5000||
    nowMs-Date.parse(deviceObservedAt)>120000)
   fail('FRESH_INDEPENDENT_DEVICE_OBSERVATION_REQUIRED');
 const third=events[7],previous=events[10],owner=events[11];
 if(!third?.event_id?.startsWith('claimed:')||
    typeof previous?.payload?.evidenceSha256!=='string')
   fail('PREVIOUS_CUSTODIAN_OR_CLAIM_MISSING');
 const issuedAt=new Date(nowMs).toISOString();
 const expiresAt=new Date(nowMs+90000).toISOString();
 const unsignedEvent={
  event_id:V2_CUSTODIAN_EVENT_ID,kind:V2_CUSTODIAN_KIND,
  sender:'cst-dev-independent-source-verifier',
  payload:{...POSTNATIVE_IMMUTABLE,scope:V2_SCOPE,
   previousCustodianReceiptId:previous.id,
   previousOwnerReceiptId:owner.id,
   thirdClaimReceiptId:third.id,
   thirdFenceSha256:sha(third.event_id.slice('claimed:'.length)),
   nativeRunId:POSTNATIVE_RUN,
   evidenceSha256:previous.payload.evidenceSha256,
   deviceObservedAt,
   authProof:{version:1,nonce:nonceBase64url,issuedAt,expiresAt,
    signature:''}}
 };
 // This exact unsigned structure is for the true Windows signer. A later
 // independently checked 86-character Ed25519 signature must replace ''.
 const signingBytes=b00106V2ConsentSigningBytes('custodian',unsignedEvent);
 return Object.freeze({
  kind:'B00106_CUSTODIAN_EVENT13_UNSIGNED_SOURCE_ONLY',
  bridgeJobId:B006_RECLAIM_BRIDGE,
  unsignedEvent,signingBytes,
  signingPayloadSha256:sha(signingBytes),
  historicEventCount:12,
  osCustodianAuthenticated:false,
  cryptographicSignaturePresent:false,
  databaseWriterEnabled:false,event13Recorded:false,
  ownerApproved:false,grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO_SIGNER_AND_DB_WRITER_REQUIRED'
 });
}
