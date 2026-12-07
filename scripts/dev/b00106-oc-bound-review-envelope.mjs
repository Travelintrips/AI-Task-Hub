// B001-06 LOCAL-FIRST: cryptographic integrity of the *whole* QA bundle.
// A locally generated key is NOT an independently trusted host credential.
import {createHash,createPublicKey,timingSafeEqual,verify as edVerify} from 'node:crypto';
import {inspectBoundLocalReview} from './b00106-oc-bound-review-proof.mjs';
const fail=x=>{throw Error('B00106_BOUND_ENVELOPE_'+x)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const H64=/^[a-f0-9]{64}$/;
const DOMAIN='CST_DEV_B00106_LOCAL_BOUND_REVIEW_ENVELOPE_V1\n';
const KEYS=['kind','version','sourceSha256','bridgeLogSha256','cliStdoutSha256','hostCaptureSha256',
 'captureNonce','capturePid','reviewSessionId','environment','authorization'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...keys].sort().join('|');
export function makeBoundEnvelopeClaims({sourceBytes,bridgeLogBytes,cliStdoutBytes,hostCapture,reviewSessionId}={}){
 if(!Buffer.isBuffer(sourceBytes)||!sourceBytes.length||
    !Buffer.isBuffer(bridgeLogBytes)||!bridgeLogBytes.length||
    !Buffer.isBuffer(cliStdoutBytes)||!cliStdoutBytes.length||
    !hostCapture||typeof hostCapture.nonce!=='string'||
    !Number.isSafeInteger(hostCapture.pid)||hostCapture.pid<=0||
    typeof reviewSessionId!=='string'||!/^[a-f0-9-]{36}$/.test(reviewSessionId))
    fail('INPUT_REQUIRED');
 return Object.freeze({kind:'B00106_LOCAL_BOUND_REVIEW_ENVELOPE_V1',version:1,
  sourceSha256:sha(sourceBytes),bridgeLogSha256:sha(bridgeLogBytes),
  cliStdoutSha256:sha(cliStdoutBytes),
  hostCaptureSha256:sha(Buffer.from(JSON.stringify(hostCapture))),
  captureNonce:hostCapture.nonce,capturePid:hostCapture.pid,
  reviewSessionId,environment:'CST-DEV',authorization:'NONE'});
}
export function boundEnvelopeSigningBytes(claims){
 if(!exact(claims,KEYS)||claims.kind!=='B00106_LOCAL_BOUND_REVIEW_ENVELOPE_V1'||
    claims.version!==1||claims.environment!=='CST-DEV'||claims.authorization!=='NONE'||
    !['sourceSha256','bridgeLogSha256','cliStdoutSha256','hostCaptureSha256'].every(k=>H64.test(claims[k]))||
    typeof claims.captureNonce!=='string'||!/^[a-f0-9-]{36}$/.test(claims.captureNonce)||
    !Number.isSafeInteger(claims.capturePid)||claims.capturePid<=0||
    typeof claims.reviewSessionId!=='string'||!/^[a-f0-9-]{36}$/.test(claims.reviewSessionId))
   fail('CLAIMS_INVALID');
 return Buffer.from(DOMAIN+JSON.stringify(Object.fromEntries(KEYS.map(k=>[k,claims[k]])))+'\n');
}
export function inspectSignedBoundEnvelope({claims,signatureBase64url,
 trustedPublicKeyPem,trustedSpkiSha256,sourceBytes,bridgeLogBytes,
 cliStdoutBytes,hostCapture,hostCaptureSignatureBase64url,expectedSha256}={}){
 const signingBytes=boundEnvelopeSigningBytes(claims);
 if(typeof trustedPublicKeyPem!=='string'||!H64.test(trustedSpkiSha256))
  fail('TRUST_ANCHOR_REQUIRED');
 let key;try{key=createPublicKey(trustedPublicKeyPem)}catch{fail('PUBLIC_KEY_INVALID')}
 if(key.asymmetricKeyType!=='ed25519')fail('ED25519_REQUIRED');
 const digest=Buffer.from(sha(key.export({format:'der',type:'spki'})),'hex');
 if(!timingSafeEqual(digest,Buffer.from(trustedSpkiSha256,'hex')))fail('TRUST_PIN_MISMATCH');
 if(typeof signatureBase64url!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signatureBase64url))
   fail('SIGNATURE_REQUIRED');
 const signature=Buffer.from(signatureBase64url,'base64url');
 if(signature.length!==64||signature.toString('base64url')!==signatureBase64url||
    !edVerify(null,signingBytes,key,signature))fail('SIGNATURE_INVALID');
 if(!Buffer.isBuffer(cliStdoutBytes)||!Buffer.isBuffer(sourceBytes)||
    !Buffer.isBuffer(bridgeLogBytes)||hostCapture?.stdoutSha256!==sha(cliStdoutBytes)||
    claims.cliStdoutSha256!==sha(cliStdoutBytes)||
    claims.sourceSha256!==sha(sourceBytes)||
    claims.bridgeLogSha256!==sha(bridgeLogBytes)||
    claims.hostCaptureSha256!==sha(Buffer.from(JSON.stringify(hostCapture))))
    fail('ARTIFACT_SUBSTITUTION');
 const cli=(()=>{try{
  const b=cliStdoutBytes;
  return JSON.parse(b[0]===255&&b[1]===254?b.subarray(2).toString('utf16le'):b.toString('utf8').replace(/^\uFEFF/,''));
 }catch{fail('CLI_BYTES_INVALID')}})();
 const rebuilt=makeBoundEnvelopeClaims({sourceBytes,bridgeLogBytes,cliStdoutBytes,hostCapture,
  reviewSessionId:cli.sessionId});
 if(JSON.stringify(rebuilt)!==JSON.stringify(claims)||claims.sourceSha256!==expectedSha256)
  fail('ARTIFACT_SUBSTITUTION');
 let events;try{events=bridgeLogBytes.toString('utf8').trim().split(/\r?\n/).map(JSON.parse)}
 catch{fail('BRIDGE_LOG_INVALID')}
 const binding=inspectBoundLocalReview({sourceBytes,bridgeEvents:events,cliStdoutBytes,
  hostCapture,signatureBase64url:hostCaptureSignatureBase64url,
  trustedPublicKeyPem,trustedSpkiSha256,expectedSha256});
 if(!binding.sourceReadQaVerified||!binding.signedHostCaptureVerified)fail('BINDING_INVALID');
 return Object.freeze({kind:'B00106_LOCAL_BOUND_ENVELOPE_VERIFICATION',
  envelopeSignatureVerified:true,allArtifactDigestsMatched:true,
  childCaptureSignatureVerified:true,readQaObserved:true,
  independentlyAuthenticatedHost:false,independentlyPinnedTrustAnchor:false,
  authenticatedBridgeOrigin:false,advisoryReviewReceiptIssued:false,
  grantsClaim:false,grantsLease:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO'});
}

// Strict opt-in gate for a caller-issued challenge, not for archival verification.
// The caller must generate/persist the challenge independently, before invocation.
// This check does not prove challenge issuance, nonce consumption, host identity,
// reviewer independence, or a trusted authorization receipt.
export function inspectChallengeBoundEnvelope({
 expectedCaptureNonce,expectedReviewSessionId,...bundle
}={}){
 const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
 if(typeof expectedCaptureNonce!=='string'||!UUID.test(expectedCaptureNonce)||
    typeof expectedReviewSessionId!=='string'||!UUID.test(expectedReviewSessionId))
   fail('EXTERNAL_CHALLENGE_REQUIRED');
 if(bundle.claims?.captureNonce!==expectedCaptureNonce||
    bundle.claims?.reviewSessionId!==expectedReviewSessionId)
   fail('EXTERNAL_CHALLENGE_MISMATCH');
 const result=inspectSignedBoundEnvelope(bundle);
 return Object.freeze({...result,
  suppliedChallengeMatched:true,
  challengeIssuanceAuthenticated:false,
  replayConsumptionVerified:false,
  hostIdentityVerified:false,
  grantsClaim:false,grantsLease:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO'});
}
