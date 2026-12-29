// CST-DEV B001-06: public-key trust enrollment candidate, source-only.
// The two PUBLIC Ed25519 keys must be independently provided by authorized
// custodians. This code never generates, imports or stores a private key,
// writes a trust root, authenticates Owner consent or issues any job grant.
import {createHash,createPublicKey,timingSafeEqual} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

const deny=reason=>{throw Error('B00106_V2_PUBLIC_ENROLLMENT_'+reason)};
const sha=buf=>createHash('sha256').update(buf).digest('hex');
function publicEd25519(pem,role){
 if(typeof pem!=='string'||Buffer.byteLength(pem,'utf8')<80||
    Buffer.byteLength(pem,'utf8')>2048||pem.includes('\0')||
    !pem.startsWith('-----BEGIN PUBLIC KEY-----\n')||
    !pem.endsWith('\n-----END PUBLIC KEY-----\n')||
    pem.includes('PRIVATE KEY')||pem.includes('\r'))
  deny(role+'_CANONICAL_PUBLIC_PEM_REQUIRED');
 let key;try{key=createPublicKey(pem)}catch{deny(role+'_INVALID_PUBLIC_KEY')}
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')
  deny(role+'_ED25519_REQUIRED');
 // No hidden content, second PEM envelope, or benign-looking annotations.
 // Accept exactly the canonical SPKI PEM that Node independently exports.
 if(key.export({format:'pem',type:'spki'})!==pem)
  deny(role+'_NONCANONICAL_PEM');
 const der=key.export({format:'der',type:'spki'});
 return {sha256:sha(der),fingerprint:Buffer.from(sha(der),'hex')};
}
export function prepareB00106V2PublicTrustCandidate({
 custodianPublicPem,ownerIssuerPublicPem
}={}){
 const c=publicEd25519(custodianPublicPem,'CUSTODIAN');
 const o=publicEd25519(ownerIssuerPublicPem,'OWNER_ISSUER');
 if(timingSafeEqual(c.fingerprint,o.fingerprint))
  deny('IDENTICAL_PUBLIC_KEYS_FORBIDDEN');
 const manifest={
  kind:'B00106_V2_CONSENT_TRUST_MANIFEST',
  version:1,environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,
  sourceCommit:POSTNATIVE_SOURCE,
  spkiSha256:Object.freeze({custodian:c.sha256,ownerIssuer:o.sha256})
 };
 Object.freeze(manifest);
 const canonical=canonicalJson(manifest);
 // Keep the existing verifier's body digest distinct from file bytes with LF.
 // Strings are immutable; custody enrollment must independently verify files.
 const manifestJson=canonical+'\n';
 return Object.freeze({
  kind:'B00106_V2_PUBLIC_TRUST_ENROLLMENT_CANDIDATE',
  manifestJson,manifestSha256:sha(canonical),
  manifestFileSha256:sha(manifestJson),manifest,
  expectedRoot:'/etc/ai-task/b00106-v2-consent-trust',
  expectedFiles:Object.freeze(['manifest.json','custodian-public.pem',
   'owner-issuer-public.pem']),
  privateKeysRead:false,privateKeysGenerated:false,
  independentCustodyAuthenticated:false,ownerSessionAuthenticated:false,
  trustRootInstalled:false,writesPerformed:0,
  grantsClaim:false,grantsExecution:false,grantsResult:false,
  grantsAck:false,releaseDecision:'NO_GO_INDEPENDENT_ENROLLMENT_REQUIRED'
 });
}
