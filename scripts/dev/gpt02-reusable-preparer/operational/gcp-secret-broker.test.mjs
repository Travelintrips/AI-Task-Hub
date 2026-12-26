import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSecretBroker,validateSecretScope,secretBrokerAllowlist} from './gcp-secret-broker.mjs';
function crc32c(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0x82f63b78:0)}return (c^0xffffffff)>>>0}
function wire(bytes){const b=Buffer.alloc(4);b.writeUInt32BE(crc32c(bytes));return b.toString('base64')}
test('fixed role allowlists and exact Secret Manager resource',()=>{
 assert.deepEqual(secretBrokerAllowlist('owner'),['task200-owner-dsn','task200-owner-ed25519-private','task200-signer-public-pins']);
 assert.deepEqual(secretBrokerAllowlist('issuer'),['task200-issuer-dsn','task200-issuer-ed25519-private','task200-signer-public-pins']);
 assert.deepEqual(secretBrokerAllowlist('grant'),['task200-grant-dsn','task200-signer-public-pins']);
 assert.deepEqual(secretBrokerAllowlist('writer'),['task200-writer-dsn','task200-signer-public-pins']);
 assert.equal(validateSecretScope('owner','task200-owner-dsn').resource,'projects/740686203833/locations/asia-southeast2/secrets/task200-owner-dsn/versions/latest');
 assert.throws(()=>validateSecretScope('owner','task200-issuer-dsn'),/PREP_SECRET_SCOPE/);
 assert.throws(()=>validateSecretScope('grant','task200-owner-ed25519-private'),/PREP_SECRET_SCOPE/);
 assert.throws(()=>validateSecretScope('other','task200-owner-dsn'),/PREP_SECRET_SCOPE/);
});
test('reads exact payload after CRC32C verification; token never returned',async()=>{
 const bytes=Buffer.from('fixture-only-secret');
 let calls=0;
 const read=buildSecretBroker({role:'owner',accessToken:async()=>'short-lived-fixture-token',transport:async(host,path,opts)=>{
  calls++;assert.equal(host,'secretmanager.googleapis.com');
  assert.equal(path,'/v1/projects/740686203833/locations/asia-southeast2/secrets/task200-owner-dsn/versions/latest:access');
  assert.equal(opts.bearer,'short-lived-fixture-token');
  return {payload:{data:bytes.toString('base64'),dataCrc32c:wire(bytes)}};
 }});
 assert.equal(await read('task200-owner-dsn'),'fixture-only-secret');assert.equal(calls,1);
});
test('rejects wrong CRC, malformed base64, empty payload and token',async()=>{
 const bytes=Buffer.from('fixture');
 for(const payload of [{data:bytes.toString('base64'),dataCrc32c:wire(Buffer.from('other'))},{data:'%%%bad',dataCrc32c:wire(bytes)},{data:'',dataCrc32c:wire(bytes)}]){
  const read=buildSecretBroker({role:'owner',accessToken:async()=>'fixture-token',transport:async()=>({payload})});
  await assert.rejects(read('task200-owner-dsn'),/PREP_SECRET_/);
 }
 const bad=buildSecretBroker({role:'owner',accessToken:async()=>'bad token',transport:async()=>{throw Error('must-not-call')}});
 await assert.rejects(bad('task200-owner-dsn'),/PREP_SECRET_TOKEN/);
});
test('transport denial fails closed and never logs payload',async()=>{
 const read=buildSecretBroker({role:'writer',accessToken:async()=>'fixture-token',transport:async()=>{throw Error('transport-denied')}});
 await assert.rejects(read('task200-writer-dsn'),/transport-denied/);
});
