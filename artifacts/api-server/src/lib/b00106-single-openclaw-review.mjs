// CST-DEV B001-06: ONE authenticated AI Core/OpenClaw reviewer, no Windows
// witness or second custodian signature. Design candidate, OFF by default.
// Gateway HMAC is transport authentication, NEVER model self-attestation.
// Does not bind to HTTP, perform DB writes, grant Owner consent or dispatch.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {inspectCliReview,issueB00106ReviewReceiptFromCliSource} from './b00106-openclaw-review-origin.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

const deny=reason=>{throw Error('B00106_SINGLE_OPENCLAW_REVIEW_'+reason)};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
export const B00106_SINGLE_OPENCLAW_TRANSPORT_FIELDS=Object.freeze([
 'kind','version','environment','jobId','agentId','gatewayProvider',
 'gatewayModel','scope','authorization','sourceSha256','cliSha256',
 'reviewRunId','nonceSha256','issuedAtMs','expiresAtMs'
]);
export const B00106_SINGLE_OPENCLAW_TRANSPORT_DOMAIN=
 'CST_DEV_B00106_AI_CORE_OPENCLAW_TRANSPORT_V1\n';
const FIELDS=B00106_SINGLE_OPENCLAW_TRANSPORT_FIELDS;
const DOMAIN=B00106_SINGLE_OPENCLAW_TRANSPORT_DOMAIN;
const KEY_LENGTH=32;
const REVIEW_LIFETIME_MS=90_000;
const MIN_REMAINING_MS=30_000;
const exact=(object,keys)=>object!==null&&typeof object==='object'&&!Array.isArray(object)&&
 Object.keys(object).sort().join('|')===keys.slice().sort().join('|');
const owns=(obj,k)=>obj!==null&&typeof obj==='object'&&
 Object.prototype.hasOwnProperty.call(obj,k);
