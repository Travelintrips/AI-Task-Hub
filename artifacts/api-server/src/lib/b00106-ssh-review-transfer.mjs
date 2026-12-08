// B001-06 CST-DEV: one signed OpenClaw source-only capture, transported
// through separately host-key-pinned SSH. NOT an HTTP route or worker.
import {createHash} from 'node:crypto';
import {admitB00106SingleOpenClawReviewOnce} from './b00106-single-openclaw-review.mjs';
import {createB00106SingleReviewTlsNonceConsumer} from './b00106-single-review-tls-connector.mjs';
const deny=s=>{throw Error('B00106_SSH_REVIEW_TRANSFER_'+s)};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const b64=s=>typeof s==='string'&&/^[A-Za-z0-9_-]+$/.test(s)&&
 s.length<=350000&&Buffer.from(s,'base64url').toString('base64url')===s;
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&
 Buffer.from(s,'base64url').length===32&&
 Buffer.from(s,'base64url').toString('base64url')===s;
const SOURCE='B00106_ONE_OPENCLAW_GATEWAY_CAPTURED_SOURCE_ONLY';
const PAYLOAD='B00106_SIGNED_SOURCE_REVIEW_SSH_TRANSFER_V1';
export function packB00106SignedReviewForSsh(capture){
 if(!capture||capture.kind!==SOURCE||
   capture.ownerApprovalRecorded!==false||
   capture.grantsClaim!==false||capture.grantsWorker!==false||
   capture.grantsAck!==false||capture.releaseDecision!=='NO_GO'||
   capture.processExitObservedByGateway!==true||
   capture.executableHashesPinned!==true||
   capture.windowsWitnessRequired!==false||
   !Buffer.isBuffer(capture.sourceBytes)||
   capture.sourceBytes.length<16||capture.sourceBytes.length>262144||
   !Buffer.isBuffer(capture.cliStdoutBytes)||
   capture.cliStdoutBytes.length<16||capture.cliStdoutBytes.length>262144||
   !hex(capture.expectedSourceSha256)||
   !hex(capture.expectedNonceSha256)||
   createHash('sha256').update(capture.sourceBytes).digest('hex')!==
    capture.expectedSourceSha256)
  deny('AUTHENTICATED_GATEWAY_CAPTURE_REQUIRED');
 return Object.freeze({kind:PAYLOAD,envelope:capture.envelope,
  cliStdoutBase64url:capture.cliStdoutBytes.toString('base64url'),
  sourceSha256:capture.expectedSourceSha256,
  nonceSha256:capture.expectedNonceSha256});
}
export async function admitB00106SignedReviewFromSsh({
 payload,sourceBytes,settings,gatewayKeyBase64url,
 serverReviewSecretBase64url,env=process.env,nowMs=Date.now(),
 nonceConsumer,admit
}={}){
 // No model calls or DB opens until both server-owned keys, stage, and
 // the locally pinned source file have passed their independent preflight.
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
    env?.B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true'||
    env?.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='false')
  deny('DEFAULT_OFF_OR_PROD');
 if(!key(gatewayKeyBase64url)||!key(serverReviewSecretBase64url)||
    gatewayKeyBase64url===serverReviewSecretBase64url)
  deny('DISTINCT_ROOT_HELD_SIGNING_KEYS_REQUIRED');
 if(!exact(payload,['kind','envelope','cliStdoutBase64url',
    'sourceSha256','nonceSha256'])||payload.kind!==PAYLOAD||
    !Buffer.isBuffer(sourceBytes)||sourceBytes.length<16||
    sourceBytes.length>262144||!hex(payload.sourceSha256)||
    !hex(payload.nonceSha256)||!b64(payload.cliStdoutBase64url)||
    payload.envelope?.claims?.sourceSha256!==payload.sourceSha256||
    payload.envelope?.claims?.nonceSha256!==payload.nonceSha256||
    createHash('sha256').update(sourceBytes).digest('hex')!==payload.sourceSha256)
  deny('SERVER_PINNED_SOURCE_AND_PAYLOAD_REQUIRED');
 const cliStdoutBytes=Buffer.from(payload.cliStdoutBase64url,'base64url');
 if(cliStdoutBytes.length<16||cliStdoutBytes.length>262144)
  deny('BOUNDED_CANONICAL_CAPTURE_REQUIRED');
 if((nonceConsumer||admit)&&process.env.NODE_ENV!=='test')
  deny('TEST_PORT_INJECTION_DENIED');
 const consume=nonceConsumer??
  createB00106SingleReviewTlsNonceConsumer({settings,env});
 const call=admit??admitB00106SingleOpenClawReviewOnce;
 const result=await call({envelope:payload.envelope,cliStdoutBytes,
   sourceBytes,expectedSourceSha256:payload.sourceSha256,
   expectedNonceSha256:payload.nonceSha256,
   consumeReviewNonceOnce:consume,serverReviewSecretBase64url,
   gatewayKeyBase64url,nowMs,env});
 if(result?.kind!=='B00106_ONE_OPENCLAW_REVIEW_HMAC_SOURCE_CANDIDATE'||
    result?.atomicSupabaseNonceConsumed!==true||
    result?.ownerApprovalRecorded!==false||
    result?.grantsClaim!==false||result?.grantsWorker!==false||
    result?.grantsAck!==false||
    result?.releaseDecision!=='NO_GO_OWNER_GOOGLE_OTP_AND_EXECUTION_SEPARATE')
  deny('SOURCE_ONLY_DURABLE_ADMISSION_REQUIRED');
 return Object.freeze({kind:'B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY',
  // The authenticated advisory review is needed only for a separate, explicit
  // DEV host publication. It never constitutes Owner approval or execution.
  review:result.review,reviewReceipt:result.reviewReceipt,
  nonceSha256:payload.nonceSha256,
  reviewRunId:payload.envelope.claims.reviewRunId,
  releaseDecision:'NO_GO',ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false});
}
