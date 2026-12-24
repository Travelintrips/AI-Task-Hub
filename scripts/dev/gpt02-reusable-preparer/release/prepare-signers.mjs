// Source-only prepare-only signing boundary. No generic signing route, private
// key generation, credential reader, persistence, lease or dispatch. Each
// signer process must implement its OWN reviewed authenticated custody and
// authoritative decision/facts readback. Caller cannot supply those records.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {canonicalPrepareOnlyClaims,signingBytes,createPrepareOnlyEvidenceProjector} from '../contract.mjs';
const fail=code=>{throw new Error(code)};
const hash=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const int=x=>Number.isSafeInteger(x)&&x>0&&x<=2147483647;
const time=x=>Number.isSafeInteger(x)&&x>0&&x<=8640000000000000;
const exact=(x,fields)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
function pin(pem,fingerprint){
 if(typeof pem!=='string'||pem.length>2000||!hex(fingerprint))fail('PREP_SIGNER_PIN_REQUIRED');
 const k=createPublicKey(pem);
 if(k.asymmetricKeyType!=='ed25519'||hash(k.export({type:'spki',format:'der'}))!==fingerprint)fail('PREP_SIGNER_PIN_MISMATCH');
 return k;
}
function sigMatches(sig,key,bytes){
 if(typeof sig!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(sig))return false;
 const b=Buffer.from(sig,'base64url');
 return b.length===64&&b.toString('base64url')===sig&&verify(null,bytes,key,b);
}
function scope(input,now){
 let c;
 try{c=JSON.parse(canonicalPrepareOnlyClaims(input))}catch{fail('PREP_SIGNER_CLAIMS_INVALID')}
 if(!time(now)||c.v!==1||c.environment!=='DEV'||c.project!=='xssrfshdrtdfupgqwfdw'||c.purpose!=='prepare-only'||c.companyId!=='default'||
 !int(c.taskId)||c.taskId<=139||!int(c.picId)||!int(c.picAuditId)||!hex(c.instructionSha256)||
 typeof c.ownerSubject!=='string'||!/^[-A-Za-z0-9_.:@]{1,180}$/.test(c.ownerSubject)||!uuid(c.requestId)||!uuid(c.grantId)||
 c.requestId===c.grantId||!hex(c.nonceDigest)||!time(c.issuedAtMs)||!time(c.expiresAtMs)||
 c.issuedAtMs>now||c.expiresAtMs<=now||c.expiresAtMs-c.issuedAtMs>180000)fail('PREP_SIGNER_SCOPE_OR_WINDOW_DENIED');
 return Object.freeze(c);
}
const DECISION=['decisionId','decision','environment','companyId','taskId','ownerSubject','claimsSha256','roleAtDecision','authMethod','googleVerifiedAtMs','decidedAtMs','expiresAtMs'];
function verifyDecision(d,c,now){
 if(!exact(d,DECISION)||!uuid(d.decisionId)||d.decision!=='APPROVE_PREPARE_ONLY'||d.environment!=='DEV'||
 d.companyId!==c.companyId||d.taskId!==c.taskId||d.ownerSubject!==c.ownerSubject||d.claimsSha256!==hash(canonicalPrepareOnlyClaims(c))||
 d.roleAtDecision!=='super_admin'||d.authMethod!=='supabase_google_identity'||!time(d.googleVerifiedAtMs)||!time(d.decidedAtMs)||!time(d.expiresAtMs)||
 d.googleVerifiedAtMs>d.decidedAtMs||d.decidedAtMs>now||now-d.googleVerifiedAtMs>600000||
 d.decidedAtMs<c.issuedAtMs||d.expiresAtMs<=now||d.expiresAtMs!==c.expiresAtMs)fail('PREP_SIGNER_OWNER_DECISION_DENIED');
 return Object.freeze({...d});
}
function verifyFacts(f,c){
 if(!exact(f,['companyId','taskId','status','source','title','instruction','picId','picAuditId','ownerSubject','picActive','freshGoogleSuperAdmin','existingExecutionCount','existingPreparationCount'])||
 f.companyId!==c.companyId||f.taskId!==c.taskId||f.picId!==c.picId||f.picAuditId!==c.picAuditId||f.ownerSubject!==c.ownerSubject||
 f.picActive!==true||f.freshGoogleSuperAdmin!==true||f.status!=='new_inquiry'||f.source!=='manual'||f.existingExecutionCount!==0||f.existingPreparationCount!==0||
 typeof f.instruction!=='string'||f.instruction.length<12||f.instruction.length>2000||/[\x00-\x1f\x7f]/.test(f.instruction)||
 /^\s*(?:AI Core bridge command|bridge-command:)/i.test(f.instruction)||/\b(?:057d9f3[cd]|TASK167_LOCALCACHE_FINAL)\b/i.test(f.instruction)||
 typeof f.title!=='string'||!f.title.trim()||/^\s*AI Core bridge command\b/i.test(f.title)||hash(f.instruction)!==c.instructionSha256)
  fail('PREP_SIGNER_PERSISTED_FACTS_DENIED');
 return Object.freeze({...f});
}
function lookup(c){return Object.freeze({companyId:c.companyId,taskId:c.taskId,ownerSubject:c.ownerSubject,requestId:c.requestId,grantId:c.grantId,claimsSha256:hash(canonicalPrepareOnlyClaims(c))});}
function dependencies(readDecision,readFacts,signWithCustody,clock){
 if([readDecision,readFacts,signWithCustody,clock].some(x=>typeof x!=='function'))fail('PREP_SIGNER_TRUST_DEPENDENCIES_REQUIRED');
}
async function readVerified(c,readDecision,readFacts,clock){
 const d=verifyDecision(await readDecision(lookup(c)),c,clock());
 const f=verifyFacts(await readFacts(lookup(c)),c);
 scope(c,clock());verifyDecision(d,c,clock());
 return f;
}
export function createPrepareOnlyOwnerSigner({ownerPublicKeyPem,ownerFingerprint,readDecision,readFacts,signWithCustody,clock=Date.now}){
 dependencies(readDecision,readFacts,signWithCustody,clock);
 const key=pin(ownerPublicKeyPem,ownerFingerprint);
 return async function signOwner(claims){
  const c=scope(claims,clock());
  await readVerified(c,readDecision,readFacts,clock);
  const bytes=signingBytes(c,'owner'),signature=await signWithCustody(bytes);
  // Read current authoritative decision/facts again after custody returns. A
  // signature generated on a revoked/expired scope is never returned.
  await readVerified(c,readDecision,readFacts,clock);
  if(!sigMatches(signature,key,bytes))fail('PREP_SIGNER_OWNER_CUSTODY_MISMATCH');
  return Object.freeze({claims:c,ownerSignature:signature});
 };
}
export function createPrepareOnlyIssuerSigner({config,readDecision,readFacts,signWithCustody,clock=Date.now}){
 dependencies(readDecision,readFacts,signWithCustody,clock);
 if(!exact(config,['ownerPublicKeyPem','ownerFingerprint','issuerPublicKeyPem','issuerFingerprint'])||config.ownerFingerprint===config.issuerFingerprint)fail('PREP_SIGNER_DISTINCT_PINS_REQUIRED');
 const owner=pin(config.ownerPublicKeyPem,config.ownerFingerprint),issuer=pin(config.issuerPublicKeyPem,config.issuerFingerprint);
 const projector=createPrepareOnlyEvidenceProjector(config);
 return async function countersign(ownerEnvelope){
  if(!exact(ownerEnvelope,['claims','ownerSignature']))fail('PREP_SIGNER_OWNER_ENVELOPE_INVALID');
  const c=scope(ownerEnvelope.claims,clock()),ownerSignature=ownerEnvelope.ownerSignature;
  if(!sigMatches(ownerSignature,owner,signingBytes(c,'owner')))fail('PREP_SIGNER_OWNER_SIGNATURE_DENIED');
  await readVerified(c,readDecision,readFacts,clock);
  const bytes=signingBytes(c,'issuer'),issuerSignature=await signWithCustody(bytes);
  const facts=await readVerified(c,readDecision,readFacts,clock);
  if(!sigMatches(issuerSignature,issuer,bytes))fail('PREP_SIGNER_ISSUER_CUSTODY_MISMATCH');
  const envelope=Object.freeze({claims:c,ownerSignature,issuerSignature});
  if(!projector(envelope,facts,clock()).matched)fail('PREP_SIGNER_EVIDENCE_PROJECTION_DENIED');
  return envelope;
 };
}