// Observed on the real OpenClaw 2026.11.13 Gateway: source-only CLI
// success can add result.sourceReplyDeliveryState. Accept only this
// readback field plus the previously verified optional delivery projection.
// Any messaging, spawn, cron, worker or unknown side-effect field is rejected.
export function hasB00106SafeGatewayDeliveryResult(result){
 const allowed=new Set(['meta','payloads','deliveryStatus','sourceReplyDeliveryState']);
 if(!result||typeof result!=='object'||Array.isArray(result)||
    !owns(result,'meta')||!result.meta||typeof result.meta!=='object'||
    Array.isArray(result.meta)||!Array.isArray(result.payloads)||
    Object.keys(result).some(k=>!allowed.has(k)))return false;
 if(owns(result,'sourceReplyDeliveryState')&&
    !['delivered','pending','missing'].includes(result.sourceReplyDeliveryState))
  return false;
 // Delivery is disabled for this reviewer. A claimed send or an attempted
 // outbound delivery must never be treated as a source-only review.
 if(owns(result,'deliveryStatus')){
  const d=result.deliveryStatus;
  if(!d||typeof d!=='object'||Array.isArray(d)||
     d.requested===true||d.attempted===true||d.succeeded===true||
     ['sent','partial_failed','failed'].includes(d.status))return false;
 }
 return true;
}
// OpenClaw 2026.11 CLI `--json` may project result.deliveryStatus onto the
// top level. The projection is informational only, never authorization.
// Require the CLI's exact mirrored value, or reject the whole signed frame.
export function hasB00106ExactDeliveryProjection(raw){
 const top=owns(raw,'deliveryStatus');
 const inner=owns(raw?.result,'deliveryStatus');
 return top===inner&&(!top||
  JSON.stringify(raw.deliveryStatus)===JSON.stringify(raw.result.deliveryStatus));
}
function key(value){
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))deny('GATEWAY_KEY_REQUIRED');
 const bytes=Buffer.from(value,'base64url');
 if(bytes.length!==KEY_LENGTH||bytes.toString('base64url')!==value)deny('GATEWAY_KEY_INVALID');
 return bytes;
}
function canonicalClaims(claims){
 return JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,claims[k]])));
}
export function verifyB00106SingleOpenClawGatewayReview({
 envelope,cliStdoutBytes,sourceBytes,
 expectedSourceSha256,expectedNonceSha256,
 gatewayKeyBase64url,nowMs=Date.now(),env=process.env
}={}){
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
    env?.B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true'||
    env?.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='false')
   deny('DEV_SOURCE_REVIEW_DISABLED');
 if(!Buffer.isBuffer(cliStdoutBytes)||cliStdoutBytes.length<16||
    cliStdoutBytes.length>262144||!Buffer.isBuffer(sourceBytes)||
    sourceBytes.length<16||sourceBytes.length>262144||
    !hex(expectedSourceSha256)||!hex(expectedNonceSha256)||
    !Number.isSafeInteger(nowMs)||nowMs<=0)
   deny('SERVER_PINNED_INPUTS_REQUIRED');
 if(!exact(envelope,['claims','gatewayMacBase64url'])||
    !exact(envelope.claims,FIELDS))deny('EXACT_GATEWAY_ENVELOPE_REQUIRED');
 const c=envelope.claims;
 if(c.kind!=='B00106_SINGLE_OPENCLAW_GATEWAY_REVIEW_V1'||c.version!==1||
    c.environment!=='CST-DEV'||c.jobId!==B006_RECLAIM_BRIDGE||
    c.agentId!=='cst-engineering-reviewer'||c.gatewayProvider!=='ai-core'||
    c.gatewayModel!=='ai-core-agent'||c.scope!=='SOURCE_ONLY'||
    c.authorization!=='NONE'||!hex(c.sourceSha256)||!hex(c.cliSha256)||
    !hex(c.nonceSha256)||!uuid(c.reviewRunId)||
    c.sourceSha256!==expectedSourceSha256||
    c.nonceSha256!==expectedNonceSha256||
    hash(sourceBytes)!==expectedSourceSha256||
    hash(cliStdoutBytes)!==c.cliSha256||
    !Number.isSafeInteger(c.issuedAtMs)||!Number.isSafeInteger(c.expiresAtMs)||
    c.issuedAtMs<=0||c.expiresAtMs-c.issuedAtMs!==REVIEW_LIFETIME_MS||
    c.issuedAtMs>nowMs+5000||c.expiresAtMs-nowMs<MIN_REMAINING_MS)
   deny('UNBOUND_OR_EXPIRED_GATEWAY_REVIEW');
 // A server-controlled gateway key protects a real gateway observation:
 // NEVER read this MAC key or provenance from a browser/model response.
 const k=key(gatewayKeyBase64url);
 if(typeof envelope.gatewayMacBase64url!=='string'||
    !/^[A-Za-z0-9_-]{43}$/.test(envelope.gatewayMacBase64url))
   deny('GATEWAY_MAC_REQUIRED');
 const mac=Buffer.from(envelope.gatewayMacBase64url,'base64url');
 const expected=createHmac('sha256',k)
  .update(DOMAIN+canonicalClaims(c)).digest();
 if(mac.length!==32||mac.toString('base64url')!==envelope.gatewayMacBase64url||
    !timingSafeEqual(mac,expected))deny('GATEWAY_MAC_INVALID');
 let raw;
 try{raw=JSON.parse(cliStdoutBytes.toString('utf8'))}
 catch{deny('CAPTURED_OPENCLAW_JSON_INVALID')}
 // Preserve and authenticate the *full* Gateway CLI stdout, never a
 // reconstructed result. Current OpenClaw may mirror deliveryStatus from
 // result to top level; that sideband must match exactly and grants nothing.
 // In-flight, partial, or unauthenticated output remains fail-closed.
 // OpenClaw's successful terminal frame may carry this boolean after
 // its input processing completes. It has no authorization semantics.
 const allowedGateway=new Set(['runId','status','summary','result',
   'deliveryStatus','inputProcessingCompleted']);
 const gatewayValid=raw&&typeof raw==='object'&&!Array.isArray(raw)&&
   Object.keys(raw).every(k=>allowedGateway.has(k))&&
   (!Object.prototype.hasOwnProperty.call(raw,'inputProcessingCompleted')||
    raw.inputProcessingCompleted===true)&&
   raw.status==='ok'&&raw.runId===c.reviewRunId&&
   (raw.summary===undefined||typeof raw.summary==='string')&&
   hasB00106SafeGatewayDeliveryResult(raw.result)&&
   hasB00106ExactDeliveryProjection(raw);
 const reply=gatewayValid?raw.result:null;
 const meta=reply?.meta,agent=meta?.agentMeta,terminal=agent?.terminalReceipt;
 const tools=meta?.toolSummary;
 if(!gatewayValid||!Array.isArray(reply.payloads)||reply.payloads.length!==1||
    typeof reply.payloads[0]?.text!=='string'||
    meta?.aborted!==false||meta?.replayInvalid===true||
    agent?.agentHarnessId!=='openclaw'||agent?.provider!=='ai-core'||
    agent?.model!=='ai-core-agent'||terminal?.runId!==c.reviewRunId||
    terminal?.terminalDisposition!=='visible'||
    !Array.isArray(terminal?.successfulToolNames)||
    terminal.successfulToolNames.length!==1||
    terminal.successfulToolNames[0]!=='read'||
    !Number.isInteger(tools?.calls)||tools.calls<1||tools.calls>8||
    tools.failures!==0||!Array.isArray(tools.tools)||
    tools.tools.length<1||tools.tools.some(t=>t!=='read'))
   deny('AUTHENTICATED_READ_ONLY_GATEWAY_RUN_REQUIRED');
 const cli={status:'ok',summary:'completed',runId:c.reviewRunId,
  result:{payloads:reply.payloads,meta:{agentMeta:{terminalReceipt:terminal},
   aborted:false}}};
 const review=inspectCliReview({cli,expectedSourceCommit:expectedSourceSha256,
  nowMs,exitCode:0});
 return Object.freeze({kind:'B00106_SINGLE_REVIEWER_GATEWAY_VERIFIED',
  review,cli,nonceSha256:c.nonceSha256,
  issuedAtMs:c.issuedAtMs,expiresAtMs:c.expiresAtMs,
  sourceSha256:c.sourceSha256,runId:c.reviewRunId,
  gatewayMacVerified:true,windowsHostWitnessRequired:false,
  // Gateway HMAC proves transport integrity, not a compromised gateway's OS.
  gatewayTrustEnrolledByThisModule:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,
  grantsAck:false,releaseDecision:'NO_GO'});
}
export async function admitB00106SingleOpenClawReviewOnce({
 consumeReviewNonceOnce,serverReviewSecretBase64url,
 gatewayKeyBase64url,env=process.env,nowMs=Date.now(),
 ...inputs
}={}){
 if(typeof consumeReviewNonceOnce!=='function')deny('ATOMIC_SUPABASE_CONSUMER_REQUIRED');
 // No database side effect when the two protected server secrets are reused.
 if(gatewayKeyBase64url===serverReviewSecretBase64url)
  deny('TRANSPORT_AND_REVIEW_KEYS_MUST_BE_DISTINCT');
 const observed=verifyB00106SingleOpenClawGatewayReview({
  ...inputs,gatewayKeyBase64url,env,nowMs
 });
 // Build (but do not publish) the 90-second source-only receipt before
 // consuming the database nonce, so malformed server secret cannot burn it.
 const issued=issueB00106ReviewReceiptFromCliSource({
  cli:observed.cli,expectedSourceCommit:observed.sourceSha256,
  nowMs,exitCode:0,serverReviewSecretBase64url
 });
 // No in-memory Set, no caller-asserted "consumed" field, no other nonce table.
 const inserted=await consumeReviewNonceOnce({
  jobId:B006_RECLAIM_BRIDGE,
  nonceSha256:observed.nonceSha256,
  sourceSha256:observed.sourceSha256,reviewRunId:observed.runId,
  issuedAtMs:observed.issuedAtMs,expiresAtMs:observed.expiresAtMs
 });
 if(inserted!==true)deny('REVIEW_NONCE_NOT_ATOMICALLY_CONSUMED');
 return Object.freeze({
  kind:'B00106_ONE_OPENCLAW_REVIEW_HMAC_SOURCE_CANDIDATE',
  review:issued.review,reviewReceipt:issued.receipt,
  gatewayMacVerified:true,atomicSupabaseNonceConsumed:true,
  windowsHostWitnessRequired:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,
  grantsAck:false,releaseDecision:'NO_GO_OWNER_GOOGLE_OTP_AND_EXECUTION_SEPARATE'
 });
}
