// B001-06 CST-DEV: dormant, explicit source-only composition.
// Not imported by HTTP/router/startup; NEVER enables OTP, claim or dispatch.
import {createB00106SingleReviewTlsNonceConsumer} from './b00106-single-review-tls-connector.mjs';
import {captureB00106OneOpenClawGatewayReview} from './b00106-one-openclaw-gateway-capture.mjs';
import {admitB00106SingleOpenClawReviewOnce} from './b00106-single-openclaw-review.mjs';

const deny=s=>{throw Error('B00106_SOURCE_BRIDGE_'+s)};
const isKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&
 Buffer.from(s,'base64url').length===32&&Buffer.from(s,'base64url').toString('base64url')===s;

/**
 * This intentionally returns a callable source-only operation, not a route.
 * Independent Owner command consent and worker authorization are OUT OF SCOPE.
 */
export function createB00106SourceOnlyReviewBridge({
 settings,gateway,gatewayKeyBase64url,serverReviewSecretBase64url,
 env=process.env,capture,admit,nonceConsumer
}={}){
 // Fail before attempting credentials, the gateway or any model invocation.
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
    env?.B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true'||
    env?.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='false')
  deny('INERT_DEFAULT_OFF');
 if(!isKey(gatewayKeyBase64url)||!isKey(serverReviewSecretBase64url)||
    gatewayKeyBase64url===serverReviewSecretBase64url)
  deny('DISTINCT_SERVER_HELD_KEYS_REQUIRED');
 if(!gateway||typeof gateway!=='object'||Array.isArray(gateway)||
    !Object.hasOwn(gateway,'sourcePath')||
    !Object.hasOwn(gateway,'sourceSha256'))
  deny('PINNED_GATEWAY_CONFIG_REQUIRED');
 if((capture||admit||nonceConsumer)&&process.env.NODE_ENV!=='test')
  deny('TEST_INJECTION_NOT_ALLOWED');

 // Creation validates exact CST-DEV host, LOGIN role and independent CA
 // before a review can be launched. It opens NO database session yet.
 const consume=nonceConsumer??createB00106SingleReviewTlsNonceConsumer({settings,env});
 const doCapture=capture??captureB00106OneOpenClawGatewayReview;
 const doAdmit=admit??admitB00106SingleOpenClawReviewOnce;
 if(typeof consume!=='function'||typeof doCapture!=='function'||typeof doAdmit!=='function')
  deny('SERVER_PORTS_REQUIRED');
 return async()=>{
  const observed=await doCapture({...gateway,gatewayKeyBase64url,env});
  if(observed?.kind!=='B00106_ONE_OPENCLAW_GATEWAY_CAPTURED_SOURCE_ONLY'||
     observed?.ownerApprovalRecorded!==false||observed?.grantsWorker!==false||
     observed?.grantsClaim!==false||observed?.releaseDecision!=='NO_GO')
   deny('GATEWAY_SOURCE_ONLY_PROOF_REQUIRED');
  const result=await doAdmit({...observed,consumeReviewNonceOnce:consume,
   gatewayKeyBase64url,serverReviewSecretBase64url,env});
  if(result?.kind!=='B00106_ONE_OPENCLAW_REVIEW_HMAC_SOURCE_CANDIDATE'||
     result?.atomicSupabaseNonceConsumed!==true||
     result?.ownerApprovalRecorded!==false||result?.grantsClaim!==false||
     result?.grantsWorker!==false||result?.grantsAck!==false)
   deny('DURABLE_SOURCE_ONLY_RECEIPT_REQUIRED');
  return Object.freeze({kind:'B00106_SOURCE_ONLY_REVIEW_RECORDED',
   reviewReceipt:result.reviewReceipt,releaseDecision:'NO_GO',
   ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,
   grantsAck:false});
 };
}
