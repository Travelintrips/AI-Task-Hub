// CST-DEV B001-06: source-only signed v2 custodian / Owner-issuer proof check.
// Does NOT issue a receipt, authenticate a Google/OTP session, read DB, or claim.
// Production public keys must be independently provisioned into root-owned files.
import {constants,openSync,readFileSync,fstatSync,closeSync,lstatSync,realpathSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {createHash,createPublicKey,timingSafeEqual,verify} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {inspectPostnativeV2,V2_CUSTODIAN_KIND,V2_OWNER_KIND,
 V2_CUSTODIAN_EVENT_ID,V2_OWNER_EVENT_ID} from './b00106-postnative-v2-contract.mjs';

export const B00106_V2_CONSENT_TRUST_ROOT='/etc/ai-task/b00106-v2-consent-trust';
const deny=reason=>{throw Error('B00106_V2_SIGNED_CONSENT_'+reason)};
const same=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...keys].sort().join('|');
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&
 new Date(v).toISOString()===v;
const roles=Object.freeze({
 custodian:{kind:V2_CUSTODIAN_KIND,eventId:V2_CUSTODIAN_EVENT_ID,
   sender:'cst-dev-independent-source-verifier',file:'custodian-public.pem',
   domain:'CST_DEV_B00106_V2_CUSTODIAN_CONSENT_V1\n'},
 ownerIssuer:{kind:V2_OWNER_KIND,eventId:V2_OWNER_EVENT_ID,
   sender:'OWNER',file:'owner-issuer-public.pem',
   domain:'CST_DEV_B00106_V2_OWNER_ISSUER_CONSENT_V1\n'}
});
function readSecure(root,file,uid,max=4096,syntheticWindows=false){
 const path=join(root,file);
 let fd;try{fd=openSync(path,
  constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC)}
 catch{deny('PUBLIC_FILE_MISSING')}
 try{
  const s=fstatSync(fd);
  // Windows Node stat uid/mode do not express POSIX file custody.
  // Only an isolated test fixture may use the Windows substitute checks.
  // Linux root-owned production trust remains strict and unchanged.
  if(!s.isFile()||s.nlink!==1||
     (!syntheticWindows&&(s.uid!==uid||(s.mode&0o022)!==0))||
     s.size<2||s.size>max)
   deny('PUBLIC_FILE_UNSAFE');
  if(syntheticWindows){
   const link=lstatSync(path);
   if(link.isSymbolicLink()||realpathSync(path)!==path)
    deny('PUBLIC_FILE_UNSAFE');
  }
  return readFileSync(fd,'utf8');
 }finally{closeSync(fd)}
}
export function loadB00106V2ConsentTrust({
 root=B00106_V2_CONSENT_TRUST_ROOT,ownerUid=0
}={}){
 // Only Node's isolated test runner can use disposable alternative paths.
 const synthetic=process.env.NODE_TEST_CONTEXT==='child-v8'&&
   process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 const syntheticWindows=synthetic&&process.platform==='win32';
 if(typeof root!=='string'||!isAbsolute(root)||
    !Number.isInteger(ownerUid)||ownerUid<0||
    (!synthetic&&(root!==B00106_V2_CONSENT_TRUST_ROOT||ownerUid!==0)))
  deny('FIXED_ROOT_AND_OWNER_REQUIRED');
 let s;try{s=lstatSync(root)}catch{deny('TRUST_ROOT_MISSING')}
 if(!s.isDirectory()||s.isSymbolicLink()||
    (!syntheticWindows&&(s.uid!==ownerUid||
     (s.mode&0o022)!==0||(s.mode&0o500)!==0o500))||
    realpathSync(root)!==root)
  deny('TRUST_ROOT_UNSAFE');
 let manifest;try{manifest=JSON.parse(readSecure(root,'manifest.json',ownerUid,4096,syntheticWindows))}
 catch(e){if(String(e.message).startsWith('B00106_'))throw e;deny('MANIFEST_INVALID')}
 if(!same(manifest,['kind','version','environment','bridgeJobId',
    'sourceCommit','spkiSha256'])||
    manifest.kind!=='B00106_V2_CONSENT_TRUST_MANIFEST'||
    manifest.version!==1||manifest.environment!=='CST-DEV'||
    manifest.bridgeJobId!==B006_RECLAIM_BRIDGE||
    manifest.sourceCommit!==POSTNATIVE_SOURCE||
    !same(manifest.spkiSha256,['custodian','ownerIssuer'])||
    !hex(manifest.spkiSha256.custodian)||
    !hex(manifest.spkiSha256.ownerIssuer)||
    manifest.spkiSha256.custodian===manifest.spkiSha256.ownerIssuer)
  deny('MANIFEST_OR_INDEPENDENCE_INVALID');
 const publicKeys={};
 for(const [role,rule] of Object.entries(roles)){
  let key;try{key=createPublicKey(readSecure(root,rule.file,ownerUid,2048,syntheticWindows))}
  catch(e){if(String(e.message).startsWith('B00106_'))throw e;deny('PUBLIC_KEY_INVALID')}
  if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')
   deny('ED25519_KEY_REQUIRED');
  const expected=Buffer.from(manifest.spkiSha256[role],'hex');
  const actual=Buffer.from(sha(key.export({format:'der',type:'spki'})),'hex');
  if(!timingSafeEqual(expected,actual))deny('PUBLIC_PIN_MISMATCH');
  publicKeys[role]=key;
 }
 return Object.freeze({kind:'B00106_V2_CONSENT_ROOT_TRUST',
   root,sourceCommit:POSTNATIVE_SOURCE,publicKeys:Object.freeze(publicKeys),
   manifestSha256:sha(canonicalJson(manifest)),
   noPrivateKeys:true,grantsClaim:false});
}
// This byte contract includes the exact record kind and event_id plus *every*
// signed payload property; a signature cannot be moved between the two roles.
export function b00106V2ConsentSigningBytes(role,event){
 const rule=roles[role];
 if(!rule||!event||event.kind!==rule.kind||
    event.event_id!==rule.eventId||event.sender!==rule.sender||
    !event.payload||typeof event.payload!=='object'||
    Array.isArray(event.payload))deny('EVENT_SCOPE_INVALID');
 const p=event.payload.authProof;
 if(!same(p,['version','nonce','issuedAt','expiresAt','signature'])||
    p.version!==1||typeof p.nonce!=='string'||
    !/^[A-Za-z0-9_-]{24,80}$/.test(p.nonce)||
    !iso(p.issuedAt)||!iso(p.expiresAt))
  deny('PROOF_FORMAT_INVALID');
 const {authProof,...facts}=event.payload;
 return Buffer.from(rule.domain+canonicalJson({
  version:1,environment:'CST-DEV',sourceCommit:POSTNATIVE_SOURCE,
  bridgeJobId:B006_RECLAIM_BRIDGE,
  kind:event.kind,eventId:event.event_id,
  payload:{...facts,authProof:{
   version:p.version,nonce:p.nonce,issuedAt:p.issuedAt,
   expiresAt:p.expiresAt
  }}
 })+'\n','utf8');
}
// The Owner-issuer must sign the full *recorded* custodian event, including
// its database receipt timestamp, immutable receipt ID and custodian signature.
// This binds claimed chronology without pretending the database is authenticated.
export function b00106V2CustodianReceiptSha256(event){
 if(!event||event.kind!==V2_CUSTODIAN_KIND||
    event.event_id!==V2_CUSTODIAN_EVENT_ID||
    event.sender!==roles.custodian.sender||
    typeof event.id!=='string'||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(event.id)||
    !iso(event.received_at)||!event.payload||
    typeof event.payload!=='object'||Array.isArray(event.payload))
  deny('CUSTODIAN_RECEIPT_RECORD_INVALID');
 return sha(canonicalJson({
  id:event.id,eventId:event.event_id,kind:event.kind,
  sender:event.sender,payload:event.payload,receivedAt:event.received_at
 }));
}
function verified(role,event,trust,now){
 const bytes=b00106V2ConsentSigningBytes(role,event);
 const p=event.payload.authProof,issued=Date.parse(p.issuedAt),
  expiry=Date.parse(p.expiresAt),received=Date.parse(event.received_at);
 if(!Number.isFinite(received)||issued>received+5000||
    received-issued>120000||issued>now+5000||
    expiry<=now||expiry<=issued||expiry-issued>120000||
    received>now+5000)
  deny('PROOF_EXPIRED_OR_CLOCK_INVALID');
 if(typeof p.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(p.signature))
  deny('SIGNATURE_ENCODING_INVALID');
 const sig=Buffer.from(p.signature,'base64url');
 if(sig.length!==64||sig.toString('base64url')!==p.signature||
    !verify(null,bytes,trust.publicKeys[role],sig))
  deny('SIGNATURE_INVALID');
 return sha(bytes);
}
export function inspectB00106V2SignedConsent({
 row,events,now,trustRoot=B00106_V2_CONSENT_TRUST_ROOT,trustOwnerUid=0
}={}){
 if(!Number.isSafeInteger(now)||now<0||!Array.isArray(events)||
    events.length!==14)deny('EXACT_FOURTEEN_EVENT_HISTORY_REQUIRED');
 const structural=inspectPostnativeV2({row,events,now});
 if(structural.readiness!=='V2_PAIR_STRUCTURALLY_PRESENT_NOT_AUTHENTICATED'||
    structural.grantsClaim!==false)deny('FRESH_STRUCTURAL_PAIR_REQUIRED');
 const trust=loadB00106V2ConsentTrust({
  root:trustRoot,ownerUid:trustOwnerUid});
 const custodian=events[12],owner=events[13];
 const receiptDigest=b00106V2CustodianReceiptSha256(custodian);
 if(owner.payload?.custodianReceiptSha256!==receiptDigest)
  deny('CUSTODIAN_RECEIPT_DIGEST_CHANGED');
 // Owner consent must be issued AFTER the independent custodian receipt,
 // not pre-signed while the custodian observation is still unavailable.
 const custodianAt=Date.parse(custodian.received_at);
 const ownerIssuedAt=Date.parse(owner.payload.authProof?.issuedAt);
 const custodianIssuedAt=Date.parse(custodian.payload.authProof?.issuedAt);
 if(!Number.isFinite(custodianAt)||!Number.isFinite(ownerIssuedAt)||
    !Number.isFinite(custodianIssuedAt)||ownerIssuedAt<custodianAt||
    ownerIssuedAt<custodianIssuedAt)
  deny('OWNER_APPROVAL_PRECEDES_CUSTODIAN');
 if(custodian.payload.authProof?.nonce!==owner.payload.authProof?.nonce)
  deny('INDEPENDENT_PAIR_NONCE_MISMATCH');
 const custodianDigest=verified('custodian',custodian,trust,now);
 const ownerDigest=verified('ownerIssuer',owner,trust,now);
 return Object.freeze({
  kind:'B00106_V2_SIGNED_TWO_PARTY_SOURCE_PRECHECK',
  eventCount:14,bridgeJobId:B006_RECLAIM_BRIDGE,
  signedPayloadsVerified:true,
  serverOwnedIndependentPublicPinsVerified:true,
  custodianSignedPayloadSha256:custodianDigest,
  ownerIssuerSignedPayloadSha256:ownerDigest,
  ownerIssuerSignedCustodianReceiptSha256:receiptDigest,
  pairNonceSha256:sha(custodian.payload.authProof.nonce),
  ownerSessionAuthenticated:false,
  independentDbAuthenticated:false,
  producerCasAuthenticated:false,grantLease:false,
  grantsClaim:false,grantsExecution:false,grantsAck:false,
  writesPerformed:0,
  releaseDecision:'NO_GO_V2_OWNER_SESSION_AND_DB_CAS_NOT_BOUND'
 });
}

