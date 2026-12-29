import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateKmsConfig,crc32c,buildKmsSignWithCustody,buildX509TokenProvider} from './kms-custody.mjs';
const config={role:'owner',audience:'//iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/fixture-pool/providers/fixture-provider',serviceAccount:'fixture-owner@fixture-dev.iam.gserviceaccount.com',keyVersion:'projects/fixture-dev/locations/fixture-region/keyRings/fixture-ring/cryptoKeys/fixture-owner/cryptoKeyVersions/1'};
const k=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const publicKeyPem=k.publicKey.export({format:'pem',type:'spki'}),fingerprint=createHash('sha256').update(k.publicKey.export({format:'der',type:'spki'})).digest('hex');
const message=Buffer.from('fixture only');
const args={kind:'owner',config,publicKeyPem,fingerprint,accessToken:async()=>'fixture-token'};
function response(bytes,key=k.privateKey){const sig=sign(null,bytes,key);return {name:config.keyVersion,protectionLevel:'SOFTWARE',verifiedDataCrc32c:true,signature:sig.toString('base64'),signatureCrc32c:String(crc32c(sig))};}
test('CRC32C known vector',()=>assert.equal(crc32c(Buffer.from('123456789')),0xe3069283));
test('fixed resource and raw bytes, valid response',async()=>{
 const signer=buildKmsSignWithCustody({...args,transport:async(host,path,body,opt)=>{
  assert.equal(host,'cloudkms.googleapis.com');assert.equal(path,'/v1/'+config.keyVersion+':asymmetricSign');assert.equal(opt.bearer,'fixture-token');
  assert.deepEqual(body,{data:message.toString('base64'),dataCrc32c:String(crc32c(message))});
  return response(message);
 }});
 assert.equal(await signer(message),sign(null,message,k.privateKey).toString('base64url'));
});
test('wrong role, resource, account, pin rejected',()=>{
 for(const c of [{...config,role:'issuer'},{...config,keyVersion:config.keyVersion.replace('/1','/../1')},{...config,serviceAccount:'one@unrelated-dev.iam.gserviceaccount.com'},{...config,audience:'https://example.invalid'}])assert.throws(()=>validateKmsConfig('owner',c));
 assert.throws(()=>buildKmsSignWithCustody({...args,fingerprint:'0'.repeat(64)}),/PUBLIC_PIN/);
});
test('fail closed on KMS integrity, cross signature, response identity and transport failure',async()=>{
 for(const patch of [{name:'wrong'},{protectionLevel:'HSM'},{verifiedDataCrc32c:false},{signatureCrc32c:'0'},response(message,other.privateKey),response(Buffer.from('altered'))]){
  let calls=0;const signer=buildKmsSignWithCustody({...args,transport:async()=>{calls++;return {...response(message),...patch}}});
  await assert.rejects(signer(message),/PREP_KMS_/);assert.equal(calls,1);
 }
 await assert.rejects(buildKmsSignWithCustody({...args,transport:async()=>{throw Error('transport')}})(message),/transport/);
});
test('mTLS STS and exact service impersonation, no bearer persistence; wrong key and expiry denied',async()=>{
 const d=mkdtempSync(join(tmpdir(),'kms-unit-'));
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(d,'key.pem'),'-out',join(d,'cert.pem'),'-days','1','-subj','/CN=synthetic-fixture','-addext','basicConstraints=critical,CA:FALSE'],{stdio:'ignore'});
  const certificatePem=readFileSync(join(d,'cert.pem'),'utf8'),clientKeyPem=readFileSync(join(d,'key.pem'),'utf8'),base={kind:'owner',config,certificatePem,clientKeyPem};
  let calls=0;
  const get=buildX509TokenProvider({...base,transport:async(host,path,body,opt)=>{
   calls++;if(host==='sts.mtls.googleapis.com'){assert.equal(path,'/v1/token');assert.equal(opt.cert,certificatePem);assert.equal(opt.key,clientKeyPem);assert.equal(body.audience,config.audience);assert.equal(JSON.parse(body.subject_token).length,1);return {access_token:'fixture-sts'};}
   assert.equal(host,'iamcredentials.googleapis.com');assert.equal(path,'/v1/projects/-/serviceAccounts/'+config.serviceAccount+':generateAccessToken');assert.equal(opt.bearer,'fixture-sts');assert.equal(body.lifetime,'300s');return {accessToken:'fixture-sa',expireTime:new Date(Date.now()+60000).toISOString()};
  }});
  assert.equal(await get(),'fixture-sa');assert.equal(await get(),'fixture-sa');assert.equal(calls,4);
  assert.throws(()=>buildX509TokenProvider({...base,clientKeyPem:other.privateKey.export({format:'pem',type:'pkcs8'})}),/CERTIFICATE_KEY/);
  await assert.rejects(buildX509TokenProvider({...base,clock:()=>Date.now()+172800000,transport:async()=>{throw Error('must not call')}})(),/CERTIFICATE_WINDOW/);
 }finally{rmSync(d,{recursive:true,force:true})}
});
