// B001-06 LOCAL FIRST: Bind a captured child stdout to the source-read QA.
// A signature over stdout only does NOT authenticate independent bridge logs.
// This verifier never issues or authorizes a trusted review receipt.
import {createHash} from 'node:crypto';
import {inspectLocalSourceRead,decodeCapturedCli} from './b00106-oc-local-read-attestation.mjs';
import {verifyHostCaptureSignature} from './b00106-oc-host-capture-signature.mjs';
const deny=x=>{throw Error('B00106_BOUND_REVIEW_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
export function inspectBoundLocalReview({
 sourceBytes,bridgeEvents,cliStdoutBytes,hostCapture,signatureBase64url,
 trustedPublicKeyPem,trustedSpkiSha256,expectedSha256
}={}){
 if(!Buffer.isBuffer(cliStdoutBytes)||cliStdoutBytes.length===0||
    cliStdoutBytes.length>1048576)deny('CAPTURED_STDOUT_REQUIRED');
 if(hostCapture?.stdoutSha256!==sha(cliStdoutBytes))
   deny('HOST_STDOUT_DIGEST_MISMATCH');
 const signed=verifyHostCaptureSignature({
   report:hostCapture,signatureBase64url,trustedPublicKeyPem,trustedSpkiSha256
 });
 if(signed.signatureCryptographicallyVerified!==true||signed.releaseDecision!=='NO_GO')
   deny('SIGNATURE_VERIFICATION_NOT_ACCEPTED');
 const cli=decodeCapturedCli(cliStdoutBytes);
 const read=inspectLocalSourceRead({sourceBytes,bridgeEvents,cli,expectedSha256});
 if(read.readToolObserved!==true||read.sourceSha256!==expectedSha256||
    read.releaseDecision!=='NO_GO')deny('SOURCE_READ_NOT_ACCEPTED');
 return Object.freeze({
  kind:'B00106_BOUND_LOCAL_REVIEW_PROOF_QA',
  sourceSha256:expectedSha256,cliStdoutSha256:hostCapture.stdoutSha256,
  signedHostCaptureVerified:true,sourceReadQaVerified:true,
  bridgeLogSignedOrHostAuthenticated:false,
  reviewerIdentityTrusted:false,sourceReviewVerdictAuthenticated:false,
  trustedHostReviewReceiptIssued:false,ownerConsentRecorded:false,
  grantsClaim:false,grantsLease:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
