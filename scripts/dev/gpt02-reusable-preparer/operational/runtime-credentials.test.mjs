import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRuntimeCredentials} from './runtime-credentials.mjs';
import {createOperationalCredentials,createOperationalPort,credentialDirectory} from './role-port.mjs';
const pins=JSON.stringify({ownerFingerprint:'test-owner',issuerFingerprint:'test-issuer'});
function fixture(kind,mode='secret-manager',overrides={}){
 const local=[],remote=[],created=[];
 const readLocal=(name,max)=>{local.push(name);if(name==='signer-pins.json')return pins;if(name==='dsn.json')return '{"local":true}';return 'synthetic-'+name};
 const makeReader=opts=>{created.push(opts.role);return {readSecrets:async names=>Object.fromEntries(names.map(name=>{remote.push(name);const value=Object.hasOwn(overrides,name)?overrides[name]:name.endsWith('-dsn')?JSON.stringify({kind}):name.endsWith('-pins')?pins:'synthetic-private-key';return [name,value]}))}};
 return {credentials:buildRuntimeCredentials({kind,mode,readLocal,makeReader}),local,remote,created};
}
test('each role obtains only its own DSN and uses the protected bootstrap',async()=>{
 for(const role of ['owner','issuer','grant','writer']){
  const x=fixture(role);assert.deepEqual(await x.credentials.dsn(),{kind:role});
  assert.deepEqual(x.remote,['task200-'+role+'-dsn',...(role==='writer'?[]:['task200-signer-public-pins']),...(['owner','issuer'].includes(role)?['task200-'+role+'-ed25519-private']:[])]);assert.deepEqual(x.local,['wif-client.pem','wif-client-key.pem']);assert.deepEqual(x.created,[role]);
 }
});
test('signing keys isolated; grant and writer rejected before secret access',async()=>{
 for(const role of ['owner','issuer']){const x=fixture(role);assert.equal(await x.credentials.signingKey(),'synthetic-private-key');assert.deepEqual(x.remote,['task200-'+role+'-dsn','task200-signer-public-pins','task200-'+role+'-ed25519-private'])}
 for(const role of ['grant','writer']){const x=fixture(role);await assert.rejects(x.credentials.signingKey(),/SIGNER_SCOPE/);assert.deepEqual(x.remote,[])}
});
test('remote signer pins require byte identical independent local pins',async()=>{
 const x=fixture('owner');assert.deepEqual(await x.credentials.signerPins(),JSON.parse(pins));assert.deepEqual(x.remote,['task200-owner-dsn','task200-signer-public-pins','task200-owner-ed25519-private']);
 const y=fixture('issuer','secret-manager',{'task200-signer-public-pins':'{}'});await assert.rejects(y.credentials.signerPins(),/PIN_MISMATCH/);
});
test('local mode remains compatible and does not initialize WIF',async()=>{
 const x=fixture('owner','local');assert.deepEqual(await x.credentials.dsn(),{local:true});assert.deepEqual(await x.credentials.signerPins(),JSON.parse(pins));assert.equal(await x.credentials.signingKey(),'synthetic-signing-key.pem');assert.deepEqual(x.remote,[]);assert.deepEqual(x.created,[]);
});
test('unknown mode, malformed DSN and oversize payload fail with no local fallback',async()=>{
 assert.throws(()=>fixture('owner','unknown'),/MODE/);
 for(const bad of ['bad','x'.repeat(4097)]){const x=fixture('owner','secret-manager',{'task200-owner-dsn':bad});await assert.rejects(x.credentials.dsn());assert.ok(!x.local.includes('dsn.json'))}
});
test('operational constructor still denies when default-off',()=>{
 assert.throws(()=>createOperationalCredentials('owner'),/DISABLED/);
});

test('one bundle per request, even across multiple DB reads and simultaneous credential consumers',async()=>{
 const x=fixture('owner');
 await Promise.all([x.credentials.dsn(),x.credentials.signerPins(),x.credentials.signingKey()]);
 await x.credentials.dsn();await x.credentials.dsn();
 assert.deepEqual(x.created,['owner']);assert.equal(x.remote.length,3);
});

test('operational port rejects arbitrary or wrong-role credential adapters',()=>{
 const previous={...process.env};
 try{
  Object.assign(process.env,{NODE_ENV:'development',APP_ENV:'development',GPT02_PREPARE_OPERATIONAL_ENABLED:'true',CREDENTIALS_DIRECTORY:credentialDirectory('owner')});
  assert.throws(()=>createOperationalPort('owner',{dsn:async()=>({})}),/CREDENTIAL_SOURCE/);
  const owner=createOperationalCredentials('owner');
  process.env.CREDENTIALS_DIRECTORY=credentialDirectory('issuer');
  assert.throws(()=>createOperationalPort('issuer',owner),/CREDENTIAL_SOURCE/);
 }finally{
  for(const name of ['NODE_ENV','APP_ENV','GPT02_PREPARE_OPERATIONAL_ENABLED','CREDENTIALS_DIRECTORY']){if(Object.hasOwn(previous,name))process.env[name]=previous[name];else delete process.env[name]}
 }
});
