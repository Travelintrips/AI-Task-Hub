import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,chmodSync,symlinkSync,
 linkSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {loadB00106PostnativeReceiverTrust} from './b00106-postnative-receiver-trust.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

process.env.NODE_ENV='test';
process.env.APP_ENV='development';
const hash=b=>createHash('sha256').update(b).digest('hex');
// Unix ownership and chmod tests do not apply to Windows filesystems.
// Signature and atomic ACK tests still run on Windows.
const testFs=process.platform==='win32'?test.skip:test;
const uid=typeof process.getuid==='function'?process.getuid():0;
const names={
 manifest:'receiver-fingerprints.json',observer:'ack-native-observer-public.pem',
 receiver:'ack-receiver-public.pem'
};
function setup(){
 const root=mkdtempSync(join(tmpdir(),'b00106-server-trust-fixture-'));
 chmodSync(root,0o700);
 const pair=()=>generateKeyPairSync('ed25519').publicKey;
 const native=pair(),custodian=pair();
 const manifest={
  kind:'B00106_POSTNATIVE_RECEIVER_PUBLIC_TRUST_MANIFEST',version:1,
  environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,
  spkiSha256:{
   observer:hash(native.export({format:'der',type:'spki'})),
   receiver:hash(custodian.export({format:'der',type:'spki'}))
  }
 };
 const path=n=>join(root,names[n]);
 const write=(n,value)=>{
  writeFileSync(path(n),value,{mode:0o600});
  chmodSync(path(n),0o600);
 };
 write('observer',native.export({format:'pem',type:'spki'}));
 write('receiver',custodian.export({format:'pem',type:'spki'}));
 write('manifest',JSON.stringify(manifest)+'\n');
 return {root,manifest,native,custodian,path,write};
}
const denied=/B00106_POSTNATIVE_RECEIVER_TRUST_/;
function withTrust(fn){
 const f=setup();
 try{return fn(f)}
 finally{rmSync(f.root,{recursive:true,force:true})}
}
testFs('two independently pinned server public keys are read without any signing or authority',()=>{
 withTrust(f=>{
  const result=loadB00106PostnativeReceiverTrust({root:f.root,ownerUid:uid});
  assert.equal(result.environment,'CST-DEV');
  assert.equal(result.source,'root-owned-fixed-receiver-manifest');
  assert.equal(result.keysArePublicOnly,true);
  assert.equal(result.trustedPins.observer.spkiSha256,f.manifest.spkiSha256.observer);
  assert.equal(result.trustedPins.receiver.spkiSha256,f.manifest.spkiSha256.receiver);
  assert.equal(result.releaseDecision,'NO_GO');
  assert.equal(result.trustedPins.observer.privateKey,undefined);
  assert.equal(result.grantsResult,false);
  assert.equal(result.grantsAck,false);
  assert.ok(Object.isFrozen(result.trustedPins.observer));
 });
});
const scenarios=[
 ['untrusted manifest extra property',f=>{
   f.manifest.ownerApproved=true;f.write('manifest',JSON.stringify(f.manifest))}],
 ['manually altered manifest bridge job',f=>{
   f.manifest.bridgeJobId='00000000-0000-4000-8000-000000000888';
   f.write('manifest',JSON.stringify(f.manifest))}],
 ['manifest production scope',f=>{
   f.manifest.environment='PROD';f.write('manifest',JSON.stringify(f.manifest))}],
 ['incorrect native SPKI pin',f=>{
   f.manifest.spkiSha256.observer='f'.repeat(64);
   f.write('manifest',JSON.stringify(f.manifest))}],
 ['duplicate trusted public key fingerprint',f=>{
   f.manifest.spkiSha256.receiver=f.manifest.spkiSha256.observer;
   f.write('manifest',JSON.stringify(f.manifest))}],
 ['swapped independently pinned public keys',f=>{
   const old=readFileSync(f.path('observer'));
   f.write('observer',readFileSync(f.path('receiver')));
   f.write('receiver',old)}],
 ['missing manifest',f=>rmSync(f.path('manifest'))],
 ['invalid manifest JSON',f=>f.write('manifest','not-json')],
 ['manifest symlink',f=>{
   const saved=join(f.root,'saved-manifest');
   writeFileSync(saved,readFileSync(f.path('manifest')),{mode:0o600});
   rmSync(f.path('manifest'));symlinkSync(saved,f.path('manifest'))}],
 ['public key symlink',f=>{
   const saved=join(f.root,'saved-key');
   writeFileSync(saved,readFileSync(f.path('observer')),{mode:0o600});
   rmSync(f.path('observer'));symlinkSync(saved,f.path('observer'))}],
 ['public key hardlink',f=>{
   const saved=join(f.root,'hardlink');
   linkSync(f.path('observer'),saved)}],
 ['manifest world writable',f=>chmodSync(f.path('manifest'),0o666)],
 ['native public key group writable',f=>chmodSync(f.path('observer'),0o660)],
 ['trust root group writable',f=>chmodSync(f.root,0o770)],
 ['trust root world writable',f=>chmodSync(f.root,0o777)],
 ['native public key replaced with non-Ed25519',f=>{
   const key=generateKeyPairSync('rsa',{modulusLength:2048}).publicKey;
   f.write('observer',key.export({format:'pem',type:'spki'}))}],
 ['unexpected private key',f=>{
   const key=generateKeyPairSync('ed25519').privateKey;
   f.write('observer',key.export({format:'pem',type:'pkcs8'}))}]
];
for(const [name,mutate] of scenarios)testFs('fail closed: '+name,()=>{
 withTrust(f=>{
  mutate(f);
  assert.throws(()=>loadB00106PostnativeReceiverTrust({
   root:f.root,ownerUid:uid
  }),denied);
 });
});
testFs('fixed production root cannot be overridden from test caller',()=>{
 withTrust(f=>{
  const old=process.env.NODE_ENV,app=process.env.APP_ENV;
  try{
   process.env.NODE_ENV='production';process.env.APP_ENV='production';
   assert.throws(()=>loadB00106PostnativeReceiverTrust({
    root:f.root,ownerUid:uid
   }),/FIXED_ROOT_AND_OWNER_REQUIRED/);
  }finally{process.env.NODE_ENV=old;process.env.APP_ENV=app}
 });
});
