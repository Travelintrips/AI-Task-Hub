import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {prepareB00106V2PublicTrustCandidate as prepare} from './b00106-v2-public-trust-candidate.mjs';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const pair=()=>generateKeyPairSync('ed25519');
const pem=k=>k.publicKey.export({format:'pem',type:'spki'});
const s=v=>createHash('sha256').update(v).digest('hex');
const make=()=>{const c=pair(),o=pair();return {c,o,x:{custodianPublicPem:pem(c),ownerIssuerPublicPem:pem(o)}}};
test('accepts two separately-supplied Ed25519 public keys for candidate ONLY',()=>{
 const {c,o,x}=make();const r=prepare(x);
 assert.equal(r.manifest.kind,'B00106_V2_CONSENT_TRUST_MANIFEST');
 assert.equal(r.manifest.version,1);
 assert.equal(r.manifest.bridgeJobId,B006_RECLAIM_BRIDGE);
 assert.equal(r.manifest.sourceCommit,POSTNATIVE_SOURCE);
 assert.equal(r.manifest.spkiSha256.custodian,s(c.publicKey.export({format:'der',type:'spki'})));
 assert.equal(r.manifest.spkiSha256.ownerIssuer,s(o.publicKey.export({format:'der',type:'spki'})));
 assert.notEqual(r.manifest.spkiSha256.custodian,r.manifest.spkiSha256.ownerIssuer);
 assert.equal(r.manifestJson,canonicalJson(r.manifest)+'\n');
 assert.equal(r.manifestSha256,s(canonicalJson(r.manifest)));
 assert.equal(r.manifestFileSha256,s(r.manifestJson));
 assert.equal(Object.isFrozen(r.manifest),true);
 assert.equal(Object.isFrozen(r.manifest.spkiSha256),true);
 assert.deepEqual(r.expectedFiles,['manifest.json','custodian-public.pem','owner-issuer-public.pem']);
 assert.equal(r.expectedRoot,'/etc/ai-task/b00106-v2-consent-trust');
 for(const k of ['privateKeysRead','privateKeysGenerated','independentCustodyAuthenticated',
  'ownerSessionAuthenticated','trustRootInstalled','grantsClaim','grantsExecution',
  'grantsResult','grantsAck'])assert.equal(r[k],false,k);
 assert.equal(r.writesPerformed,0);assert.match(r.releaseDecision,/^NO_GO_/);
});
test('deterministic manifest over identical public inputs',()=>{
 const {x}=make();assert.equal(prepare(x).manifestJson,prepare(x).manifestJson);
});
test('same key for both roles is rejected',()=>{
 const {x}=make();assert.throws(()=>prepare({...x,ownerIssuerPublicPem:x.custodianPublicPem}),/IDENTICAL_PUBLIC_KEYS_FORBIDDEN/);
});
test('cannot provide private key in lieu of public key',()=>{
 const {c,x}=make();const secret=c.privateKey.export({format:'pem',type:'pkcs8'});
 assert.throws(()=>prepare({...x,custodianPublicPem:secret}),/PUBLIC_PEM_REQUIRED/);
});
test('rejects wrong algorithms even with correctly encoded public PEM',()=>{
 for(const type of ['rsa','ec']){
  const key=type==='rsa'?generateKeyPairSync('rsa',{modulusLength:2048}):
    generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const {x}=make();assert.throws(()=>prepare({...x,ownerIssuerPublicPem:pem(key)}),/ED25519_REQUIRED/);
 }
});
test('rejects malformed PEM, extraneous content, CRLF and trailing whitespace',()=>{
 const {x}=make();for(const bad of [null,'',undefined,'not a PEM',
  x.custodianPublicPem+'EXTRA', x.custodianPublicPem.replaceAll('\n','\r\n'),
  'prefix'+x.custodianPublicPem, x.custodianPublicPem+'\n',
  x.custodianPublicPem.replace('PUBLIC KEY','PRIVATE KEY'),
  x.custodianPublicPem.slice(0,-4)]){
   assert.throws(()=>prepare({...x,custodianPublicPem:bad}),/B00106_V2_PUBLIC_ENROLLMENT_/);
  }
});
test('pure public input preparation has no side-effect or private-key code paths',()=>{
 const src=readFileSync(new URL('./b00106-v2-public-trust-candidate.mjs',import.meta.url),'utf8');
 for(const forbidden of ['generateKeyPairSync','createPrivateKey','sign(',
  'writeFile','mkdir','chmod','fs/promises','db.query','fetch(','claimB00106'])
  assert.equal(src.includes(forbidden),false,forbidden);
});

test('candidate manifest is accepted by the existing read-only trust loader only in disposable test custody',async()=>{
 const {mkdtempSync,chmodSync,writeFileSync,rmSync}=await import('node:fs');
 const {join}=await import('node:path');
 const {tmpdir}=await import('node:os');
 const {loadB00106V2ConsentTrust}=await import('./b00106-postnative-v2-signed-consent.mjs');
 const {x}=make(),candidate=prepare(x);
 const root=mkdtempSync(join(tmpdir(),'b00106-v2-candidate-'));
 const oldNode=process.env.NODE_ENV,oldApp=process.env.APP_ENV;
 try{
  chmodSync(root,0o700);
  writeFileSync(join(root,'manifest.json'),candidate.manifestJson,{mode:0o600});
  writeFileSync(join(root,'custodian-public.pem'),x.custodianPublicPem,{mode:0o600});
  writeFileSync(join(root,'owner-issuer-public.pem'),x.ownerIssuerPublicPem,{mode:0o600});
  process.env.NODE_ENV='test';process.env.APP_ENV='development';
  const trust=loadB00106V2ConsentTrust({root,ownerUid:typeof process.getuid==='function'?process.getuid():0});
  assert.equal(trust.kind,'B00106_V2_CONSENT_ROOT_TRUST');
  assert.equal(trust.manifestSha256,candidate.manifestSha256);
  assert.equal(trust.noPrivateKeys,true);assert.equal(trust.grantsClaim,false);
  const other=make().x.ownerIssuerPublicPem;
  writeFileSync(join(root,'owner-issuer-public.pem'),other,{mode:0o600});
  assert.throws(()=>loadB00106V2ConsentTrust({
   root,ownerUid:typeof process.getuid==='function'?process.getuid():0
  }),/PUBLIC_PIN_MISMATCH/);
 }finally{
  if(oldNode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=oldNode;
  if(oldApp===undefined)delete process.env.APP_ENV;else process.env.APP_ENV=oldApp;
  rmSync(root,{recursive:true,force:true});
 }
});
