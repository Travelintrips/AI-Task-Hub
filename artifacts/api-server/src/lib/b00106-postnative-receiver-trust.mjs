// CST-DEV B001-06: server-owned public Ed25519 trust roots. Never import
// from an untrusted request, worker payload, remote URL or OpenClaw session.
// No private keys, new provider, issuance or authorization is performed here.
import {constants,lstatSync,openSync,fstatSync,readFileSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,createPublicKey,timingSafeEqual} from 'node:crypto';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

export const B00106_POSTNATIVE_RECEIVER_TRUST_ROOT='/etc/ai-task/b00106-postnative-receiver-trust';
const NAMES=Object.freeze({
 manifest:'receiver-fingerprints.json',
 observer:'ack-native-observer-public.pem',
 receiver:'ack-receiver-public.pem'
});
const deny=reason=>{throw Error('B00106_POSTNATIVE_RECEIVER_TRUST_'+reason)};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...keys].sort().join('|');
const digest=x=>createHash('sha256').update(x).digest('hex');
const HASH=/^[a-f0-9]{64}$/;

function secureDirectory(path,uid){
 let st;try{st=lstatSync(path)}catch{deny('DIRECTORY_UNAVAILABLE')}
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==uid||
    (st.mode&0o022)!==0||(st.mode&0o500)!==0o500)
   deny('DIRECTORY_UNTRUSTED');
}
function securePublicFile(path,uid,max=4096){
 let fd;
 try{fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC)}
 catch{deny('PUBLIC_FILE_UNAVAILABLE')}
 try{
  const st=fstatSync(fd);
  if(!st.isFile()||st.nlink!==1||st.uid!==uid||
     (st.mode&0o022)!==0||st.size<2||st.size>max)
    deny('PUBLIC_FILE_UNTRUSTED');
  return readFileSync(fd,{encoding:'utf8'});
 }finally{closeSync(fd)}
}
/**
 * Fixed root-owned manifest and two public keys. Paths and uid overrides
 * exist ONLY for synthetic CI tests and cannot be supplied in production.
 * The absence of these files must fail closed; never self-provision keys.
 */
export function loadB00106PostnativeReceiverTrust({
 root=B00106_POSTNATIVE_RECEIVER_TRUST_ROOT,ownerUid=0
}={}){
 const synthetic=process.env.NODE_ENV==='test'&&
   process.env.APP_ENV==='development';
 if(typeof root!=='string'||!root.startsWith('/')||
    !Number.isInteger(ownerUid)||ownerUid<0||
    (!synthetic&&(root!==B00106_POSTNATIVE_RECEIVER_TRUST_ROOT||ownerUid!==0)))
   deny('FIXED_ROOT_AND_OWNER_REQUIRED');
 secureDirectory(root,ownerUid);
 let manifest;try{manifest=JSON.parse(securePublicFile(join(root,NAMES.manifest),ownerUid))}
 catch(e){if(String(e.message).startsWith('B00106_'))throw e;deny('MANIFEST_UNAVAILABLE')}
 if(!exact(manifest,['kind','version','environment','bridgeJobId','spkiSha256'])||
    manifest.kind!=='B00106_POSTNATIVE_RECEIVER_PUBLIC_TRUST_MANIFEST'||
    manifest.version!==1||manifest.environment!=='CST-DEV'||
    manifest.bridgeJobId!==B006_RECLAIM_BRIDGE||
    !exact(manifest.spkiSha256,['observer','receiver'])||
    !HASH.test(manifest.spkiSha256.observer)||
    !HASH.test(manifest.spkiSha256.receiver)||
    manifest.spkiSha256.observer===manifest.spkiSha256.receiver)
   deny('MANIFEST_SCOPE_OR_INDEPENDENCE_INVALID');
 const pins={};
 for(const name of ['observer','receiver']){
  const pem=securePublicFile(join(root,NAMES[name]),ownerUid,2048);
  let key;try{key=createPublicKey(pem)}catch{deny('PUBLIC_KEY_INVALID')}
  if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')
    deny('ED25519_PUBLIC_KEY_REQUIRED');
  const actual=createHash('sha256').update(
    key.export({format:'der',type:'spki'})).digest();
  if(!timingSafeEqual(actual,Buffer.from(manifest.spkiSha256[name],'hex')))
    deny('SERVER_PUBLIC_KEY_PIN_MISMATCH');
  pins[name]=Object.freeze({publicKeyPem:pem,spkiSha256:manifest.spkiSha256[name]});
 }
 return Object.freeze({
  environment:'CST-DEV',
  source:'root-owned-fixed-receiver-manifest',
  manifestSha256:digest(JSON.stringify(manifest)),
  trustedPins:Object.freeze(pins),
  keysArePublicOnly:true,
  grantsClaim:false,grantsResult:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
