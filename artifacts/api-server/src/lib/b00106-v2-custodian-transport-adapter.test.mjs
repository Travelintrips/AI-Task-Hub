import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {createB00106CustodianTransportSigner} from './b00106-v2-custodian-transport-adapter.mjs';
import {signB00106CustodianOffline} from './b00106-v2-custodian-offline-signer.mjs';
import {V2_CUSTODIAN_KIND,V2_CUSTODIAN_EVENT_ID} from './b00106-postnative-v2-contract.mjs';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const pem=publicKey.export({format:'pem',type:'spki'});
const evt=()=>({kind:V2_CUSTODIAN_KIND,event_id:V2_CUSTODIAN_EVENT_ID,
 sender:'cst-dev-independent-source-verifier',payload:{authProof:{
 version:1,nonce:'A'.repeat(32),issuedAt:'2026-12-06T09:00:00.000Z',
 expiresAt:'2026-12-06T09:02:00.000Z',signature:null}}});
const reply=request=>({
 kind:'B00106_CUSTODIAN_SIGN_RESPONSE_V1',version:1,
 requestNonce:request.requestNonce,signingPayloadSha256:request.signingPayloadSha256,
 signatureBase64url:sign(null,Buffer.from(request.signingPayloadBase64url,'base64url'),privateKey).toString('base64url')
});
test('isolated transport adapter integrates with existing offline signer but no OS grant',async()=>{
 const signBytes=createB00106CustodianTransportSigner({exchange:async request=>{
  assert.equal(request.job,'B001-06');assert.equal(request.environment,'CST-DEV');
  assert.equal(Object.hasOwn(request,'privateKey'),false);
  return reply(request);
 }});
 const r=await signB00106CustodianOffline({event:evt(),publicKeyPem:pem,signBytes});
 assert.match(r.signedEvent.payload.authProof.signature,/^[A-Za-z0-9_-]{86}$/);
 assert.equal(r.independentCustodyAuthenticated,false);
 assert.equal(r.receiptWritten,false);
 assert.equal(r.grantsClaim,false);
});
test('no transport fails closed',()=>assert.throws(()=>createB00106CustodianTransportSigner(),/EXCHANGE_PORT_REQUIRED/));
test('replayed response nonce rejected',async()=>{
 let captured;
 const first=createB00106CustodianTransportSigner({exchange:q=>{captured=reply(q);return captured}});
 await first(Buffer.from('A'));
 await assert.rejects(createB00106CustodianTransportSigner({exchange:()=>captured})(Buffer.from('A')),/RESPONSE_NOT_BOUND_TO_REQUEST/);
});
test('swapped digest rejected',async()=>{
 await assert.rejects(createB00106CustodianTransportSigner({exchange:q=>({
 ...reply(q),signingPayloadSha256:'0'.repeat(64)
 })})(Buffer.from('A')),/RESPONSE_NOT_BOUND_TO_REQUEST/);
});
test('unexpected response metadata rejected',async()=>{
 await assert.rejects(createB00106CustodianTransportSigner({exchange:q=>({
 ...reply(q),isOwnerApproved:true
 })})(Buffer.from('A')),/RESPONSE_NOT_BOUND_TO_REQUEST/);
});
test('malformed signature rejected',async()=>{
 await assert.rejects(createB00106CustodianTransportSigner({exchange:q=>({
 ...reply(q),signatureBase64url:'Z'
 })})(Buffer.from('A')),/SIGNATURE_ENCODING_INVALID/);
});
test('oversized request rejected before transport',async()=>{
 let called=false;
 const signer=createB00106CustodianTransportSigner({exchange:()=>{called=true}});
 await assert.rejects(signer(Buffer.alloc(16385)),/SIGNING_BYTES_INVALID/);
 assert.equal(called,false);
});
test('invalid signing key is rejected by original Ed25519 verification',async()=>{
 const other=generateKeyPairSync('ed25519');
 const signer=createB00106CustodianTransportSigner({exchange:q=>({
 ...reply(q),signatureBase64url:sign(null,Buffer.from(q.signingPayloadBase64url,'base64url'),other.privateKey).toString('base64url')
 })});
 await assert.rejects(signB00106CustodianOffline({event:evt(),publicKeyPem:pem,signBytes:signer}),/SIGNING_CAPABILITY_MISMATCH/);
});
