// CST-DEV B001-06: server-INTERNAL, independent DELL origin custody.
// This does not connect to DELL, create signers, post an ACK, or issue a claim.
// A separate reviewed DELL/OS collector must first seal an independently
// authenticated native observation in a pinned root-owned file. Until then,
// live signed ACK remains NO_GO. No file path can come from HTTP/model input.
import {constants,openSync,readFileSync,closeSync,fstatSync,lstatSync,readdirSync}
 from 'node:fs';
import {join} from 'node:path';
import {createHash,createPublicKey,verify,timingSafeEqual} from 'node:crypto';
import {B006_BATCH,B006_JOB,evidenceHash,canonicalJson,projectB006Native} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';

export const B00106_ACK_ORIGIN_ROOT='/etc/ai-task/b00106-postnative-ack-origin';
const deny=x=>{throw Error('B00106_POSTNATIVE_ACK_ORIGIN_'+x)};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...keys].sort().join('|');
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&
 /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const SID=/^S-1-5-21-(?:[0-9]{1,12}-){3}[0-9]{1,12}$/;
const sha=x=>createHash('sha256').update(x).digest('hex');
// Native receipts stored on DELL are the canonical, projected OpenClaw
// terminal bytes (canonicalJson + trailing LF), not arbitrary worker JSON.
// A third signer may only attest the exact SHA observed in the verified
// independent DELL readback. Never trust caller-supplied receipt hashes.
function observedNativeReceiptSha256(observed,phase,config){
 let native;
 try{native=projectB006Native(observed?.[phase]?.workerRun,phase,config)}
 catch{deny('NATIVE_RECEIPT_NOT_CANONICAL')}
 return sha(Buffer.from(canonicalJson(native)+'\n','utf8'));
}
const MANIFEST=['kind','version','environment','projectRef','bridgeJobId',
 'collectorSid','spkiSha256'];
const MANIFEST_V2=[...MANIFEST,'signatureAlgorithm'];
const P256_ALGORITHM='ECDSA_P256_SHA256_P1363';
const CLAIMS=['kind','version','environment','projectRef','batchId','jobKey',
 'bridgeJobId','generationId','sourceCommit','collectorSid','receiver',
 'resultReceiptId','observedSha256','dbHistorySha256','preflightSha256',
 'observerSignatureSha256','receiverSignatureSha256',
 'solveNativeReceiptSha256','executeNativeReceiptSha256',
 'nonce','issuedAt','expiresAt'];
const NAMES=Object.freeze(['origin-fingerprints.json','origin-public.pem',
 'sealed-origin.json']);
