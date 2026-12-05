// CST-DEV B001-06: passive binding of an existing signed app-JWT Owner
// session's claims to the prospective signed Owner-issuer event (event 14).
// The caller must obtain the user from the existing JWT middleware. This
// pure function cannot itself verify the JWT, current DB identity, nonce
// consumption or any consent issuance. All actions remain denied.
import {hasRecentVerifiedGpt02DevGoogleOperator} from './gpt02-google-auth-gate.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {V2_SCOPE,V2_OWNER_KIND,V2_OWNER_EVENT_ID,
 V2_CUSTODIAN_KIND,V2_CUSTODIAN_EVENT_ID}
 from './b00106-postnative-v2-contract.mjs';
import {b00106V2CustodianReceiptSha256,
 inspectB00106V2SignedConsent} from
 './b00106-postnative-v2-signed-consent.mjs';

const fail=reason=>{throw Error('B00106_V2_OWNER_SESSION_'+reason)};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const iso=value=>typeof value==='string'&&
 Number.isFinite(Date.parse(value))&&
 new Date(value).toISOString()===value;

/**
 * This is NOT an approval or signed-JWT verification endpoint. The existing
 * authenticated requireAuth middleware must supply the session. A real
 * release still requires an independently authenticated database reader,
 * signed consent verifier and durable one-shot producer CAS.
 */
export function inspectB00106V2OwnerSessionClaims({
 user,events,now,env=process.env
}={}){
 if(!Number.isSafeInteger(now)||now<0||!Array.isArray(events)||
    events.length!==14)
  fail('EXACT_FOURTEEN_EVENTS_REQUIRED');
 if(!hasRecentVerifiedGpt02DevGoogleOperator(user,env,now))
  fail('RECENT_SIGNED_APP_SESSION_REQUIRED');
 if(user.companyId!==null&&user.companyId!=='default')
  fail('WRONG_COMPANY');
 const custodian=events[12],owner=events[13];
 if(!custodian||!owner||
    custodian.kind!==V2_CUSTODIAN_KIND||
    custodian.event_id!==V2_CUSTODIAN_EVENT_ID||
    owner.kind!==V2_OWNER_KIND||
    owner.event_id!==V2_OWNER_EVENT_ID||
    owner.sender!=='OWNER'||
    custodian.sender!=='cst-dev-independent-source-verifier')
  fail('EXACT_TWO_PARTY_EVENT_SEQUENCE_REQUIRED');
 const payload=owner.payload,auth=payload?.authProof;
 if(payload?.scope!==V2_SCOPE||
    String(user.id)!==String(payload.ownerId)||
    !UUID.test(payload.ownerAuthSupabaseId??'')||
    user.authSupabaseId.toLowerCase()!==
      payload.ownerAuthSupabaseId.toLowerCase()||
    !Number.isSafeInteger(payload.ownerAuthVerifiedAt)||
    payload.ownerAuthVerifiedAt!==user.authVerifiedAt||
    payload.custodianReceiptId!==custodian.id||
    payload.custodianReceiptSha256!==
      b00106V2CustodianReceiptSha256(custodian)||
    !auth||typeof auth.nonce!=='string'||
    auth.nonce!==custodian.payload?.authProof?.nonce||
    !iso(auth.issuedAt)||!iso(auth.expiresAt))
  fail('OWNER_IDENTITY_OR_RECEIPT_BINDING_CHANGED');
 const issued=Date.parse(auth.issuedAt),
  expires=Date.parse(auth.expiresAt),
  custodianAt=Date.parse(custodian.received_at),
  ownerAt=Date.parse(owner.received_at);
 if(!Number.isFinite(custodianAt)||!Number.isFinite(ownerAt)||
    issued<custodianAt||ownerAt<issued||
    issued+5000<user.authVerifiedAt||
    issued>now+5000||expires<=now||
    expires-issued>120000||expires<=issued||
    now-custodianAt>120000||now-ownerAt>120000)
  fail('OWNER_CONSENT_CHRONOLOGY_INVALID');
 // Never claim independent Owner authentication on a raw user object:
 // JWT signature and live auth/users status are not checked in this module.
 return Object.freeze({
  kind:'B00106_V2_OWNER_SESSION_CLAIMS_PRECHECK',
  bridgeJobId:B006_RECLAIM_BRIDGE,
  ownerJwtClaimFieldsMatched:true,
  ownerJwtSignatureVerifiedByThisModule:false,
  ownerIssuerSignatureVerified:false,
  ownerSessionAuthenticated:false,
  independentDbAuthenticated:false,
  producerCasAuthenticated:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_V2_SIGNED_JWT_AND_DB_CAS_NOT_BOUND'
 });
}

/**
 * Combined read-only source precheck. Both the signed event payload and the
 * current signed-app-JWT *claim fields* must match. This cannot validate the
 * JWT signature or live Auth database: only the existing requireAuth
 * middleware and a separate scoped DB reader may supply those assurances.
 * No user input can turn this result into a producer authorization.
 */
export function inspectB00106V2OwnerSignedPreflight({
 user,events,row,now,env=process.env,trustRoot,trustOwnerUid
}={}){
 const signed=inspectB00106V2SignedConsent({
  row,events,now,...(trustRoot===undefined?{}:{trustRoot}),
  ...(trustOwnerUid===undefined?{}:{trustOwnerUid})
 });
 const matched=inspectB00106V2OwnerSessionClaims({user,events,now,env});
 if(signed.kind!=='B00106_V2_SIGNED_TWO_PARTY_SOURCE_PRECHECK'||
    signed.signedPayloadsVerified!==true||
    signed.grantsClaim!==false||
    matched.ownerJwtClaimFieldsMatched!==true||
    matched.grantsClaim!==false)
  fail('TWO_PARTY_PRECHECK_NOT_VERIFIED');
 return Object.freeze({
  kind:'B00106_V2_COMBINED_OWNER_SOURCE_PRECHECK',
  signedTwoPartySourceVerified:true,
  ownerJwtClaimFieldsMatched:true,
  ownerIssuerSignedCustodianReceiptSha256:
   signed.ownerIssuerSignedCustodianReceiptSha256,
  ownerJwtSignatureVerifiedByThisModule:false,
  ownerSessionAuthenticated:false,
  independentDbAuthenticated:false,
  producerCasAuthenticated:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_V2_OWNER_JWT_AND_DB_CAS_NOT_BOUND'
 });
}
