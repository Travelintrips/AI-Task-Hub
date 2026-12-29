import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {signingBytes} from '../contract.mjs';
import {createIsolatedPrepareIssuer} from './issuer-transaction.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex'),now=1800000000000;
const owner=generateKeyPairSync('ed25519'),issuer=generateKeyPairSync('ed25519');
const cfg={ownerPublicKeyPem:owner.publicKey.export({type:'spki',format:'pem'}),ownerFingerprint:hash(owner.publicKey.export({type:'spki',format:'der'})),issuerPublicKeyPem:issuer.publicKey.export({type:'spki',format:'pem'}),issuerFingerprint:hash(issuer.publicKey.export({type:'spki',format:'der'}))};
function fixture(){
 const instruction='Synthetic task preparation only',claims={v:1,environment:'DEV',project:'xssrfshdrtdfupgqwfdw',purpose:'prepare-only',companyId:'default',taskId:200,picId:5,picAuditId:3200,instructionSha256:hash(instruction),ownerSubject:'fixture-owner',requestId:randomUUID(),grantId:randomUUID(),nonceDigest:hash(randomUUID()),issuedAtMs:now-1000,expiresAtMs:now+60000};
 return {envelope:{claims,ownerSignature:sign(null,signingBytes(claims,'owner'),owner.privateKey).toString('base64url'),issuerSignature:sign(null,signingBytes(claims,'issuer'),issuer.privateKey).toString('base64url')},facts:{companyId:'default',taskId:200,status:'new_inquiry',source:'manual',title:'Synthetic',instruction,picId:5,picAuditId:3200,ownerSubject:'fixture-owner',picActive:true,existingExecutionCount:0,existingPreparationCount:0}};
}
function setup(opts={}){
 const f=fixture(),calls=[];
 const client={query:async(q,p)=>{
  calls.push(q);
  if(q.startsWith('SELECT current_database'))return {rows:[{database:opts.db??'gpt02_core_preparation_isolated',session_role:'dev_gpt02_prepare_issuer',current_role:'dev_gpt02_prepare_issuer',isolation:'serializable'}]};
  if(q.includes('prepare_issuer_facts'))return {rows:[{facts:{...f.facts,...opts.facts}}]};
  if(q.includes('issue_prepare_evidence')){const r=JSON.parse(p[0]);assert.equal(r.grant_id,f.envelope.claims.grantId);assert.equal('state' in r,false);return {rows:[{grant_id:opts.badId?'wrong':r.grant_id}]};}
  if(q==='COMMIT'&&opts.commitUnknown)throw Error('connection loss');
  return {rows:[],command:q==='COMMIT'?'COMMIT':undefined};
 },release:()=>{calls.push('released')}};
 const issue=createIsolatedPrepareIssuer({config:cfg,clock:()=>now,verifyOperator:async()=>opts.proof??{subject:'fixture-owner',verified:true,expiresAtMs:now+60000},connect:async()=>client});
 return {f,calls,issue};
}
test('transaction verifies facts, signature then persists and commits only fixture',async()=>{
 const {f,calls,issue}=setup();const r=await issue(f.envelope);
 assert.equal(r.isolatedEvidenceCommitted,true);assert.equal(r.dispatchPermitted,false);assert.equal(r.finalAckVerified,false);
 assert.equal(calls[0],'BEGIN ISOLATION LEVEL SERIALIZABLE');assert.equal(calls.at(-2),'COMMIT');assert.equal(calls.at(-1),'released');
});
test('wrong operator never starts transaction',async()=>{
 const {f,calls,issue}=setup({proof:{subject:'other',verified:true,expiresAtMs:now+1000}});
 await assert.rejects(issue(f.envelope),/FRESH_OPERATOR_REQUIRED/);assert.equal(calls.length,0);
});
for(const [name,opts,reason] of [['hosted db',{db:'postgres'},'FIXTURE_IDENTITY_REQUIRED'],['fake freshness',{facts:{freshGoogleSuperAdmin:true}},'UNTRUSTED_FRESHNESS'],['stale audit',{facts:{picAuditId:1}},'SIGNATURE_OR_FACTS_DENIED'],['bad commit receipt',{badId:true},'COMMIT_GUARD_DENIED']]){
 test(name+' fails closed with no commit',async()=>{const {f,calls,issue}=setup(opts);await assert.rejects(issue(f.envelope),new RegExp(reason));assert.ok(calls.includes('ROLLBACK'));assert.ok(!calls.includes('COMMIT'));});
}
test('tampered signature cannot write',async()=>{const {f,calls,issue}=setup();f.envelope.ownerSignature=f.envelope.issuerSignature;await assert.rejects(issue(f.envelope),/SIGNATURE_OR_FACTS_DENIED/);assert.ok(!calls.some(c=>c.includes('issue_prepare_evidence')));});
test('unknown commit outcome does not retry or claim PASS',async()=>{const {f,calls,issue}=setup({commitUnknown:true});await assert.rejects(issue(f.envelope),/COMMIT_UNKNOWN_NO_RETRY/);assert.equal(calls.filter(c=>c==='COMMIT').length,1);assert.ok(!calls.includes('ROLLBACK'));});
