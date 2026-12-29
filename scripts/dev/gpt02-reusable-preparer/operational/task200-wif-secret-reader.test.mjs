import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createTask200WifAccessToken,createTask200WifSecretReader,task200WifIdentity} from './task200-wif-secret-reader.mjs';

function fixture(cn){
 const dir=mkdtempSync(join(tmpdir(),'task200-wif-'));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem'),'-days','1','-subj','/CN='+cn,'-addext','basicConstraints=critical,CA:FALSE'],{stdio:'ignore'});
 return {dir,certificatePem:readFileSync(join(dir,'cert.pem'),'utf8'),privateKeyPem:readFileSync(join(dir,'key.pem'),'utf8')};
}
function crc32c(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0x82f63b78:0)}return (c^0xffffffff)>>>0}
function checksum(bytes){return String(crc32c(bytes))}
test('fixed four-role identity and service-account mapping',()=>{
 for(const role of ['owner','issuer','grant','writer']){
  const x=task200WifIdentity(role);assert.equal(x.cn,'task200-'+role+'-rpc');assert.equal(x.serviceAccount,'task200-'+role+'-rpc@cst-task200-development.iam.gserviceaccount.com');
 }
 assert.throws(()=>task200WifIdentity('admin'),/PREP_TASK200_WIF_ROLE/);
});
test('four-role STS exchange and exact service-account impersonation',async()=>{
 for(const role of ['owner','issuer','grant','writer']){
  const f=fixture('task200-'+role+'-rpc');
  try{
   const calls=[];
   const token=createTask200WifAccessToken({role,certificatePem:f.certificatePem,privateKeyPem:f.privateKeyPem,transport:async(host,path,body,opts)=>{
    calls.push({host,path,body,opts});
    if(host==='sts.mtls.googleapis.com')return {access_token:'synthetic-sts-token'};
    return {accessToken:'synthetic-sa-token',expireTime:new Date(Date.now()+120000).toISOString()};
   }});
   assert.equal(await token(),'synthetic-sa-token');assert.equal(calls.length,2);
   assert.equal(calls[0].host,'sts.mtls.googleapis.com');assert.equal(calls[0].opts.cert,f.certificatePem);
   assert.equal(calls[0].body.audience,'//iam.googleapis.com/projects/740686203833/locations/global/workloadIdentityPools/task200-hostinger-pool/providers/task200-hostinger-x509');
   assert.equal(calls[1].host,'iamcredentials.googleapis.com');
   assert.equal(calls[1].path,'/v1/projects/-/serviceAccounts/task200-'+role+'-rpc@cst-task200-development.iam.gserviceaccount.com:generateAccessToken');
  }finally{rmSync(f.dir,{recursive:true,force:true})}
 }
});
test('rejects a CN that only has the expected identity as a prefix',()=>{
 const f=fixture('task200-owner-rpc-evil');
 try{assert.throws(()=>createTask200WifAccessToken({role:'owner',certificatePem:f.certificatePem,privateKeyPem:f.privateKeyPem}),/CERTIFICATE_IDENTITY/)}
 finally{rmSync(f.dir,{recursive:true,force:true})}
});
test('role certificate mismatch and expired service token fail closed',async()=>{
 const f=fixture('task200-owner-rpc');
 try{
  assert.throws(()=>createTask200WifAccessToken({role:'issuer',certificatePem:f.certificatePem,privateKeyPem:f.privateKeyPem}),/CERTIFICATE_IDENTITY/);
  const token=createTask200WifAccessToken({role:'owner',certificatePem:f.certificatePem,privateKeyPem:f.privateKeyPem,transport:async(host)=>host==='sts.mtls.googleapis.com'?{access_token:'sts'}:{accessToken:'sa',expireTime:new Date(Date.now()-1000).toISOString()}});
  await assert.rejects(token(),/SERVICE_ACCOUNT_TOKEN/);
 }finally{rmSync(f.dir,{recursive:true,force:true})}
});
test('composes role allowlisted Secret Manager access and validates decimal CRC32C',async()=>{
 const f=fixture('task200-owner-rpc');
 try{
  const bytes=Buffer.from('fixture-only');
  const reader=createTask200WifSecretReader({role:'owner',certificatePem:f.certificatePem,privateKeyPem:f.privateKeyPem,
   tokenTransport:async(host)=>host==='sts.mtls.googleapis.com'?{access_token:'sts'}:{accessToken:'sa',expireTime:new Date(Date.now()+120000).toISOString()},
   secretTransport:async(host,path,opts)=>{assert.equal(host,'secretmanager.googleapis.com');assert.equal(opts.bearer,'sa');return {payload:{data:bytes.toString('base64'),dataCrc32c:checksum(bytes)}}}
  });
  assert.equal(await reader.readSecret('task200-owner-dsn'),'fixture-only');
  await assert.rejects(reader.readSecret('task200-issuer-dsn'),/PREP_SECRET_SCOPE/);
 }finally{rmSync(f.dir,{recursive:true,force:true})}
});
test('one fresh bounded token per batch, concurrent secret retrieval, invalid scope denied before exchange',async()=>{
 const f=fixture('task200-owner-rpc');
 try{
  let tokenRequests=0,started=0,release;
  const barrier=new Promise(resolve=>{release=resolve});
  const bytes=Buffer.from('fixture-only');
  const reader=createTask200WifSecretReader({role:'owner',certificatePem:f.certificatePem,privateKeyPem:f.privateKeyPem,
   tokenTransport:async(host)=>{tokenRequests++;return host==='sts.mtls.googleapis.com'?{access_token:'sts'}:{accessToken:'sa',expireTime:new Date(Date.now()+120000).toISOString()}},
   secretTransport:async()=>{started++;if(started===3)release();await barrier;return {payload:{data:bytes.toString('base64'),dataCrc32c:checksum(bytes)}}}
  });
  await assert.rejects(reader.readSecrets(['task200-issuer-dsn']),/SECRET_BATCH_SCOPE/);
  await assert.rejects(reader.readSecrets(['task200-owner-dsn','task200-owner-dsn']),/SECRET_BATCH_SCOPE/);
  assert.equal(tokenRequests,0);
  const values=await reader.readSecrets(reader.allowedSecrets);
  assert.equal(Object.keys(values).length,3);assert.equal(tokenRequests,2);assert.equal(started,3);
 }finally{rmSync(f.dir,{recursive:true,force:true})}
});
