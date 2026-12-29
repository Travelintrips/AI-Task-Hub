import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {createPrepareOnlyEvidenceProjector,createPrepareOnlyVerifier,canonicalPrepareOnlyClaims,signingBytes} from './contract.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const owner=generateKeyPairSync('ed25519'),issuer=generateKeyPairSync('ed25519');
const pub=k=>k.publicKey.export({type:'spki',format:'pem'});
const pin=k=>createHash('sha256').update(k.publicKey.export({type:'spki',format:'der'})).digest('hex');
const cfg={ownerPublicKeyPem:pub(owner),ownerFingerprint:pin(owner),issuerPublicKeyPem:pub(issuer),issuerFingerprint:pin(issuer)};
const check=createPrepareOnlyVerifier(cfg);
const now=1800000000000;
function fixture(taskId=200,changes={}){
 const instruction='Synthetic DEV prepare-only instruction for task '+taskId;
 const claims={v:1,environment:'DEV',project:'xssrfshdrtdfupgqwfdw',purpose:'prepare-only',companyId:'default',taskId,picId:5,picAuditId:3000+taskId,instructionSha256:hash(instruction),ownerSubject:'fixture-owner',requestId:randomUUID(),grantId:randomUUID(),nonceDigest:hash(randomUUID()),issuedAtMs:now-1000,expiresAtMs:now+90000,...changes};
 const envelope={claims,ownerSignature:sign(null,signingBytes(claims,'owner'),owner.privateKey).toString('base64url'),issuerSignature:sign(null,signingBytes(claims,'issuer'),issuer.privateKey).toString('base64url')};
 const facts={companyId:'default',taskId,status:'new_inquiry',source:'manual',title:'Synthetic fixture',instruction,picId:5,picAuditId:3000+taskId,ownerSubject:'fixture-owner',picActive:true,freshGoogleSuperAdmin:true,existingExecutionCount:0,existingPreparationCount:0};
 const ledger={grantId:claims.grantId,requestId:claims.requestId,nonceDigest:claims.nonceDigest,claimsSha256:hash(canonicalPrepareOnlyClaims(claims)),state:'issued',activeGrantCount:1,consumedCount:0,relockVerified:true,roleScopeVerified:true,connectionLimit:1,roleExpiresAtMs:now+60000};
 return {envelope,facts,ledger};
}
function verifyFixture(f,fn=check){const r=fn(f.envelope,f.facts,f.ledger,now);assert.equal(r.leaseGranted,false);assert.equal(r.prepared,false);assert.equal(r.dispatchPermitted,false);assert.equal(r.operatorApprovalGranted,false);return r;}
for(const id of [200,201,9999])test('reusable exact signed scope for distinct task '+id,()=>assert.equal(verifyFixture(fixture(id)).matched,true));
for(const [name,change] of [['PROD',{environment:'PROD'}],['other project',{project:'foreign'}],['other tenant',{companyId:'other'}],['dispatch purpose',{purpose:'dispatch'}],['historical task',{taskId:139}],['expired',{expiresAtMs:now-1}],['long TTL',{expiresAtMs:now+200000}],['future issuance',{issuedAtMs:now+1}]]){
 test(name+' denied even if signed',()=>assert.equal(verifyFixture(fixture(200,change)).matched,false));
}
for(const [name,change] of [['different task',{taskId:201}],['different PIC',{picId:6}],['stale audit',{picAuditId:1}],['changed instruction',{instruction:'Changed synthetic instruction'}],['inactive PIC',{picActive:false}],['no fresh auth',{freshGoogleSuperAdmin:false}],['existing execution',{existingExecutionCount:1}],['existing preparation',{existingPreparationCount:1}],['wrong owner',{ownerSubject:'other-owner'}],['changed status',{status:'assigned'}]]){
 test(name+' denied',()=>{const f=fixture();Object.assign(f.facts,change);assert.equal(verifyFixture(f).matched,false);});
}
for(const [name,change] of [['replay',{consumedCount:1}],['concurrent grant',{activeGrantCount:2}],['revoked',{state:'revoked'}],['no relock',{relockVerified:false}],['wrong grant',{grantId:randomUUID()}],['nonce drift',{nonceDigest:hash('wrong')}],['wrong hash',{claimsSha256:hash('wrong')}],['unscoped role',{roleScopeVerified:false}],['connection drift',{connectionLimit:2}],['expired role',{roleExpiresAtMs:now-1}],['role longer than grant',{roleExpiresAtMs:now+100000}]]){
 test(name+' denied',()=>{const f=fixture();Object.assign(f.ledger,change);assert.equal(verifyFixture(f).matched,false);});
}
test('signature copied across signer roles denied',()=>{const f=fixture();f.envelope.issuerSignature=f.envelope.ownerSignature;assert.equal(verifyFixture(f).matched,false);});
test('tampered claim denied',()=>{const f=fixture();f.envelope.claims.taskId=201;assert.equal(verifyFixture(f).matched,false);});
test('caller key rejected',()=>{const f=fixture();f.envelope.publicKey=pub(owner);assert.equal(verifyFixture(f).matched,false);});
test('same signer key forbidden',()=>assert.equal(verifyFixture(fixture(),createPrepareOnlyVerifier({...cfg,issuerPublicKeyPem:pub(owner),issuerFingerprint:pin(owner)})).matched,false));
test('wrong pin forbidden',()=>assert.equal(verifyFixture(fixture(),createPrepareOnlyVerifier({...cfg,issuerFingerprint:hash('wrong')})).matched,false));


