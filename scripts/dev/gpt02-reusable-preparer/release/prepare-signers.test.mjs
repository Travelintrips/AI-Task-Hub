import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {canonicalPrepareOnlyClaims,createPrepareOnlyEvidenceProjector,signingBytes} from '../contract.mjs';
import {createPrepareOnlyOwnerSigner,createPrepareOnlyIssuerSigner} from './prepare-signers.mjs';
const h=x=>createHash('sha256').update(x).digest('hex'),now=1800000000000;
const owner=generateKeyPairSync('ed25519'),issuer=generateKeyPairSync('ed25519');
const pem=k=>k.publicKey.export({type:'spki',format:'pem'}),pin=k=>h(k.publicKey.export({type:'spki',format:'der'}));
const config={ownerPublicKeyPem:pem(owner),ownerFingerprint:pin(owner),issuerPublicKeyPem:pem(issuer),issuerFingerprint:pin(issuer)};
function fixture(taskId=200){
 const instruction='Synthetic prepare-only task '+taskId;
 const claims={v:1,environment:'DEV',project:'xssrfshdrtdfupgqwfdw',purpose:'prepare-only',companyId:'default',taskId,picId:5,picAuditId:3000+taskId,instructionSha256:h(instruction),ownerSubject:'fixture-owner',requestId:randomUUID(),grantId:randomUUID(),nonceDigest:h(randomUUID()),issuedAtMs:now-1000,expiresAtMs:now+60000};
 const facts={companyId:'default',taskId,status:'new_inquiry',source:'manual',title:'Synthetic task',instruction,picId:5,picAuditId:3000+taskId,ownerSubject:'fixture-owner',picActive:true,freshGoogleSuperAdmin:true,existingExecutionCount:0,existingPreparationCount:0};
 const decision={decisionId:randomUUID(),decision:'APPROVE_PREPARE_ONLY',environment:'DEV',companyId:'default',taskId,ownerSubject:'fixture-owner',claimsSha256:h(canonicalPrepareOnlyClaims(claims)),roleAtDecision:'super_admin',authMethod:'supabase_google_identity',googleVerifiedAtMs:now-2000,decidedAtMs:now-500,expiresAtMs:claims.expiresAtMs};
 return {claims,facts,decision};
}
function setup(f=fixture(),opts={}){
 let owners=0,issuers=0,ownerReads=0,issuerReads=0;
 const o=createPrepareOnlyOwnerSigner({ownerPublicKeyPem:config.ownerPublicKeyPem,ownerFingerprint:config.ownerFingerprint,clock:()=>now,
 readDecision:async q=>{ownerReads++;assert.equal(typeof q.requestId,'string');return opts.ownerDecision?.(f,ownerReads)??f.decision},
 readFacts:async()=>opts.ownerFacts??f.facts,
 signWithCustody:async b=>{owners++;return sign(null,b,opts.wrongOwner?issuer.privateKey:owner.privateKey).toString('base64url')}});
 const i=createPrepareOnlyIssuerSigner({config,clock:()=>now,
 readDecision:async()=>{issuerReads++;return opts.issuerDecision?.(f,issuerReads)??f.decision},
 readFacts:async()=>opts.issuerFacts??f.facts,
 signWithCustody:async b=>{issuers++;return sign(null,b,opts.wrongIssuer?owner.privateKey:issuer.privateKey).toString('base64url')}});
 return {o,i,f,counts:()=>({owners,issuers,ownerReads,issuerReads})};
}
test('two distinct prepare-only signers produce exact existing projector envelope across tasks',async()=>{
 for(const task of [200,201]){
  const {o,i,f,counts}=setup(fixture(task));const a=await o(f.claims),b=await i(a);
  const p=createPrepareOnlyEvidenceProjector(config)(b,f.facts,now);
  assert.equal(p.matched,true);assert.equal(p.issued,false);assert.equal(p.dispatchPermitted,false);
  assert.equal(p.evidenceRow.task_id,task);assert.deepEqual(counts(),{owners:1,issuers:1,ownerReads:2,issuerReads:2});
  assert.ok(Object.isFrozen(b)&&Object.isFrozen(b.claims));
 }
});
test('wrong domain, altered request and expired grant fail before signing',async()=>{
 for(const change of [{purpose:'dispatch'},{environment:'PROD'},{taskId:139},{requestId:randomUUID()},{expiresAtMs:now-1}]){
  const {o,f,counts}=setup();await assert.rejects(o({...f.claims,...change}),/PREP_SIGNER/);assert.equal(counts().owners,0);
 }
});
test('signed Google proof is not inferred from role or old session',async()=>{
 for(const change of [{authMethod:'email_only'},{googleVerifiedAtMs:now-600001},{roleAtDecision:'admin'},{decision:'REVOKED'},{claimsSha256:h('other')} ]){
  const f=fixture();Object.assign(f.decision,change);const {o,counts}=setup(f);
  await assert.rejects(o(f.claims),/OWNER_DECISION_DENIED/);assert.equal(counts().owners,0);
 }
});
test('issuer independently denies stale PIC or existing execution',async()=>{
 for(const change of [{picAuditId:1},{existingExecutionCount:1},{existingPreparationCount:1},{freshGoogleSuperAdmin:false}]){
  const f=fixture();const {o,i,counts}=setup(f,{issuerFacts:{...f.facts,...change}});
  await assert.rejects(i(await o(f.claims)),/PERSISTED_FACTS_DENIED/);assert.equal(counts().issuers,0);
 }
});
test('issuer cannot countersign owner signature or forged owner signature for different claims',async()=>{
 const {o,i,f,counts}=setup();const a=await o(f.claims);
 await assert.rejects(i({...a,claims:{...a.claims,nonceDigest:h('tampered')}}),/OWNER_SIGNATURE_DENIED/);
 const wrong=sign(null,signingBytes(f.claims,'issuer'),owner.privateKey).toString('base64url');
 await assert.rejects(i({...a,ownerSignature:wrong}),/OWNER_SIGNATURE_DENIED/);assert.equal(counts().issuers,0);
});
test('revocation during either custody operation prevents returned envelope',async()=>{
 const a=setup(fixture(),{ownerDecision:(f,n)=>n===1?f.decision:{...f.decision,decision:'REVOKED'}});
 await assert.rejects(a.o(a.f.claims),/OWNER_DECISION_DENIED/);
 const b=setup(fixture(),{issuerDecision:(f,n)=>n===1?f.decision:{...f.decision,decision:'REVOKED'}});
 await assert.rejects(b.i(await b.o(b.f.claims)),/OWNER_DECISION_DENIED/);
});
test('wrong custody keys and coincident pins rejected',async()=>{
 const a=setup(fixture(),{wrongOwner:true});await assert.rejects(a.o(a.f.claims),/OWNER_CUSTODY_MISMATCH/);
 const b=setup(fixture(),{wrongIssuer:true});await assert.rejects(b.i(await b.o(b.f.claims)),/ISSUER_CUSTODY_MISMATCH/);
 assert.throws(()=>createPrepareOnlyIssuerSigner({config:{...config,issuerFingerprint:config.ownerFingerprint},readDecision:()=>{},readFacts:()=>{},signWithCustody:()=>{}}),/DISTINCT_PINS/);
});
