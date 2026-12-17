import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {prepareB00106V2PossessionChallenge as prepare,
 inspectB00106V2PossessionProof as inspect} from './b00106-v2-public-key-possession.mjs';

function fixture(){
 const custodian=generateKeyPairSync('ed25519'),owner=generateKeyPairSync('ed25519');
 const now=Date.now(),input={
  custodianPublicPem:custodian.publicKey.export({type:'spki',format:'pem'}),
  ownerIssuerPublicPem:owner.publicKey.export({type:'spki',format:'pem'}),
  nonce:randomBytes(32).toString('base64url'),
  issuedAt:new Date(now-3000).toISOString(),
  expiresAt:new Date(now+120000).toISOString()
 };
 const challenge=prepare(input);
 const signed={
  custodianSignature:sign(null,challenge.signingPayloads.custodian,custodian.privateKey).toString('base64url'),
  ownerIssuerSignature:sign(null,challenge.signingPayloads.ownerIssuer,owner.privateKey).toString('base64url')
 };
 return {input,signed,challenge,custodian,owner,now};
}
const run=f=>inspect({...f.input,...f.signed});
test('two distinct key holders prove possession but receive NO operational grants',()=>{
 const f=fixture(),r=run(f);
 assert.equal(r.kind,'B00106_V2_PUBLIC_KEY_CRYPTOGRAPHIC_POSSESSION_PRECHECK');
 assert.equal(r.publicKeySignaturesVerified,true);
 assert.equal(r.manifestSha256,f.challenge.manifestSha256);
 for(const k of ['signerPrincipalsAuthenticated','independentCustodyAuthenticated',
  'noncePersistedOrConsumed','ownerSessionAuthenticated','ownerConsentRecorded',
  'trustRootInstalled','privateKeysRead','grantsClaim','grantsExecution',
  'grantsResult','grantsAck'])assert.equal(r[k],false,k);
 assert.equal(r.writesPerformed,0);assert.match(r.releaseDecision,/^NO_GO_/);
});
test('candidate challenge never looks like consent and does not contain private keys',()=>{
 const f=fixture(),r=f.challenge;
 assert.equal(r.kind,'B00106_V2_POSSESSION_CHALLENGE_PREPARED');
 assert.equal(r.signaturesPresent,false);assert.equal(r.grantsClaim,false);
 assert.equal(r.challenge.environment,'CST-DEV');
 assert.equal(r.challenge.manifestSha256,r.manifestSha256);
 assert.equal(r.signingPayloads.custodian.includes(Buffer.from('KEY_POSSESSION_ONLY')),true);
 assert.equal(r.signingPayloads.ownerIssuer.includes(Buffer.from('KEY_POSSESSION_ONLY')),true);
 assert.notDeepEqual(r.signingPayloads.custodian,r.signingPayloads.ownerIssuer);
 for(const key of ['custodianPublicPem','ownerIssuerPublicPem','privateKey','approvalToken']){
  assert.equal(JSON.stringify(r.challenge).includes(key),false);
 }
});
test('cross-role signatures cannot be swapped',()=>{
 const f=fixture();
 assert.throws(()=>inspect({...f.input,
  custodianSignature:f.signed.ownerIssuerSignature,
  ownerIssuerSignature:f.signed.custodianSignature}),/POSSESSION_SIGNATURE_INVALID/);
});
test('wrong public key cannot validate the original custodian signature',()=>{
 const f=fixture(),other=fixture();
 assert.throws(()=>inspect({...f.input,...f.signed,custodianPublicPem:other.input.custodianPublicPem}),
 /CUSTODIAN_POSSESSION_SIGNATURE_INVALID/);
});
test('nonce substitution and manifest substitution invalidate signed challenge',()=>{
 const f=fixture(),other=fixture();
 assert.throws(()=>inspect({...f.input,...f.signed,nonce:other.input.nonce}),/POSSESSION_SIGNATURE_INVALID/);
 assert.throws(()=>inspect({...f.input,...f.signed,ownerIssuerPublicPem:other.input.ownerIssuerPublicPem}),
 /POSSESSION_SIGNATURE_INVALID/);
});
test('missing, malformed or noncanonical Ed25519 signature is rejected',()=>{
 const f=fixture();
 for(const value of [undefined,null,'', 'a', f.signed.custodianSignature+'=',
  f.signed.custodianSignature.slice(0,-1), '0'.repeat(86)]){
  assert.throws(()=>inspect({...f.input,...f.signed,custodianSignature:value}),
   /B00106_V2_POSSESSION_/);
 }
});
test('same key for both roles is rejected regardless of signatures',()=>{
 const f=fixture();
 assert.throws(()=>inspect({...f.input,...f.signed,
  ownerIssuerPublicPem:f.input.custodianPublicPem}),/IDENTICAL_PUBLIC_KEYS_FORBIDDEN/);
});
test('expired challenge or future-dated challenge cannot be approved',()=>{
 const f=fixture();
 assert.throws(()=>inspect({...f.input,...f.signed,issuedAt:new Date(f.now-220000).toISOString(),
  expiresAt:new Date(f.now-120000).toISOString()}),/CHALLENGE_EXPIRED_OR_FUTURE/);
 assert.throws(()=>inspect({...f.input,...f.signed,issuedAt:new Date(f.now+120000).toISOString(),
  expiresAt:new Date(f.now+160000).toISOString()}),/CHALLENGE_EXPIRED_OR_FUTURE/);
 assert.throws(()=>inspect({...f.input,...f.signed,
  expiresAt:new Date(f.now+400000).toISOString()}),/CHALLENGE_WINDOW_INVALID/);
});
test('random nonce required, no default predictable challenge',()=>{
 const f=fixture();
 for(const nonce of [undefined,null,'','x'.repeat(43),'a','A'.repeat(44)]){
  assert.throws(()=>prepare({...f.input,nonce}),/INVALID_CHALLENGE/);
 }
});
test('caller cannot override wall-clock outside trusted isolated test runner',()=>{
 const f=fixture();
 // This is an explicit source inspection rather than substituting real env.
 const source=readFileSync(new URL('./b00106-v2-public-key-possession.mjs',import.meta.url),'utf8');
 assert.match(source,/CLOCK_OVERRIDE_FORBIDDEN/);
 assert.match(source,/process\.env\.NODE_TEST_CONTEXT==='child-v8'/);
 assert.match(source,/nowMs\?\?Date\.now\(\)/);
 assert.equal(run(f).ownerSessionAuthenticated,false);
});
test('source has no private key, enrollment or database writes',()=>{
 const source=readFileSync(new URL('./b00106-v2-public-key-possession.mjs',import.meta.url),'utf8');
 for(const forbidden of ['generateKeyPairSync','createPrivateKey','sign(','writeFile',
   'mkdir','chmod','fs/promises','db.query','fetch(','claimB00106','GRANT '])
  assert.equal(source.includes(forbidden),false,forbidden);
});
