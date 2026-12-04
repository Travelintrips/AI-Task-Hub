// CST-DEV only: independent observer + receiver Ed25519 ACK provenance.
// Source-only. This does NOT create an ACK, authenticate a live DB reader,
// provision private keys, issue a lease, or authorize Owner PASS.
import {createHash,createPublicKey,timingSafeEqual,verify} from 'node:crypto';
import {B006_BATCH,B006_JOB,evidenceHash,canonicalJson}
 from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {reviewB00106PostnativeIndependentReceiver} from
 './b00106-postnative-independent-receiver.mjs';

const deny=x=>{throw Error('B00106_POSTNATIVE_SIGNED_RECEIVER_'+x)};
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===[...keys].sort().join('|');
const sha=x=>createHash('sha256').update(x).digest('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&
 /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&
 new Date(x).toISOString()===x;
const CLAIM_KEYS=Object.freeze([
 'kind','version','environment','batchId','jobKey','bridgeJobId',
 'generationId','sourceCommit','failureProofHash','solutionProofHash',
 'executionProofHash','resultReceiptId','callbackId','receiver',
 'observedSha256','dbHistorySha256','resultSummarySha256',
 'nonce','issuedAt','expiresAt'
]);
const LABELS=Object.freeze({
 observer:'B00106_POSTNATIVE_NATIVE_OBSERVER_ACK_ATTESTATION_V1',
 receiver:'B00106_POSTNATIVE_INDEPENDENT_RECEIVER_ACK_ATTESTATION_V1'
});
const DOMAINS=Object.freeze({
 observer:'CST_DEV_B00106_POSTNATIVE_ACK_NATIVE_OBSERVER_V1\n',
 receiver:'CST_DEV_B00106_POSTNATIVE_ACK_RECEIVER_V1\n'
});

/** Canonical DB event facts, including ISO timestamps even when pg returns Date.
 * Never hide malformed clocks by serializing Date as {}. */
export function b00106AckEventFacts(rows){
 if(!Array.isArray(rows)||rows.length<15||rows.length>20)
   deny('EXACT_DATABASE_EVENT_ROWS_REQUIRED');
 return rows.map(e=>{
  if(!e||typeof e!=='object'||!uuid(e.id)||
     typeof e.event_id!=='string'||e.event_id.length<3||
     typeof e.kind!=='string'||typeof e.sender!=='string'||
     !(e.received_at instanceof Date)&&typeof e.received_at!=='string')
   deny('EVENT_ROW_INVALID');
  const at=e.received_at instanceof Date?
   e.received_at.toISOString():e.received_at;
  if(!iso(at)||e.payload===undefined)
   deny('EVENT_TIMESTAMP_OR_PAYLOAD_INVALID');
  return {id:e.id,event_id:e.event_id,kind:e.kind,sender:e.sender,
   payload:e.payload,received_at:at};
 });
}
export const b00106AckEventsSha256=rows=>evidenceHash(b00106AckEventFacts(rows));

/** Exactly one signed message shape; a receiver signature cannot be moved
 * to the observer domain and vice versa. */
export function b00106PostnativeReceiverSigningBytes(role,claims){
 if(!Object.hasOwn(LABELS,role)||!exact(claims,CLAIM_KEYS)||
    claims.kind!==LABELS[role]||claims.version!==1||
    claims.environment!=='CST-DEV'||
    claims.batchId!==B006_BATCH||claims.jobKey!==B006_JOB||
    claims.bridgeJobId!==B006_RECLAIM_BRIDGE||
    claims.sourceCommit!==POSTNATIVE_SOURCE||
    !uuid(claims.generationId)||!uuid(claims.resultReceiptId)||
    ['failureProofHash','solutionProofHash','executionProofHash',
     'observedSha256','dbHistorySha256','resultSummarySha256'].some(k=>!hash(claims[k]))||
    claims.callbackId!=='b00106-owner-'+B006_RECLAIM_BRIDGE||
    typeof claims.receiver!=='string'||!/^[a-z0-9_.:-]{3,120}$/i.test(claims.receiver)||
    ['gpt02-dev','gpt02-dev-recovery','OWNER','postgres','supabase_admin'].includes(claims.receiver)||
    typeof claims.nonce!=='string'||!/^[a-zA-Z0-9_-]{24,80}$/.test(claims.nonce)||
    !iso(claims.issuedAt)||!iso(claims.expiresAt))
   deny('SIGNING_CLAIMS_NOT_CANONICAL_OR_SCOPED');
 return Buffer.from(DOMAINS[role]+
  canonicalJson(Object.fromEntries(CLAIM_KEYS.map(k=>[k,claims[k]])))+'\n','utf8');
}
function pinnedKey(item){
 if(!exact(item,['publicKeyPem','spkiSha256'])||
    typeof item.publicKeyPem!=='string'||!hash(item.spkiSha256))
  deny('TRUSTED_PUBLIC_PIN_REQUIRED');
 let key;
 try{key=createPublicKey(item.publicKeyPem)}
 catch{deny('PUBLIC_KEY_INVALID')}
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')
  deny('PUBLIC_ED25519_REQUIRED');
 const actual=sha(key.export({format:'der',type:'spki'}));
 if(!timingSafeEqual(Buffer.from(actual,'hex'),
   Buffer.from(item.spkiSha256,'hex')))
  deny('SPKI_PIN_MISMATCH');
 return {key,fingerprint:item.spkiSha256};
}
function signed(role,envelope,pin,expected,now){
 if(!exact(envelope,['claims','signature'])||
    typeof envelope.signature!=='string'||
    !/^[a-zA-Z0-9_-]{86}$/.test(envelope.signature))
   deny('SIGNATURE_ENVELOPE_INVALID');
 const bytes=b00106PostnativeReceiverSigningBytes(role,envelope.claims),c=envelope.claims;
 for(const [k,v] of Object.entries(expected))
   if(c[k]!==v)deny('SIGNED_ACK_FACT_MISMATCH');
 const issued=Date.parse(c.issuedAt),expires=Date.parse(c.expiresAt);
 if(issued>now+5000||now-issued>30000||expires<=now||
    expires<=issued||expires-issued>120000)
   deny('SIGNED_ACK_CLOCK_INVALID_OR_EXPIRED');
 const signature=Buffer.from(envelope.signature,'base64url');
 if(signature.length!==64||signature.toString('base64url')!==envelope.signature||
    !verify(null,bytes,pin.key,signature))
   deny('SIGNATURE_INVALID');
 return sha(bytes);
}

/** Verify independent signatures and a full cross-review.
 *
 * This function cannot prove that the supplied DB rows or DELL observations
 * came from authorized principals; it therefore never gives ACK authority.
 * The server writer must collect these facts independently under an active
 * authenticated receiver session before any transaction is permitted.
 */
export function inspectB00106PostnativeSignedAck({
 preflight,eventRows,observed,receiver,
 observerAttestation,receiverAttestation,trustedPins,now=Date.now()
}={}){
 if(!Number.isSafeInteger(now)||now<0||!exact(trustedPins,['observer','receiver']))
   deny('TRUSTED_CLOCK_AND_DISTINCT_PINS_REQUIRED');
 const obsPin=pinnedKey(trustedPins.observer),
  recvPin=pinnedKey(trustedPins.receiver);
 if(obsPin.fingerprint===recvPin.fingerprint)
   deny('OBSERVER_AND_RECEIVER_KEYS_NOT_DISTINCT');
 const review=reviewB00106PostnativeIndependentReceiver({
  preflight,eventRows,observed,receiver
 });
 if(review.kind!=='B00106_POSTNATIVE_INDEPENDENT_RECEIVER_CROSS_REVIEW'||
    review.releaseDecision!=='NO_GO'||review.ackIssued!==false||
    review.receiverSignatureVerified!==false)
   deny('NONAUTHORIZING_REVIEW_REQUIRED');
 const a=observerAttestation?.claims,b=receiverAttestation?.claims;
 if(!a||!b||a.nonce!==b.nonce||
    a.issuedAt!==b.issuedAt||a.expiresAt!==b.expiresAt)
   deny('TWO_PARTY_FRESH_NONCE_REQUIRED');
 // Domain-separated signatures cover independent runtime observations AND
 // exact canonical database event facts, not just a self-asserted ACK flag.
 const expected={
  version:1,environment:'CST-DEV',batchId:B006_BATCH,jobKey:B006_JOB,
  bridgeJobId:B006_RECLAIM_BRIDGE,generationId:review.generationId,
  sourceCommit:POSTNATIVE_SOURCE,failureProofHash:review.genuineFailureProofHash,
  solutionProofHash:review.solverProofHash,
  executionProofHash:review.executionProofHash,
  resultReceiptId:review.resultReceiptId,callbackId:review.callbackId,
  receiver,observedSha256:evidenceHash(observed),
  dbHistorySha256:b00106AckEventsSha256(eventRows),
  resultSummarySha256:evidenceHash(preflight.proofs.execution.summary),
  nonce:a.nonce,issuedAt:a.issuedAt,expiresAt:a.expiresAt
 };
 const observerDigest=signed('observer',observerAttestation,obsPin,
  {...expected,kind:LABELS.observer},now);
 const receiverDigest=signed('receiver',receiverAttestation,recvPin,
  {...expected,kind:LABELS.receiver},now);
 return Object.freeze({
  kind:'B00106_POSTNATIVE_SIGNED_ACK_PRECHECK',
  bridgeJobId:B006_RECLAIM_BRIDGE,
  generationId:review.generationId,
  resultReceiptId:review.resultReceiptId,
  callbackId:review.callbackId,
  receiver,
  signedNonceSha256:sha(a.nonce),
  dbHistorySha256:expected.dbHistorySha256,
  observedSha256:expected.observedSha256,
  observerSignatureSha256:observerDigest,
  receiverSignatureSha256:receiverDigest,
  distinctServerPinnedKeys:true,
  observerEd25519SignatureVerified:true,
  receiverEd25519SignatureVerified:true,
  independentDataOriginVerified:false,
  dedicatedReceiverDbRoleVerified:false,
  nonceAtomicallyConsumed:false,
  ackIssued:false,ownerAccepted:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
