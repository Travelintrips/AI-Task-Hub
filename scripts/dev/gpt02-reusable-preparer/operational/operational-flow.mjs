// Operational composition. Must remain default-off; no fixture DB adapter is reused.
import {createHash,createPrivateKey,createPublicKey,randomUUID,sign} from 'node:crypto';
import {hasRecentVerifiedGpt02DevGoogleOperator as googleGate} from '../../../../artifacts/api-server/src/lib/gpt02-google-auth-gate.mjs';
import {createOperationalPort,createOperationalCredentials,readProtectedCredential} from './role-port.mjs';
import {buildX509TokenProvider,buildKmsSignWithCustody} from './kms-custody.mjs';
import {createWriterRpcPort} from './rpc-client.mjs';
import {canonicalPrepareOnlyClaims,createPrepareOnlyEvidenceProjector} from '../contract.mjs';
import {createPrepareOnlyOwnerSigner,createPrepareOnlyIssuerSigner} from '../release/prepare-signers.mjs';
const h=x=>createHash('sha256').update(x).digest('hex');
const deny=code=>{throw Error('PREP_DECISION_'+code)};
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const integer=x=>Number.isSafeInteger(x)&&x>0&&x<=2147483647;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const subject=x=>typeof x==='string'&&/^[-A-Za-z0-9_.:@]{1,180}$/.test(x);
function claimsScope(input,now){
 const canonical=canonicalPrepareOnlyClaims(input), c=JSON.parse(canonical);
 if(c.v!==1||c.environment!=='DEV'||c.project!=='xssrfshdrtdfupgqwfdw'||c.purpose!=='prepare-only'||c.companyId!=='default'||!integer(c.taskId)||c.taskId<=139||!integer(c.picId)||!integer(c.picAuditId)||!hex(c.instructionSha256)||!subject(c.ownerSubject)||!uuid(c.requestId)||!uuid(c.grantId)||c.requestId===c.grantId||!hex(c.nonceDigest)||!Number.isSafeInteger(now)||!Number.isSafeInteger(c.issuedAtMs)||!Number.isSafeInteger(c.expiresAtMs)||c.issuedAtMs>now||c.expiresAtMs<=now||c.expiresAtMs-c.issuedAtMs>180000)deny('CLAIMS_SCOPE');
 return {c,canonical};
}
// authenticate() must retrieve the actual verified server request context (not
// JSON fields); googleGate is the existing Hub Google identity gate. Explicit
// intent, same origin and exact digest are checked before any write.
export function buildDecisionWriter({port,authenticate,clock=Date.now}){
 if([port,authenticate,clock].some(x=>typeof x!=='function'))deny('TRUST_PORT_REQUIRED');
 return async function decide(input){
  if(!exact(input,['action','claims','confirmedClaimsSha256'])||!['APPROVE_PREPARE_ONLY','REVOKE_PREPARE_ONLY'].includes(input.action))deny('EXPLICIT_INTENT');
  const now=clock(),{c,canonical}=claimsScope(input.claims,now),digest=h(canonical);
  if(input.confirmedClaimsSha256!==digest)deny('CONFIRMATION_DIGEST');
  const auth=await authenticate();
  if(!exact(auth,['user','env','sameOrigin','explicitIntent'])||auth.sameOrigin!==true||auth.explicitIntent!==input.action||!googleGate(auth.user,auth.env,now)||String(auth.user.id)!==c.ownerSubject||auth.user.authVerifiedAt>now)deny('FRESH_GOOGLE_OWNER');
  const id=randomUUID();
  return port(async call=>{
   if(!googleGate(auth.user,auth.env,clock())||clock()>=c.expiresAtMs)deny('EXPIRED');
   const r=await call('record',[canonical,input.action,id,auth.user.authVerifiedAt,digest]);
   if(r.id!==id)deny('WRITE_RECEIPT');
   return Object.freeze({decisionId:id,claimsSha256:digest,decisionRecorded:true,grantIssued:false,dispatchPermitted:false,finalAckVerified:false});
  });
 };
}
function lookupArgs(q){
 if(!exact(q,['companyId','taskId','ownerSubject','requestId','grantId','claimsSha256'])||q.companyId!=='default'||!integer(q.taskId)||q.taskId<=139||!subject(q.ownerSubject)||!uuid(q.requestId)||!uuid(q.grantId)||q.requestId===q.grantId||!hex(q.claimsSha256))deny('LOOKUP_SCOPE');
 return [q.taskId,q.ownerSubject,q.requestId,q.grantId,q.claimsSha256];
}
// Never expose a raw sign(bytes) API; the two signer factories each load only
// their own key in a separate process. The internal composer accepts material,
// checks pin, and keeps raw signing capability inside the guarded closure.
export function buildCustodySigner({kind,config,port,privateKeyPem,clock=Date.now}){
 if(!['owner','issuer'].includes(kind)||typeof port!=='function'||typeof clock!=='function'||config?.ownerFingerprint===config?.issuerFingerprint)deny('CUSTODY_SCOPE');
 const k=createPrivateKey(privateKeyPem),pub=createPublicKey(k);
 if(k.asymmetricKeyType!=='ed25519'||h(pub.export({type:'spki',format:'der'}))!==config[kind+'Fingerprint'])deny('CUSTODY_PIN');
 return buildGuardedSigner({kind,config,port,signWithCustody:async bytes=>sign(null,bytes,k).toString('base64url'),clock});
}
export function buildGuardedSigner({kind,config,port,signWithCustody,clock=Date.now}){
 if(!['owner','issuer'].includes(kind)||typeof port!=='function'||typeof clock!=='function'||typeof signWithCustody!=='function'||config?.ownerFingerprint===config?.issuerFingerprint)deny('CUSTODY_SCOPE');
 const read=async(q,column)=>port(async call=>{
  const s=(await call('read',lookupArgs(q))).snapshot;
  if(!exact(s,['decision','facts']))deny('READBACK_DENIED');
  return s[column];
 });
 const shared={readDecision:q=>read(q,'decision'),readFacts:q=>read(q,'facts'),signWithCustody,clock};
 return kind==='owner'?createPrepareOnlyOwnerSigner({ownerPublicKeyPem:config.ownerPublicKeyPem,ownerFingerprint:config.ownerFingerprint,...shared}):createPrepareOnlyIssuerSigner({config,...shared});
}

