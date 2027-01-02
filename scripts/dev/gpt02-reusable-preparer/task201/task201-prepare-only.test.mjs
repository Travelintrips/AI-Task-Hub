import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {canonicalPrepareOnlyClaims,signingBytes} from '../contract.mjs';
import {createTask201PrepareOnlyCandidate,TASK201_SCOPE} from './task201-prepare-only.mjs';

const now=1800000000000, hash=v=>createHash('sha256').update(v).digest('hex');
const owner=generateKeyPairSync('ed25519'),issuer=generateKeyPairSync('ed25519');
const pem=k=>k.publicKey.export({format:'pem',type:'spki'});
const pin=k=>hash(k.publicKey.export({format:'der',type:'spki'}));
const config={ownerPublicKeyPem:pem(owner),ownerFingerprint:pin(owner),
 issuerPublicKeyPem:pem(issuer),issuerFingerprint:pin(issuer)};
const candidate=createTask201PrepareOnlyCandidate(config);
function fixture(taskId=201,overrides={}){
 const instruction='Synthetic Sport Center task preparation evidence only';
 const c={v:1,environment:'DEV',project:'xssrfshdrtdfupgqwfdw',purpose:'prepare-only',companyId:'default',
  taskId,picId:5,picAuditId:15001,instructionSha256:hash(instruction),ownerSubject:'fixture-owner',
  requestId:randomUUID(),grantId:randomUUID(),nonceDigest:hash(randomUUID()),issuedAtMs:now-1000,
  expiresAtMs:now+60000,...overrides};
 const envelope={claims:c,ownerSignature:sign(null,signingBytes(c,'owner'),owner.privateKey).toString('base64url'),
  issuerSignature:sign(null,signingBytes(c,'issuer'),issuer.privateKey).toString('base64url')};
 const facts={companyId:'default',taskId,status:'new_inquiry',source:'manual',
  title:'Synthetic SC201',instruction,picId:5,picAuditId:15001,ownerSubject:'fixture-owner',
  picActive:true,freshGoogleSuperAdmin:true,existingExecutionCount:0,existingPreparationCount:0};
 const ledger={grantId:c.grantId,requestId:c.requestId,nonceDigest:c.nonceDigest,
  claimsSha256:hash(canonicalPrepareOnlyClaims(c)),state:'issued',activeGrantCount:1,consumedCount:0,
  relockVerified:true,roleScopeVerified:true,connectionLimit:1,roleExpiresAtMs:now+30000};
 return {envelope,facts,ledger};
}
function powerless(r){
 for(const k of ['issued','leaseGranted','prepared','dispatchPermitted','operatorApprovalGranted','finalAckVerified','runtimeAuthorityVerified','targetBindingVerified'])
  assert.equal(r[k],false,k);
 assert.equal(r.readOnly,true);
 assert.ok(Object.isFrozen(r));
}
function denied(r,reason){
 assert.equal(r.matched,false);
 if(reason)assert.equal(r.reason,reason);
 assert.equal(r.evidenceRow,undefined);
 powerless(r);
}
test('201 valid dual-signed synthetic projection is evidence only; no authority',()=>{
 const f=fixture(),p=candidate.project(TASK201_SCOPE,f.envelope,f.facts,now);
 assert.equal(p.matched,true);assert.equal(p.evidenceRow.task_id,201);powerless(p);
 assert.ok(Object.isFrozen(p.evidenceRow));
 const r=candidate.inspect(TASK201_SCOPE,f.envelope,f.facts,f.ledger,now);
 assert.equal(r.matched,true);powerless(r);
});
test('validly signed 200, 202, 190 and other tasks are denied in both entries',()=>{
 for(const taskId of [190,200,202,207]){
  const f=fixture(taskId);
  denied(candidate.project(TASK201_SCOPE,f.envelope,f.facts,now),'TASK201_SCOPE_DENIED');
  denied(candidate.inspect(TASK201_SCOPE,f.envelope,f.facts,f.ledger,now),'TASK201_SCOPE_DENIED');
 }
});
test('different target project, reference, environment or extra field denied',()=>{
 const f=fixture();
 for(const altered of [
  {...TASK201_SCOPE,jobReference:'other'},{...TASK201_SCOPE,environment:'PROD'},
  {...TASK201_SCOPE,repository:'Travelintrips/Core-AI-Foundation'},
  {...TASK201_SCOPE,companyId:'other'},{...TASK201_SCOPE,purpose:'dispatch'},
  {...TASK201_SCOPE,taskId:200},{...TASK201_SCOPE,allowDispatch:true},null,
 ])denied(candidate.project(altered,f.envelope,f.facts,now),'TASK201_SCOPE_DENIED');
});
test('cross-task persisted facts, wrong PIC, instruction, status and preparation are denied',()=>{
 const f=fixture();
 for(const change of [{taskId:202},{picId:6},{picAuditId:15002},{instruction:'Different synthetic instruction'},
  {status:'complete'},{existingPreparationCount:1},{existingExecutionCount:1},{freshGoogleSuperAdmin:false}]){
  denied(candidate.project(TASK201_SCOPE,f.envelope,{...f.facts,...change},now));
 }
});
test('signature substitution, expired grant and non-distinct pins are denied',()=>{
 const f=fixture();
 denied(candidate.project(TASK201_SCOPE,{...f.envelope,ownerSignature:f.envelope.issuerSignature},f.facts,now));
 denied(candidate.project(TASK201_SCOPE,f.envelope,f.facts,now+60001));
 const bad=createTask201PrepareOnlyCandidate({...config,issuerFingerprint:config.ownerFingerprint,issuerPublicKeyPem:config.ownerPublicKeyPem});
 denied(bad.project(TASK201_SCOPE,f.envelope,f.facts,now));
});
test('wrong ledger, used nonce, duplicate grant, relock or lease fail closed',()=>{
 const f=fixture();
 for(const change of [{grantId:randomUUID()},{state:'consumed'},{consumedCount:1},{activeGrantCount:2},
  {relockVerified:false},{roleScopeVerified:false},{connectionLimit:2},
  {roleExpiresAtMs:now-1},{roleExpiresAtMs:now+60001},{claimsSha256:hash('different')}])
  denied(candidate.inspect(TASK201_SCOPE,f.envelope,f.facts,{...f.ledger,...change},now));
});
test('malformed inputs fail closed in both entries',()=>{
 for(const x of [null,undefined,{},[],42]) {
  denied(candidate.project(TASK201_SCOPE,x,x,now));
  denied(candidate.inspect(TASK201_SCOPE,x,x,x,now));
 }
});