const project=createPrepareOnlyEvidenceProjector(cfg);
test('projection binds exact signed data and binary signature fingerprints, not a grant',()=>{
 const f=fixture();
 const r=project(f.envelope,f.facts,now),c=f.envelope.claims;
 assert.equal(r.matched,true);
 assert.equal(r.issued,false);
 assert.equal(r.leaseGranted,false);
 assert.equal(r.prepared,false);
 assert.equal(r.dispatchPermitted,false);
 assert.equal(r.operatorApprovalGranted,false);
 assert.deepEqual(r.evidenceRow,{
  grant_id:c.grantId,request_id:c.requestId,nonce_digest:c.nonceDigest,
  claims_sha256:hash(canonicalPrepareOnlyClaims(c)),
  owner_signature_sha256:hash(Buffer.from(f.envelope.ownerSignature,'base64url')),
  issuer_signature_sha256:hash(Buffer.from(f.envelope.issuerSignature,'base64url')),
  project_ref:c.project,purpose:c.purpose,company_id:c.companyId,task_id:c.taskId,
  pic_id:c.picId,pic_audit_id:c.picAuditId,instruction_sha256:c.instructionSha256,owner_subject:c.ownerSubject,
  issued_at:new Date(c.issuedAtMs).toISOString(),expires_at:new Date(c.expiresAtMs).toISOString(),
 });
 assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.evidenceRow));
 assert.equal('state' in r.evidenceRow,false);
 assert.equal('closed_at' in r.evidenceRow,false);
});
test('projector denies tamper, wrong signer, stale facts, expired window and wrong scope',()=>{
 for (const mutate of [
  f=>{f.envelope.claims.taskId=201;},
  f=>{f.envelope.issuerSignature=f.envelope.ownerSignature;},
  f=>{f.facts.picAuditId=1;},
  f=>{f.facts.freshGoogleSuperAdmin=false;},
  f=>{f.facts.existingPreparationCount=1;},
 ]) {
  const f=fixture();mutate(f);
  const r=project(f.envelope,f.facts,now);
  assert.equal(r.matched,false);assert.equal('evidenceRow' in r,false);
 }
 for (const f of [fixture(200,{expiresAtMs:now-1}),fixture(200,{environment:'PROD'})]){
  const r=project(f.envelope,f.facts,now);
  assert.equal(r.matched,false);assert.equal('evidenceRow' in r,false);
 }
});
test('projector refuses SQL int overflow and same signer pin',()=>{
 const f=fixture(2147483648);
 const r=project(f.envelope,f.facts,now);
 assert.equal(r.reason,'LEDGER_COLUMN_SCOPE_INVALID');
 assert.equal('evidenceRow' in r,false);
 const r2=createPrepareOnlyEvidenceProjector({...cfg,issuerPublicKeyPem:pub(owner),issuerFingerprint:pin(owner)})(f.envelope,f.facts,now);
 assert.equal(r2.matched,false);assert.equal('evidenceRow' in r2,false);
});
test('signed non-string nonce and UUID fields never project via regex coercion',()=>{
 for (const name of ['nonceDigest','grantId','requestId']) {
  const f=fixture();
  const g=fixture(200,{[name]:[f.envelope.claims[name]]});
  assert.equal(project(g.envelope,g.facts,now).matched,false);
  assert.equal(verifyFixture(g).matched,false);
 }
});
