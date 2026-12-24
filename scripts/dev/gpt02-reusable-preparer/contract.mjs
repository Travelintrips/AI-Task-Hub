/**
 * SOURCE-ONLY design fixture for reusable GPT02 prepare-only admission.
 * Not wired to API, DB, vault, issuer, worker or service. No credential or grant
 * is minted. A match is not live authorization, replay prevention or dispatch.
 */
import {createHash,createPublicKey,verify} from 'node:crypto';
const DOMAIN='CST_GPT02_PREPARE_ONLY_V1';
const PROJECT='xssrfshdrtdfupgqwfdw';
const HEX=/^[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const FIELDS=Object.freeze(['v','environment','project','purpose','companyId','taskId','picId','picAuditId','instructionSha256','ownerSubject','requestId','grantId','nonceDigest','issuedAtMs','expiresAtMs']);
const exact=(v,fields)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...fields].sort().join(',');
const pos=v=>Number.isSafeInteger(v)&&v>0;
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const deny=reason=>Object.freeze({matched:false,reason,leaseGranted:false,prepared:false,dispatchPermitted:false,operatorApprovalGranted:false,readOnly:true});
export function canonicalPrepareOnlyClaims(c){
 if(!exact(c,FIELDS))throw Error('CLAIMS_FIELD_MISMATCH');
 return JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,c[k]])));
}
export function signingBytes(c,kind){
 if(kind!=='owner'&&kind!=='issuer')throw Error('SIGNER_KIND_INVALID');
 return Buffer.from(DOMAIN+'\n'+kind+'\n'+canonicalPrepareOnlyClaims(c),'utf8');
}
function pinned(pem,fingerprint){
 if(typeof pem!=='string'||!HEX.test(fingerprint)||pem.length>2000)throw Error('PIN_REQUIRED');
 const k=createPublicKey(pem);
 if(k.asymmetricKeyType!=='ed25519'||createHash('sha256').update(k.export({format:'der',type:'spki'})).digest('hex')!==fingerprint)throw Error('PIN_MISMATCH');
 return k;
}
function signatureMatches(sig,key,bytes){
 if(typeof sig!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(sig))return false;
 const b=Buffer.from(sig,'base64url');
 return b.length===64&&b.toString('base64url')===sig&&verify(null,bytes,key,b);
}
// Trusted key configuration is supplied ONLY by the independently reviewed
// deployment trust store, never accepted from a request or returned grant.
export function createPrepareOnlyVerifier(config){
 let owner,issuer;
 try{
  if(!exact(config,['ownerPublicKeyPem','ownerFingerprint','issuerPublicKeyPem','issuerFingerprint'])||config.ownerFingerprint===config.issuerFingerprint)throw Error('INDEPENDENT_PINS_REQUIRED');
  owner=pinned(config.ownerPublicKeyPem,config.ownerFingerprint);
  issuer=pinned(config.issuerPublicKeyPem,config.issuerFingerprint);
 }catch{return ()=>deny('PINNED_DISTINCT_KEYS_REQUIRED');}
 // facts/ledger are deliberately separate trust inputs. A future integration
 // MUST read them using the independently authenticated authority inside one
 // transaction. This isolated function cannot establish that trust itself.
 return function inspect(envelope,facts,ledger,now=Date.now()){
  try{
   if(!exact(envelope,['claims','ownerSignature','issuerSignature'])||!pos(now)||!exact(envelope.claims,FIELDS))return deny('CLAIMS_FIELD_MISMATCH');
   const c=envelope.claims;
   if(c.v!==1||c.environment!=='DEV'||c.project!==PROJECT||c.purpose!=='prepare-only'||c.companyId!=='default'||
      !pos(c.taskId)||c.taskId<=139||!pos(c.picId)||!pos(c.picAuditId)||!HEX.test(c.instructionSha256)||
      typeof c.ownerSubject!=='string'||!/^[-A-Za-z0-9_.:@]{1,180}$/.test(c.ownerSubject)||
      !UUID.test(c.requestId)||!UUID.test(c.grantId)||c.requestId===c.grantId||!HEX.test(c.nonceDigest)||
      !pos(c.issuedAtMs)||!pos(c.expiresAtMs)||c.issuedAtMs>now||c.expiresAtMs<=now||
      c.expiresAtMs<=c.issuedAtMs||c.expiresAtMs-c.issuedAtMs>180000)return deny('SCOPE_OR_WINDOW_INVALID');
   if(!signatureMatches(envelope.ownerSignature,owner,signingBytes(c,'owner'))||
      !signatureMatches(envelope.issuerSignature,issuer,signingBytes(c,'issuer')))return deny('DETACHED_SIGNATURE_INVALID');
   if(!exact(facts,['companyId','taskId','status','source','title','instruction','picId','picAuditId','ownerSubject','picActive','freshGoogleSuperAdmin','existingExecutionCount','existingPreparationCount'])||
      facts.companyId!==c.companyId||facts.taskId!==c.taskId||facts.picId!==c.picId||facts.picAuditId!==c.picAuditId||
      facts.ownerSubject!==c.ownerSubject||facts.picActive!==true||facts.freshGoogleSuperAdmin!==true||
      facts.status!=='new_inquiry'||facts.source!=='manual'||facts.existingExecutionCount!==0||facts.existingPreparationCount!==0||
      typeof facts.instruction!=='string'||facts.instruction.length<12||facts.instruction.length>2000||
      /[\x00-\x1f\x7f]/.test(facts.instruction)||/^\s*(?:AI Core bridge command|bridge-command:)/i.test(facts.instruction)||
      /\b(?:057d9f3[cd]|TASK167_LOCALCACHE_FINAL)\b/i.test(facts.instruction)||
      typeof facts.title!=='string'||!facts.title.trim()||/^\s*AI Core bridge command\b/i.test(facts.title)||
      hash(facts.instruction)!==c.instructionSha256)return deny('PERSISTED_TASK_OR_PIC_MISMATCH');
   // Must prove no prior consumption, no concurrent grant, exact grant claim
   // fingerprint, verified relock coverage, and role expiry matches grant.
   // This snapshot is NOT a reservation; DB must atomically enforce all checks.
   if(!exact(ledger,['grantId','requestId','nonceDigest','claimsSha256','state','activeGrantCount','consumedCount','relockVerified','roleScopeVerified','connectionLimit','roleExpiresAtMs'])||
      ledger.grantId!==c.grantId||ledger.requestId!==c.requestId||ledger.nonceDigest!==c.nonceDigest||
      ledger.claimsSha256!==hash(canonicalPrepareOnlyClaims(c))||ledger.state!=='issued'||
      ledger.activeGrantCount!==1||ledger.consumedCount!==0||ledger.relockVerified!==true||ledger.roleScopeVerified!==true||
      ledger.connectionLimit!==1||!pos(ledger.roleExpiresAtMs)||ledger.roleExpiresAtMs<=now||ledger.roleExpiresAtMs>c.expiresAtMs)return deny('LEDGER_OR_RELOCK_NOT_VERIFIED');
   return Object.freeze({matched:true,reason:'SIGNED_PREPARE_ONLY_EVIDENCE_MATCH_NO_LIVE_AUTHORITY',leaseGranted:false,prepared:false,dispatchPermitted:false,operatorApprovalGranted:false,readOnly:true});
  }catch{return deny('INVALID_EVIDENCE');}
 };
}
