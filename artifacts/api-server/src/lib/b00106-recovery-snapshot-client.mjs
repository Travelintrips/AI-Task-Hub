// Read the fixed host observer socket. No database password or old lease
// crosses this boundary. A response is a checkpoint, not execution authority.
import {request} from 'node:http';
import {lstat,realpath} from 'node:fs/promises';
import {dirname} from 'node:path';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
const SOCKET='/run/cst-b00106-recovery/read.sock';
const deny=x=>{throw Error('B00106_RECOVERY_SNAPSHOT_'+x)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const admitted=new WeakSet();
export function inspectB00106RecoverySnapshot(p,now=Date.now()){
 if(!p||p.kind!=='B00106_EXPIRED_V2_RECOVERY_CHECKPOINT_SOURCE_ONLY'||
  p.bridgeJobId!==B006_RECLAIM_BRIDGE||p.sourceCommit!==POSTNATIVE_SOURCE||
  !hex(p.snapshotSha256)||!hex(p.historicalCustodianReceiptSha256)||!hex(p.trustManifestSha256)||
  !Number.isFinite(Date.parse(p.dbObservedAt))||Math.abs(Date.parse(p.dbObservedAt)-now)>5000||
  p.eventCount!==13||p.historicalClaimCount!==3||p.historicalSignatureVerifiedAtReceipt!==true||
  p.readerPrincipalAndDatabaseTlsChecked!==true||p.oldReceiptReusableForOtp!==false||
  p.oldReceiptReusableForExecution!==false||p.requiresNewReviewedGeneration!==true||
  p.requiresFreshOwnerConsent!==true||p.generationReserved!==false||
  p.ownerApprovalRecorded!==false||p.ownerOtpIssued!==false||p.writesPerformed!==0||
  ['grantsClaim','grantsLease','grantsWorker','grantsAck'].some(k=>p[k]!==false)||
  p.releaseDecision!=='NO_GO_NEW_GENERATION_AND_FRESH_CONSENT_REQUIRED')
  deny('CHECKPOINT_DENIED');
 return Object.freeze({sourceCommit:p.sourceCommit,snapshotSha256:p.snapshotSha256,
  historicalCustodianReceiptSha256:p.historicalCustodianReceiptSha256,dbObservedAt:p.dbObservedAt});
}
async function secureSocket(){
 // Runtime mount is read-only; root owns the socket and all path ancestors.
 for(let p=dirname(SOCKET);;p=dirname(p)){
  const s=await lstat(p);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0||await realpath(p)!==p)
   deny('UNTRUSTED_SOCKET_ANCESTOR');
  if(p==='/')break;
 }
 const s=await lstat(SOCKET);
 if(!s.isSocket()||s.uid!==0||(s.mode&0o002)!==0||await realpath(SOCKET)!==SOCKET)
  deny('UNTRUSTED_SOCKET');
}
function read(){
 return new Promise((resolve,reject)=>{
  let bytes=0;const chunks=[];
  const req=request({socketPath:SOCKET,path:'/v1/checkpoint',method:'GET',
    headers:{Accept:'application/json',Connection:'close'},signal:AbortSignal.timeout(10000)},res=>{
   if(res.statusCode!==200){res.resume();reject(Error('B00106_RECOVERY_SNAPSHOT_UNAVAILABLE'));return}
   res.on('data',b=>{bytes+=b.length;if(bytes>8192){req.destroy(Error('B00106_RECOVERY_SNAPSHOT_TOO_LARGE'));return}chunks.push(b)});
   res.on('error',reject);res.on('aborted',()=>reject(Error('B00106_RECOVERY_SNAPSHOT_INCOMPLETE')));
   res.on('end',()=>{if(!res.complete)return reject(Error('B00106_RECOVERY_SNAPSHOT_INCOMPLETE'));
    try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch(e){reject(e)}});
  });
  req.on('error',reject);req.end();
 });
}
export async function readB00106RecoveryHostCheckpoint(){
 if(process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||
    process.env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='false')
  deny('DEV_ONLY');
 await secureSocket();const p=inspectB00106RecoverySnapshot(await read());
 admitted.add(p);return p;
}
// Only the fixed socket reader may admit an object for live OTP composition.
export function requireB00106RecoveryHostCheckpoint(p,now=Date.now()){
 if(!admitted.has(p)||Math.abs(Date.parse(p.dbObservedAt)-now)>5000)
  deny('AUTHENTICATED_FRESH_CHECKPOINT_REQUIRED');
 return p;
}
