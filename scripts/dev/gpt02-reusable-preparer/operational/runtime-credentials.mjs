// Source-only composition. Never writes credentials or opens a release gate.
import {createHash} from 'node:crypto';
import {createTask200WifSecretReader} from './task200-wif-secret-reader.mjs';
const deny=code=>{throw Error('PREP_RUNTIME_CREDENTIAL_'+code)};
const roles=['owner','issuer','grant','writer'];
const digest=x=>createHash('sha256').update(x).digest('hex');
function bounded(value,max){
 if(typeof value!=='string'||Buffer.byteLength(value)<1||Buffer.byteLength(value)>max)deny('SIZE');
 return value;
}
// Injection is for isolated tests only; production binds these ports locally.
export function buildRuntimeCredentials({kind,mode,readLocal,makeReader=createTask200WifSecretReader}){
 if(!roles.includes(kind)||typeof readLocal!=='function'||typeof makeReader!=='function')deny('CONFIG');
 if(mode!==undefined&&mode!=='local'&&mode!=='secret-manager')deny('MODE');
 const remote=mode==='secret-manager';
 let bundle;
 const remoteRead=async(name,max)=>{
  if(!bundle){
   const reader=makeReader({role:kind,certificatePem:readLocal('wif-client.pem',32768),privateKeyPem:readLocal('wif-client-key.pem',8192)});
   const names=['task200-'+kind+'-dsn',...(kind==='writer'?[]:['task200-signer-public-pins']),...(['owner','issuer'].includes(kind)?['task200-'+kind+'-ed25519-private']:[])];
   bundle=reader.readSecrets(names);
  }
  return bounded((await bundle)[name],max);
 };
 return Object.freeze({
  async dsn(){return JSON.parse(remote?await remoteRead('task200-'+kind+'-dsn',4096):bounded(readLocal('dsn.json',4096),4096))},
  async signerPins(){
   // The independent, locally provisioned public pins remain the trust anchor.
   // Remote pins are checked against them, never accepted as a replacement.
   const local=bounded(readLocal('signer-pins.json',8192),8192);
   if(remote&&digest(await remoteRead('task200-signer-public-pins',8192))!==digest(local))deny('PIN_MISMATCH');
   return JSON.parse(local);
  },
  async signingKey(){
   if(!['owner','issuer'].includes(kind))deny('SIGNER_SCOPE');
   return remote?remoteRead('task200-'+kind+'-ed25519-private',4096):bounded(readLocal('signing-key.pem',4096),4096);
  }
 });
}
