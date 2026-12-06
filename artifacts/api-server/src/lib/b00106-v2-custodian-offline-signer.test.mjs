import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {signB00106CustodianOffline} from './b00106-v2-custodian-offline-signer.mjs';
import {V2_CUSTODIAN_KIND,V2_CUSTODIAN_EVENT_ID} from './b00106-postnative-v2-contract.mjs';
const keys=generateKeyPairSync('ed25519');
const pem=keys.publicKey.export({type:'spki',format:'pem'});
const event=()=>({kind:V2_CUSTODIAN_KIND,event_id:V2_CUSTODIAN_EVENT_ID,
 sender:'cst-dev-independent-source-verifier',payload:{authProof:{
 version:1,nonce:'A'.repeat(32),issuedAt:'2026-12-06T09:00:00.000Z',
 expiresAt:'2026-12-06T09:02:00.000Z',signature:null}}});
const signer=bytes=>sign(null,bytes,keys.privateKey);
test('offline Ed25519 signature verifies with exact protocol bytes; no authorization',async()=>{
 const e=event();
 const result=await signB00106CustodianOffline({event:e,signBytes:signer,publicKeyPem:pem});
 assert.match(result.signedEvent.payload.authProof.signature,/^[A-Za-z0-9_-]{86}$/);
 assert.equal(e.payload.authProof.signature,null);
 assert.equal(result.osPrincipalAuthenticated,false);
 assert.equal(result.grantsClaim,false);
 assert.equal(result.receiptWritten,false);
});
test('no signing capability fails closed',async()=>{
 await assert.rejects(signB00106CustodianOffline({event:event(),publicKeyPem:pem}),/CAPABILITY_REQUIRED/);
});
test('wrong signing key is rejected',async()=>{
 const other=generateKeyPairSync('ed25519');
 await assert.rejects(signB00106CustodianOffline({event:event(),publicKeyPem:pem,
 signBytes:bytes=>sign(null,bytes,other.privateKey)}),/SIGNING_CAPABILITY_MISMATCH/);
});
test('wrong event sender fails closed',async()=>{
 const e=event();e.sender='OWNER';
 await assert.rejects(signB00106CustodianOffline({event:e,publicKeyPem:pem,signBytes:signer}),/EVENT_SCOPE_INVALID/);
});
test('pre-signed event cannot be signed again',async()=>{
 const e=event();e.payload.authProof.signature='A'.repeat(86);
 await assert.rejects(signB00106CustodianOffline({event:e,publicKeyPem:pem,signBytes:signer}),/SIGNATURE_SLOT_MUST_BE_NULL/);
});

test('async signer mutation cannot alter the signed event snapshot',async()=>{
 const e=event();
 const out=await signB00106CustodianOffline({event:e,publicKeyPem:pem,
  signBytes:async bytes=>{e.sender='OWNER';e.payload.authProof.nonce='Z'.repeat(32);return signer(bytes)}});
 assert.equal(out.signedEvent.sender,'cst-dev-independent-source-verifier');
 assert.equal(out.signedEvent.payload.authProof.nonce,'A'.repeat(32));
 assert.equal(out.grantsClaim,false);
});
