#!/usr/bin/env node
// Advisory only. The root service validates review, custody and DB scope.
// No coordinator, writer, bearer token, lock or action selector.
import {get} from 'node:http';
import {lstat,realpath} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openPrivateStore} from './b00105-initial-cli.mjs';
import {SUCCESSOR_ACTIVATION_ROOT as root} from './b00106-successor-host-checkpoint.mjs';
import {G3_REPAIR as scope} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {readCheckpointBody} from '../../artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {G3_OPERATIONAL_MAX_AGE_MS as maxAge} from '../../artifacts/api-server/src/lib/b00106-generation3-operational-checkpoint.mjs';

const socketPath='/run/cst-b00106-recovery/read.sock';
const path='/v1/generation3-operational-checkpoint';
const hold=()=>{throw Error('B00106_G3_INSPECTION_HOLD')};
async function secureSocket(){
  for(let p=dirname(socketPath);;p=dirname(p)){
    const s=await lstat(p);
    if(!s.isDirectory()||s.uid!==0||(s.mode&0o022)||await realpath(p)!==p)hold();
    if(p==='/')break;
  }
  const s=await lstat(socketPath);
  if(!s.isSocket()||s.uid!==0||(s.mode&0o002)||await realpath(socketPath)!==socketPath)hold();
}

export async function inspectOnly(args,{uid,openStore,secure,httpGet}){
  if(uid!==0||args.length)hold();
  const coordinator=await openStore(join(root,'coordinator',scope.successorId));
  const receiver=await openStore(join(root,'receiver-journal',scope.successorId));
  const journal={};
  for(const name of ['state','native-continuation-transport','native-continuation-transport-recovery',
    'initial-continuation-renewal-handoff','solution-handoff','completion']){
    const store=name==='completion'?receiver:coordinator;
    const entry=await store.readEntry(name+'.json');
    journal[name]=entry.found;
    if(name==='state'&&(!entry.found||entry.value?.steps?.reserve?.result?.reservationSha256!==scope.reservationSha256||
      entry.value.steps.reserve.result.receiptId!==scope.receiptId))hold();
  }
  const result={mode:'ADVISORY_ONLY',allowDispatch:false,allowRetry:false,journal,checkpoint:'HOLD'};
  try{
    await secure();
    const proof=await new Promise((resolve,reject)=>{
      httpGet({socketPath,path,method:'GET',agent:false,signal:AbortSignal.timeout(45000)},res=>{
        if(res.statusCode!==200){res.resume();reject(Error());return}
        readCheckpointBody(res,path).then(resolve,reject);
      }).once('error',reject);
    });
    const s=proof.state,c=proof.custody,now=Date.now(),age=now-Date.parse(s.observedAt);
    if(proof.kind!=='B00106_GENERATION3_OPERATIONAL_CHECKPOINT_V1'||proof.environment!=='CST-DEV'||proof.generation!==3||
      s.successorId!==scope.successorId||s.reservationSha256!==scope.reservationSha256||s.receiptId!==scope.receiptId||
      s.independentDbAuthenticated!==true||c.rootCustodyVerified!==true||c.structuralOnly!==false||
      !(age>=0&&age<=maxAge&&Date.parse(c.expiresAt)>now)||s.status!=='RUNNING'||s.eventCount!==2||
      (s.physicalEventCount!==undefined&&s.physicalEventCount!==4)||
      [proof,s,c].some(x=>['Reservation','Claim','Execution','Result','Ack'].some(k=>x['grants'+k]!==false)))hold();
    result.checkpoint='OBSERVED';
    result.physicalEventCount=s.physicalEventCount??s.eventCount;
  }catch{/* Keep journal visibility on socket failure. */}
  return result;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const result=await inspectOnly(process.argv.slice(2),{uid:process.geteuid?.(),openStore:openPrivateStore,secure:secureSocket,httpGet:get});
    console.log(JSON.stringify(result));
    if(result.checkpoint==='HOLD')process.exitCode=2;
  }catch{console.error('B00106_G3_INSPECTION_HOLD');process.exitCode=2}
}
