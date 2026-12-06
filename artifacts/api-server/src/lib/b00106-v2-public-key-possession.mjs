// B001-06 DEV: public-only offline proof-of-possession challenge and check.
// Proof that a key SIGNED is not proof of its holder's OS/user identity,
// independent custody, Owner consent or replay-free operational enrollment.
// No private key access, signing, root installation, database or claim.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {prepareB00106V2PublicTrustCandidate} from './b00106-v2-public-trust-candidate.mjs';
const deny=x=>{throw Error('B00106_V2_POSSESSION_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const scope='CST_DEV_B00106_V2_KEY_POSSESSION_ONLY_V1\n';
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const nonceValid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&
 Buffer.from(x,'base64url').length===32&&Buffer.from(x,'base64url').toString('base64url')===x;
const signatureBytes=x=>{
 if(typeof x!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(x))deny('INVALID_SIGNATURE_ENCODING');
 const b=Buffer.from(x,'base64url');
 if(b.length!==64||b.toString('base64url')!==x)deny('INVALID_SIGNATURE_ENCODING');
 return b;
};
function suppliedChallenge(input){
 const {custodianPublicPem,ownerIssuerPublicPem,nonce,issuedAt,expiresAt}=input??{};
 const candidate=prepareB00106V2PublicTrustCandidate({custodianPublicPem,ownerIssuerPublicPem});
 if(!nonceValid(nonce)||!iso(issuedAt)||!iso(expiresAt))deny('INVALID_CHALLENGE');
 const from=Date.parse(issuedAt),to=Date.parse(expiresAt);
 if(to<=from||to-from>300000)deny('CHALLENGE_WINDOW_INVALID');
 const challenge=Object.freeze({
  kind:'B00106_V2_PUBLIC_KEY_POSSESSION_CHALLENGE',
  version:1,environment:'CST-DEV',
  manifestSha256:candidate.manifestSha256,
  bridgeJobId:candidate.manifest.bridgeJobId,
  sourceCommit:candidate.manifest.sourceCommit,
  nonce,issuedAt,expiresAt
 });
 const challengeDigest=sha(canonicalJson(challenge));
 const payloads=Object.freeze(Object.fromEntries(
  ['custodian','ownerIssuer'].map(role=>[role,
   Buffer.from(scope+canonicalJson({
    challengeSha256:challengeDigest,role,
    spkiSha256:candidate.manifest.spkiSha256[role]
   })+'\n','utf8')
  ])
 ));
 return {candidate,challenge,payloads};
}
export function prepareB00106V2PossessionChallenge(input){
 const {candidate,challenge,payloads}=suppliedChallenge(input);
 return Object.freeze({
  kind:'B00106_V2_POSSESSION_CHALLENGE_PREPARED',
  manifestSha256:candidate.manifestSha256,challenge,
  // The bytes are an enrollment challenge, NOT a consent/approval request.
  signingPayloads:payloads,signaturesPresent:false,
  independentCustodyAuthenticated:false,grantsClaim:false,
  releaseDecision:'NO_GO_INDEPENDENT_CUSTODY_REQUIRED'
 });
}
export function inspectB00106V2PossessionProof(input){
 const {custodianSignature,ownerIssuerSignature,nowMs}=input??{};
 const {candidate,challenge,payloads}=suppliedChallenge(input);
 const testClock=process.env.NODE_TEST_CONTEXT==='child-v8'&&
  process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 if(nowMs!==undefined&&!testClock)deny('CLOCK_OVERRIDE_FORBIDDEN');
 const at=nowMs??Date.now();
 if(!Number.isSafeInteger(at)||at<Date.parse(challenge.issuedAt)-30000||
    at>=Date.parse(challenge.expiresAt))deny('CHALLENGE_EXPIRED_OR_FUTURE');
 for(const [role,keyText,signature] of [
  ['custodian',input.custodianPublicPem,custodianSignature],
  ['ownerIssuer',input.ownerIssuerPublicPem,ownerIssuerSignature]
 ]){
  const key=createPublicKey(keyText);
  if(!verify(null,payloads[role],key,signatureBytes(signature)))
   deny(role.toUpperCase()+'_POSSESSION_SIGNATURE_INVALID');
 }
 return Object.freeze({
  kind:'B00106_V2_PUBLIC_KEY_CRYPTOGRAPHIC_POSSESSION_PRECHECK',
  manifestSha256:candidate.manifestSha256,
  publicKeySignaturesVerified:true,
  // A challenge signed twice could still be controlled by the same actor.
  signerPrincipalsAuthenticated:false,
  independentCustodyAuthenticated:false,noncePersistedOrConsumed:false,
  ownerSessionAuthenticated:false,ownerConsentRecorded:false,
  trustRootInstalled:false,privateKeysRead:false,writesPerformed:0,
  grantsClaim:false,grantsExecution:false,grantsResult:false,
  grantsAck:false,releaseDecision:'NO_GO_INDEPENDENT_CUSTODY_REQUIRED'
 });
}