/**
 * Issue-precondition ONLY: verify the real fresh 13th custodian receipt and
 * its Ed25519 signature against the independently pinned trust root.
 * This does not authenticate OS custodian token ownership, the DB connection,
 * Owner Google/OTP session, or give any grant.
 */
export function inspectB00106V2SignedCustodianForOwnerOtp({
 row,events,now,trustRoot=B00106_V2_CONSENT_TRUST_ROOT,trustOwnerUid=0
}={}){
 if(!Number.isSafeInteger(now)||now<0||!Array.isArray(events)||
    events.length!==13)deny('FRESH_THIRTEENTH_CUSTODIAN_RECEIPT_REQUIRED');
 const structural=inspectPostnativeV2({row,events,now});
 if(structural.readiness!=='V2_OWNER_RECEIPT_REQUIRED'||
    structural.grantsClaim!==false)
  deny('FRESH_CUSTODIAN_STRUCTURE_REQUIRED');
 const trust=loadB00106V2ConsentTrust({root:trustRoot,ownerUid:trustOwnerUid});
 const custodian=events[12];
 const signedPayloadSha256=verified('custodian',custodian,trust,now);
 const receiptSha256=b00106V2CustodianReceiptSha256(custodian);
 return Object.freeze({
  kind:'B00106_V2_SIGNED_CUSTODIAN_ONLY_OTP_PRECONDITION',
  bridgeJobId:B006_RECLAIM_BRIDGE,
  sourceCommit:POSTNATIVE_SOURCE,
  trustManifestSha256:trust.manifestSha256,
  custodianReceiptId:custodian.id,
  custodianReceiptSha256:receiptSha256,
  custodianSigningPayloadSha256:signedPayloadSha256,
  custodianNonce:custodian.payload.authProof.nonce,
  custodianReceiptReceivedAt:custodian.received_at,
  custodianSignatureExpiresAt:custodian.payload.authProof.expiresAt,
  signedCustodianSourceVerified:true,
  independentOsCustodianAuthenticated:false,
  independentDbAuthenticated:false,
  ownerGoogleOtpAuthenticated:false,
  ownerConsentRecorded:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_COMMAND_BOUND_OWNER_OTP_AND_CUSTODY_REQUIRED'
 });
}