// The only server entry point binds the existing authenticated request context.
// Claims or HTTP payload cannot supply user, environment, session proof or port.
export function createRequestDecisionWriter(req,companyId){
 const port=createWriterRpcPort();
 return buildDecisionWriter({port,authenticate:async()=>({
  user:req.user,env:process.env,
  sameOrigin:companyId==='default'&&req.get('origin')==='https://dev-ai-task.cstlogistic.co.id'&&req.get('host')==='dev-ai-task.cstlogistic.co.id',
  explicitIntent:req.get('x-gpt02-intent'),
 })});
}
export async function createServiceSigner(kind){
 if(!['owner','issuer'].includes(kind))deny('SIGNER_KIND');
 const credentials=createOperationalCredentials(kind);
 const port=createOperationalPort(kind,credentials);
 const config=await credentials.signerPins();
 const mode=process.env.GPT02_PREPARE_CUSTODY_MODE;
 if(mode==='cloud-kms'){
  if(process.env.GPT02_PREPARE_CREDENTIAL_MODE==='secret-manager')deny('CUSTODY_MODE');
  const kms=JSON.parse(readProtectedCredential(kind,'kms-custody.json',4096));
  const accessToken=buildX509TokenProvider({kind,config:kms,certificatePem:readProtectedCredential(kind,'wif-client.pem',32768),clientKeyPem:readProtectedCredential(kind,'wif-client-key.pem',8192)});
  const signWithCustody=buildKmsSignWithCustody({kind,config:kms,publicKeyPem:config[kind+'PublicKeyPem'],fingerprint:config[kind+'Fingerprint'],accessToken});
  return buildGuardedSigner({kind,config,port,signWithCustody});
 }
 if(mode!==undefined&&mode!=='local-pem')deny('CUSTODY_MODE');
 return buildCustodySigner({kind,config,port,privateKeyPem:await credentials.signingKey()});
}
// The grant transaction has no signing key. The persisted active decision
// trigger enforces freshness and revocation atomically in the issuer session.
// The caller must present both actual signatures; no caller-supplied facts.
export function buildGrantIssuer({port,config,clock=Date.now}){
 const project=createPrepareOnlyEvidenceProjector(config);
 return async envelope=>{
  const {c}=claimsScope(envelope?.claims,clock());
  return port(async call=>{
   const {facts}=await call('facts',[c.taskId,c.ownerSubject]);
   if(!facts||Object.hasOwn(facts,'freshGoogleSuperAdmin'))deny('ISSUER_FACTS');
   // The pinned atomic SQL trigger is mandatory in the role port; it checks
   // exact active decision, Google proof freshness, digest and expiry.
   const projected=project(envelope,{...facts,freshGoogleSuperAdmin:true},clock());
   if(!projected.matched||!projected.evidenceRow)deny('SIGNATURE_OR_FACTS');
   const row=projected.evidenceRow;
   const r=await call('issue',[JSON.stringify(row)]);
   if(r.grant_id!==row.grant_id||clock()>=c.expiresAtMs)deny('ISSUE_RECEIPT');
   return Object.freeze({grantIssued:true,grantId:r.grant_id,claimsSha256:row.claims_sha256,prepared:false,dispatchPermitted:false,finalAckVerified:false});
  });
 };
}
export async function createServiceGrantIssuer(){
 const credentials=createOperationalCredentials('grant');
 const port=createOperationalPort('grant',credentials);
 return buildGrantIssuer({port,config:await credentials.signerPins()});
}