const DOMAIN='CST_DEV_B00106_POSTNATIVE_SIGNED_INDEPENDENT_OS_ORIGIN_V1\n';
const DOMAIN_V2='CST_DEV_B00106_POSTNATIVE_SIGNED_INDEPENDENT_OS_ORIGIN_V2_ECDSA_P256_SHA256_P1363\n';
export const b00106SignedOriginBytes=claims=>{
 const v2=claims?.version===2;
 if(!exact(claims,CLAIMS)||
  claims.kind!==(v2?'B00106_POSTNATIVE_INDEPENDENT_OS_ORIGIN_V2':
     'B00106_POSTNATIVE_INDEPENDENT_OS_ORIGIN_V1')||
  ![1,2].includes(claims.version)||claims.environment!=='CST-DEV'||
  claims.projectRef!=='xssrfshdrtdfupgqwfdw'||
  claims.batchId!==B006_BATCH||claims.jobKey!==B006_JOB||
  claims.bridgeJobId!==B006_RECLAIM_BRIDGE||
  claims.sourceCommit!==POSTNATIVE_SOURCE||
  !SID.test(claims.collectorSid)||!uuid(claims.generationId)||
  !uuid(claims.resultReceiptId)||
  !/^[a-z0-9_.:-]{3,120}$/i.test(claims.receiver??'')||
  ['gpt02-dev','gpt02-dev-recovery','OWNER','postgres','supabase_admin'].includes(claims.receiver)||
  !['observedSha256','dbHistorySha256','preflightSha256',
    'observerSignatureSha256','receiverSignatureSha256',
    'solveNativeReceiptSha256','executeNativeReceiptSha256'].every(k=>hash(claims[k]))||
  !/^[a-zA-Z0-9_-]{24,80}$/.test(claims.nonce??'')||
  typeof claims.issuedAt!=='string'||typeof claims.expiresAt!=='string'||
  !Number.isFinite(Date.parse(claims.issuedAt))||
  !Number.isFinite(Date.parse(claims.expiresAt))||
  new Date(claims.issuedAt).toISOString()!==claims.issuedAt||
  new Date(claims.expiresAt).toISOString()!==claims.expiresAt)
  deny('NONCANONICAL_SOURCE_CLAIMS');
 return Buffer.from((v2?DOMAIN_V2:DOMAIN)+canonicalJson(claims)+'\n','utf8');
};
function folder(path,uid){
 let st;try{st=lstatSync(path)}catch{deny('ROOT_NOT_PROVISIONED')}
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==uid||
   (st.mode&0o7777)!==0o700)deny('ROOT_DIRECTORY_UNTRUSTED');
 const names=readdirSync(path).sort();
 if(names.join('|')!==[...NAMES].sort().join('|'))
  deny('EXACT_ORIGIN_CUSTODY_FILES_REQUIRED');
}
function protectedBytes(path,uid,max=8192){
 let fd;try{fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC)}
 catch{deny('PROTECTED_ORIGIN_FILE_UNAVAILABLE')}
 try{
  const st=fstatSync(fd);
  if(!st.isFile()||st.nlink!==1||st.uid!==uid||
    (st.mode&0o7777)!==0o600||st.size<2||st.size>max)
   deny('PROTECTED_ORIGIN_FILE_UNTRUSTED');
  const bytes=readFileSync(fd),end=fstatSync(fd);
  if(bytes.length!==st.size||end.ino!==st.ino||
      end.mtimeMs!==st.mtimeMs||end.size!==st.size)
   deny('ORIGIN_FILE_CHANGED_DURING_READ');
  return bytes;
 }finally{closeSync(fd)}
}
function json(bytes){
 let o;try{o=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
 catch{deny('ORIGIN_JSON_INVALID')}
 if(!bytes.equals(Buffer.from(canonicalJson(o)+'\n')))
  deny('ORIGIN_FILE_NOT_CANONICAL');
 return o;
}
/**
 * Verifies root-owned source custody, a pinned Ed25519 v1 key or Windows
 * CNG-compatible ECDSA P-256 v2 key (distinct from
 * the independently pinned observer and receiver keys), exact DB and
 * native observation hashes, receiver principal name, and short freshness.
 * The trusted key must be previously enrolled to an OS-isolated DELL
 * collector SID by a DIFFERENT authorized custodian; this function does not
 * enroll that key, verify Windows process login, or fetch from a user path.
 *
 * For real runtime, root is fixed; hookable test paths require node --test.
 */
export function verifyB00106IndependentOriginCustody({
 proof,independent,observed,receiver,trustedPins,now=Date.now(),
 root=B00106_ACK_ORIGIN_ROOT,ownerUid=0
}={}){
 const test=process.env.NODE_ENV==='test'&&
  process.env.NODE_TEST_CONTEXT==='child-v8';
 if(!test&&(process.platform!=='linux'||
    process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||
    process.env.AI_TASK_DEV_B00106_POSTNATIVE_ORIGIN_ENABLED!=='true'))
   deny('LIVE_ORIGIN_FLAG_DISABLED');
 if(!test&&(root!==B00106_ACK_ORIGIN_ROOT||ownerUid!==0))
   deny('FIXED_ROOT_REQUIRED');
 if(!Number.isSafeInteger(now)||now<0||typeof root!=='string'||
    !root.startsWith('/')||root.includes('..')||
    !Number.isInteger(ownerUid)||ownerUid<0||
    !proof||proof.releaseDecision!=='NO_GO'||proof.ackIssued!==false||
    !proof.observerEd25519SignatureVerified||
    !proof.receiverEd25519SignatureVerified||
    independent?.kind!=='B00106_POSTNATIVE_DEDICATED_ACK_DB_READBACK'||
    independent.roleVerifiedByPostgreSQL!==(test?false:true)||
    independent.releaseDecision!=='NO_GO'||
    independent.resultReceiptId!==proof.resultReceiptId||
    independent.dbHistorySha256!==proof.dbHistorySha256||
    independent.preflightSha256!==evidenceHash(independent.preflight)||
    !trustedPins?.observer||!trustedPins?.receiver||
    !hash(trustedPins.observer.spkiSha256)||
    !hash(trustedPins.receiver.spkiSha256)||
    typeof receiver!=='string'||receiver!==proof.receiver||
    proof.observedSha256!==evidenceHash(observed))
   deny('INDEPENDENT_READER_AND_TWO_SIGNERS_REQUIRED');
 folder(root,ownerUid);
 const manifest=json(protectedBytes(join(root,NAMES[0]),ownerUid));
 const v2=manifest?.version===2;
 if(!exact(manifest,v2?MANIFEST_V2:MANIFEST)||
    manifest.kind!=='B00106_POSTNATIVE_INDEPENDENT_ORIGIN_TRUST_MANIFEST'||
    ![1,2].includes(manifest.version)||
    (v2&&manifest.signatureAlgorithm!==P256_ALGORITHM)||
    manifest.environment!=='CST-DEV'||
    manifest.projectRef!=='xssrfshdrtdfupgqwfdw'||
    manifest.bridgeJobId!==B006_RECLAIM_BRIDGE||
    !SID.test(manifest.collectorSid)||!hash(manifest.spkiSha256)||
    [trustedPins.observer.spkiSha256,trustedPins.receiver.spkiSha256]
      .includes(manifest.spkiSha256))
   deny('ORIGIN_MANIFEST_NOT_INDEPENDENT');
 const publicPem=protectedBytes(join(root,NAMES[1]),ownerUid,4096).toString('utf8');
 let publicKey;try{publicKey=createPublicKey(publicPem)}
 catch{deny('ORIGIN_PUBLIC_KEY_UNTRUSTED')}
 if(publicKey.type!=='public'||
    (v2?(publicKey.asymmetricKeyType!=='ec'||
       publicKey.asymmetricKeyDetails?.namedCurve!=='prime256v1'):
      publicKey.asymmetricKeyType!=='ed25519'))
  deny('PINNED_COLLECTOR_ALGORITHM_OR_CURVE_MISMATCH');
 const digest=Buffer.from(sha(publicKey.export({format:'der',type:'spki'})),'hex');
 if(!timingSafeEqual(digest,Buffer.from(manifest.spkiSha256,'hex')))
  deny('INDEPENDENT_COLLECTOR_PIN_MISMATCH');
 const sealed=json(protectedBytes(join(root,NAMES[2]),ownerUid));
 if(!exact(sealed,['claims','signature'])||
    typeof sealed.signature!=='string'||
    !/^[A-Za-z0-9_-]{86}$/.test(sealed.signature))
   deny('SIGNED_ORIGIN_ENVELOPE_INVALID');
 const c=sealed.claims,bytes=b00106SignedOriginBytes(c);
 if(c.version!==manifest.version||c.collectorSid!==manifest.collectorSid||
    c.generationId!==proof.generationId||
    c.resultReceiptId!==proof.resultReceiptId||
    c.receiver!==receiver||
    c.observedSha256!==proof.observedSha256||
    c.dbHistorySha256!==independent.dbHistorySha256||
    c.preflightSha256!==independent.preflightSha256||
    c.observerSignatureSha256!==proof.observerSignatureSha256||
    c.receiverSignatureSha256!==proof.receiverSignatureSha256||
    c.solveNativeReceiptSha256!==observedNativeReceiptSha256(
      observed,'solve',independent.preflight.config)||
    c.executeNativeReceiptSha256!==observedNativeReceiptSha256(
      observed,'execute',independent.preflight.config)||
    sha(c.nonce)!==proof.signedNonceSha256)
   deny('ORIGIN_NOT_BOUND_TO_INDEPENDENT_RECEIVER_AND_DB');
 const issued=Date.parse(c.issuedAt),expires=Date.parse(c.expiresAt);
 if(issued>now+5000||now-issued>30000||expires<=now||
    expires- issued>120000||expires<=issued)
   deny('ORIGIN_WITNESS_STALE');
 const signature=Buffer.from(sealed.signature,'base64url');
 if(signature.length!==64||
    signature.toString('base64url')!==sealed.signature||
    !verify(v2?'sha256':null,bytes,
      v2?{key:publicKey,dsaEncoding:'ieee-p1363'}:publicKey,
      signature))
   deny('COLLECTOR_SIGNATURE_INVALID');
 return Object.freeze({
  kind:'B00106_INDEPENDENT_ORIGIN_SIGNED_CUSTODY_VERIFIED',
  collectorSid:manifest.collectorSid,
  collectorSpkiSha256:manifest.spkiSha256,
  resultReceiptId:proof.resultReceiptId,
  generationId:proof.generationId,
  nativeObservationVerified:true,databaseCustodyVerified:true,
  receiverPrincipalVerified:true,
  collectorSignatureVerified:true,
  distinctOriginCollectorKey:true,
  grantsClaim:false,grantsExecution:false,grantsResult:false,
  grantsAck:false,ownerAccepted:false,releaseDecision:'NO_GO'
 });
}
