// CST-DEV B001-06: optional host-attested SOURCE_ONLY review -> existing OTP HMAC.
// Not an HTTP handler, Windows signer, permission grant, or runnable live issuer.
// Both trust pins and nonce consumer must be injected by an independently
// authenticated host. There is NO default nonce persistence or local fallback:
// runtime wiring requires a separately approved CST-DEV Supabase-only port.
// Evidence may NEVER choose its own trusted public keys.
import {createHash,createPublicKey,timingSafeEqual,verify as edVerify} from 'node:crypto';
import {issueB00106ReviewReceiptFromCliSource,inspectCliReview} from './b00106-openclaw-review-origin.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

const deny=x=>{throw Error('B00106_HOST_REVIEW_ADMISSION_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sid=x=>typeof x==='string'&&/^S-1-5-21-(?:[0-9]+-){3}[0-9]+$/.test(x);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const FIELDS=Object.freeze([
 'kind','version','environment','jobId','scope','authorization','nonce',
 'sourceSha256','cliStdoutSha256','reviewRunId','hostPid','hostStartedAtMs',
 'hostImageSha256','hostProcessSid','custodianSid','osTokenObservedByWitness',
 'exitCode','witnessedAtMs','expiresAtMs'
]);
const DOMAIN=Object.freeze({
 host:'CST_DEV_B00106_INDEPENDENT_WINDOWS_HOST_WITNESS_V1\n',
 custodian:'CST_DEV_B00106_CUSTODIAN_SOURCE_REVIEW_ATTEST_V1\n'
});
function pinnedKey(pin){
 if(!exact(pin,['publicKeyPem','spkiSha256'])||!hex(pin.spkiSha256)||
    typeof pin.publicKeyPem!=='string')deny('SERVER_CONTROLLED_PIN_REQUIRED');
 let publicKey;
 try{publicKey=createPublicKey(pin.publicKeyPem)}catch{deny('PUBLIC_KEY_INVALID')}
 if(publicKey.type!=='public'||publicKey.asymmetricKeyType!=='ed25519')
  deny('ED25519_REQUIRED');
 const digest=Buffer.from(sha(publicKey.export({type:'spki',format:'der'})),'hex');
 if(!timingSafeEqual(digest,Buffer.from(pin.spkiSha256,'hex')))
  deny('TRUST_PIN_MISMATCH');
 return publicKey;
}
export function b00106HostWitnessSigningBytes(role,claims){
 if(!Object.hasOwn(DOMAIN,role)||!exact(claims,FIELDS)||
    claims.kind!=='B00106_HOST_REVIEW_WITNESSED_SOURCE_V1'||claims.version!==1||
    claims.environment!=='CST-DEV'||claims.jobId!==B006_RECLAIM_BRIDGE||
    claims.scope!=='SOURCE_ONLY'||claims.authorization!=='NONE'||
    !/^[a-f0-9]{64}$/.test(claims.nonce)||
    !hex(claims.sourceSha256)||!hex(claims.cliStdoutSha256)||
    !hex(claims.hostImageSha256)||
    typeof claims.reviewRunId!=='string'||
    !/^[a-f0-9]{8}-[a-f0-9-]{27,}$/.test(claims.reviewRunId)||
    !Number.isSafeInteger(claims.hostPid)||claims.hostPid<=0||
    !sid(claims.hostProcessSid)||!sid(claims.custodianSid)||
    claims.hostProcessSid===claims.custodianSid||
    claims.osTokenObservedByWitness!==true||claims.exitCode!==0||
    !['hostStartedAtMs','witnessedAtMs','expiresAtMs'].every(
      k=>Number.isSafeInteger(claims[k])&&claims[k]>0))
  deny('EXACT_SOURCE_ONLY_CLAIMS_REQUIRED');
 const ordered=Object.fromEntries(FIELDS.map(k=>[k,claims[k]]));
 return Buffer.from(DOMAIN[role]+JSON.stringify(ordered)+'\n','utf8');
}
function verifySigned(role,claims,signature,pin){
 const bytes=b00106HostWitnessSigningBytes(role,claims);
 if(typeof signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signature))
  deny('SIGNATURE_REQUIRED');
 const raw=Buffer.from(signature,'base64url');
 if(raw.length!==64||raw.toString('base64url')!==signature||
    !edVerify(null,bytes,pin,raw))
  deny('SIGNATURE_INVALID');
 return sha(bytes);
}
export function verifyB00106HostReviewWitness({
 claims,hostWitnessSignature,custodianSignature,trustedHostPin,
 trustedCustodianPin,cliStdoutBytes,sourceBytes,expectedSourceSha256,
 expectedHostImageSha256,expectedHostSid,expectedCustodianSid,
 expectedNonce,nowMs=Date.now()
}={}){
 if(!Buffer.isBuffer(cliStdoutBytes)||cliStdoutBytes.length<16||
    cliStdoutBytes.length>262144||!Buffer.isBuffer(sourceBytes)||
    sourceBytes.length<16||sourceBytes.length>262144||
    !hex(expectedSourceSha256)||!hex(expectedHostImageSha256)||
    !sid(expectedHostSid)||!sid(expectedCustodianSid)||
    typeof expectedNonce!=='string'||!/^[a-f0-9]{64}$/.test(expectedNonce)||
    !Number.isSafeInteger(nowMs)||nowMs<=0)deny('TRUSTED_INPUTS_REQUIRED');
 if(sha(sourceBytes)!==expectedSourceSha256||
    sha(cliStdoutBytes)!==claims?.cliStdoutSha256||
    claims?.sourceSha256!==expectedSourceSha256||
    claims?.hostImageSha256!==expectedHostImageSha256||
    claims?.hostProcessSid!==expectedHostSid||
    claims?.custodianSid!==expectedCustodianSid||
    claims?.nonce!==expectedNonce)
  deny('SOURCE_SESSION_OR_HOST_MISMATCH');
 if(claims.hostStartedAtMs>claims.witnessedAtMs||
    claims.witnessedAtMs-claims.hostStartedAtMs>300000||
    claims.witnessedAtMs>nowMs+5000||
    nowMs-claims.witnessedAtMs>60000||
    claims.expiresAtMs-claims.witnessedAtMs>90000||
    claims.expiresAtMs-nowMs<30000)
  deny('HOST_WITNESS_STALE_OR_EXPIRED');
 let cli;
 try{cli=JSON.parse(cliStdoutBytes.toString('utf8'))}
 catch{deny('CAPTURED_CLI_JSON_INVALID')}
 if(!cli||cli.runId!==claims.reviewRunId||cli.status!=='ok'||
    cli.summary!=='completed')deny('REVIEW_RUN_NOT_BOUND');
 // Prove the actual read-only CLI transcript BEFORE charging the nonce.
 inspectCliReview({cli,expectedSourceCommit:expectedSourceSha256,
  nowMs,exitCode:0});
 const hostKey=pinnedKey(trustedHostPin);
 const custodianKey=pinnedKey(trustedCustodianPin);
 if(trustedHostPin.spkiSha256===trustedCustodianPin.spkiSha256)
  deny('INDEPENDENT_SIGNERS_REQUIRED');
 const hostDigest=verifySigned('host',claims,hostWitnessSignature,hostKey);
 const custodianDigest=verifySigned('custodian',claims,custodianSignature,custodianKey);
 return Object.freeze({kind:'B00106_HOST_SOURCE_REVIEW_WITNESS_VERIFIED',
  capturedCli:cli,hostWitnessSigningSha256:hostDigest,
  custodianSigningSha256:custodianDigest,
  twoDistinctPinnedSignaturesVerified:true,
  // Valid signatures authenticate the enrolled signers, NOT their OS policy.
  osWitnessImplementationAuditedByThisModule:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,
  grantsAck:false,releaseDecision:'NO_GO'});
}
export async function issueB00106ReviewFromTrustedHost({
 consumeChallengeOnce,serverReviewSecretBase64url,nowMs=Date.now(),...witnessInputs
}={}){
 if(typeof consumeChallengeOnce!=='function')
  deny('TRUSTED_ATOMIC_NONCE_CONSUMER_REQUIRED');
 const verified=verifyB00106HostReviewWitness({...witnessInputs,nowMs});
 // Must be a persistent, atomic, one-shot consume operation controlled by
 // the issuer. No process-local Set or caller-asserted "consumed" claim.
 const consumed=await consumeChallengeOnce({
  nonce:witnessInputs.expectedNonce,
  sourceSha256:witnessInputs.expectedSourceSha256,
  reviewRunId:verified.capturedCli.runId
 });
 if(consumed!==true)deny('CHALLENGE_NOT_ATOMICALLY_CONSUMED');
 const candidate=issueB00106ReviewReceiptFromCliSource({
  cli:verified.capturedCli,
  expectedSourceCommit:witnessInputs.expectedSourceSha256,
  nowMs,
  exitCode:0,serverReviewSecretBase64url
 });
 return Object.freeze({
  kind:'B00106_SOURCE_ONLY_HOST_WITNESSED_HMAC_CANDIDATE',
  review:candidate.review,reviewReceipt:candidate.receipt,
  twoDistinctPinnedSignaturesVerified:true,
  challengeConsumedByTrustedPort:true,
  noHostKeyEnrollmentPerformed:true,
  ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,
  grantsAck:false,releaseDecision:'NO_GO'
 });
}
