// Source-only composition: trusted authenticated server context and independent
// DB ports must be supplied by the reviewed release, never a request payload.
import {createHash,createPrivateKey,createPublicKey,randomUUID,sign} from 'node:crypto';
import {hasRecentVerifiedGpt02DevGoogleOperator as googleGate} from '../../../../artifacts/api-server/src/lib/gpt02-google-auth-gate.mjs';
import {canonicalPrepareOnlyClaims} from '../contract.mjs';
import {createPrepareOnlyOwnerSigner,createPrepareOnlyIssuerSigner} from '../release/prepare-signers.mjs';
const h=x=>createHash('sha256').update(x).digest('hex');
const deny=code=>{throw Error('PREP_DECISION_'+code)};
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const integer=x=>Number.isSafeInteger(x)&&x>0&&x<=2147483647;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const subject=x=>typeof x==='string'&&/^[-A-Za-z0-9_.:@]{1,180}$/.test(x);
const roles={writer:'dev_gpt02_decision_writer',owner:'dev_gpt02_decision_owner_reader',issuer:'dev_gpt02_decision_issuer_reader'};
function claimsScope(input,now){
 const canonical=canonicalPrepareOnlyClaims(input), c=JSON.parse(canonical);
 if(c.v!==1||c.environment!=='DEV'||c.project!=='xssrfshdrtdfupgqwfdw'||c.purpose!=='prepare-only'||c.companyId!=='default'||!integer(c.taskId)||c.taskId<=139||!integer(c.picId)||!integer(c.picAuditId)||!hex(c.instructionSha256)||!subject(c.ownerSubject)||!uuid(c.requestId)||!uuid(c.grantId)||c.requestId===c.grantId||!hex(c.nonceDigest)||!Number.isSafeInteger(now)||!Number.isSafeInteger(c.issuedAtMs)||!Number.isSafeInteger(c.expiresAtMs)||c.issuedAtMs>now||c.expiresAtMs<=now||c.expiresAtMs-c.issuedAtMs>180000)deny('CLAIMS_SCOPE');
 return {c,canonical};
}
// No hosted connector. Each port checks actual session identity inside its
// transaction. A fixture adapter cannot be activated in CST-DEV.
async function transaction(connect,kind,op){
 const client=await connect();let begin=false,committing=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');begin=true;
  const r=await client.query("SELECT current_database() AS db,session_user AS session_role,current_user AS current_role,current_setting('transaction_isolation') AS isolation");
  const x=r.rows?.[0];if(r.rows?.length!==1||x?.db!=='gpt02_core_preparation_isolated'||x.session_role!==roles[kind]||x.current_role!==x.session_role||x.isolation!=='serializable')deny('FIXTURE_ROLE_IDENTITY');
  const value=await op(client);committing=true;
  const receipt=await client.query('COMMIT');if(receipt?.command!=='COMMIT')deny('COMMIT_UNKNOWN_NO_RETRY');
  return value;
 }catch(e){if(committing)deny('COMMIT_UNKNOWN_NO_RETRY');if(begin)try{await client.query('ROLLBACK')}catch{deny('ROLLBACK_UNKNOWN_NO_RETRY')}throw e;}
 finally{await client.release?.();}
}
// authenticate() must retrieve the actual verified server request context (not
// JSON fields); googleGate is the existing Hub Google identity gate. Explicit
// intent, same origin and exact digest are checked before any write.
export function createIsolatedDecisionWriter({connect,authenticate,clock=Date.now}){
 if([connect,authenticate,clock].some(x=>typeof x!=='function'))deny('TRUST_PORT_REQUIRED');
 return async function decide(input){
  if(!exact(input,['action','claims','confirmedClaimsSha256'])||!['APPROVE_PREPARE_ONLY','REVOKE_PREPARE_ONLY'].includes(input.action))deny('EXPLICIT_INTENT');
  const now=clock(),{c,canonical}=claimsScope(input.claims,now),digest=h(canonical);
  if(input.confirmedClaimsSha256!==digest)deny('CONFIRMATION_DIGEST');
  const auth=await authenticate();
  if(!exact(auth,['user','env','sameOrigin','explicitIntent'])||auth.sameOrigin!==true||auth.explicitIntent!==input.action||!googleGate(auth.user,auth.env,now)||String(auth.user.id)!==c.ownerSubject||auth.user.authVerifiedAt>now)deny('FRESH_GOOGLE_OWNER');
  const id=randomUUID();
  return transaction(connect,'writer',async client=>{
   if(!googleGate(auth.user,auth.env,clock())||clock()>=c.expiresAtMs)deny('EXPIRED');
   const r=await client.query('SELECT gpt02_stage.record_prepare_owner_decision($1,$2,$3,$4,$5) AS id',[canonical,input.action,id,auth.user.authVerifiedAt,digest]);
   if(r.rows?.length!==1||r.rows[0].id!==id)deny('WRITE_RECEIPT');
   return Object.freeze({decisionId:id,claimsSha256:digest,decisionRecorded:true,grantIssued:false,dispatchPermitted:false,finalAckVerified:false});
  });
 };
}
function lookupArgs(q){
 if(!exact(q,['companyId','taskId','ownerSubject','requestId','grantId','claimsSha256'])||q.companyId!=='default'||!integer(q.taskId)||q.taskId<=139||!subject(q.ownerSubject)||!uuid(q.requestId)||!uuid(q.grantId)||q.requestId===q.grantId||!hex(q.claimsSha256))deny('LOOKUP_SCOPE');
 return [q.taskId,q.ownerSubject,q.requestId,q.grantId,q.claimsSha256];
}
// Never expose a raw sign(bytes) API; the two signer factories each load only
// their own key in a separate process. This fixture accepts ephemeral material,
// checks pin, and keeps raw signing capability inside the guarded closure.
export function createIsolatedCustodySigner({kind,config,connect,privateKeyPem,clock=Date.now}){
 if(!['owner','issuer'].includes(kind)||typeof connect!=='function'||typeof clock!=='function'||config?.ownerFingerprint===config?.issuerFingerprint)deny('CUSTODY_SCOPE');
 const k=createPrivateKey(privateKeyPem),pub=createPublicKey(k);
 if(k.asymmetricKeyType!=='ed25519'||h(pub.export({type:'spki',format:'der'}))!==config[kind+'Fingerprint'])deny('CUSTODY_PIN');
 const read=async(q,column)=>transaction(connect,kind,async client=>{
  const r=await client.query('SELECT gpt02_stage.read_prepare_owner_decision($1,$2,$3,$4,$5) AS snapshot',lookupArgs(q));
  const s=r.rows?.[0]?.snapshot;
  if(r.rows?.length!==1||!exact(s,['decision','facts']))deny('READBACK_DENIED');
  return s[column];
 });
 const shared={readDecision:q=>read(q,'decision'),readFacts:q=>read(q,'facts'),signWithCustody:async bytes=>sign(null,bytes,k).toString('base64url'),clock};
 return kind==='owner'?createPrepareOnlyOwnerSigner({ownerPublicKeyPem:config.ownerPublicKeyPem,ownerFingerprint:config.ownerFingerprint,...shared}):createPrepareOnlyIssuerSigner({config,...shared});
}
