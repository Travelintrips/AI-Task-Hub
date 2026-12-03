#!/usr/bin/env node
// PROPOSED B005 QA scenario: actual exit 75 once, then one idempotent completion.
// This is not a business failure and must not run against an unadmitted live job.
import { mkdir,open,readFile,writeFile,unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { B005_SCENARIO,B005_SOURCE,B005_EVIDENCE,b005Command,canonicalJson,evidenceHash } from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
async function existing(path) {try{return await readFile(path,'utf8');}catch(e){if(e.code==='ENOENT')return null;throw e;}}
export async function runControlledProbe({directory,operationId,sourceCommit,node,now=()=>new Date().toISOString()}) {
 if(!uuid.test(operationId??'')||!/^[a-f0-9]{40}$/.test(sourceCommit??''))throw Error('B00105_PROBE_SCOPE_INVALID');
 const command=b005Command({sourceCommit,operationId,node}),commandHash=evidenceHash(command);
 await mkdir(directory,{recursive:true});
 const lockPath=join(directory,operationId+'.lock');
 let lock;
 try{lock=await open(lockPath,'wx',0o600);}catch(e){if(e.code==='EEXIST')throw Error('B00105_PROBE_IN_PROGRESS_RECONCILE');throw e;}
 try{
  const failurePath=join(directory,operationId+'.attempt1.json'),successPath=join(directory,operationId+'.attempt2.json');
  const oldFailure=await existing(failurePath),oldSuccess=await existing(successPath);
  const identity=r=>r?.scenarioId===B005_SCENARIO&&r.operationId===operationId&&r.sourceCommit===sourceCommit&&r.commandHash===commandHash;
  let first;
  if(oldFailure!==null){
   try{first=JSON.parse(oldFailure);}catch{throw Error('B00105_PROBE_HISTORY_INVALID');}
   if(!identity(first)||first.kind!=='B00105_CONTROLLED_FAILURE'||first.attempt!==1||first.exitCode!==75||first.classification!=='TRANSIENT')throw Error('B00105_PROBE_HISTORY_INVALID');
  }
  if(oldSuccess!==null){
   let result;try{result=JSON.parse(oldSuccess);}catch{throw Error('B00105_PROBE_HISTORY_INVALID');}
   if(!first||!identity(result)||result.kind!=='B00105_CONTROLLED_RECOVERY'||result.attempt!==2||result.exitCode!==0||result.firstFailureSha256!==evidenceHash(oldFailure))throw Error('B00105_PROBE_HISTORY_INVALID');
   return {exitCode:0,cached:true,effectPerformed:false,attempt:2,evidenceFile:{path:successPath,sha256:evidenceHash(oldSuccess)},firstFailureSha256:result.firstFailureSha256};
  }
  if(!first){
   const artifact={kind:'B00105_CONTROLLED_FAILURE',scenarioId:B005_SCENARIO,operationId,sourceCommit,command,commandHash,
    attempt:1,classification:'TRANSIENT',code:'CONTROLLED_TRANSIENT_EXIT75',exitCode:75,recordedAt:now()};
   const bytes=canonicalJson(artifact)+'\n';
   await writeFile(failurePath,bytes,{flag:'wx',mode:0o600});
   return {exitCode:75,cached:false,effectPerformed:false,attempt:1,evidenceFile:{path:failurePath,sha256:evidenceHash(bytes)}};
  }
  const artifact={kind:'B00105_CONTROLLED_RECOVERY',scenarioId:B005_SCENARIO,operationId,sourceCommit,command,commandHash,
   attempt:2,exitCode:0,firstFailureSha256:evidenceHash(oldFailure),recordedAt:now()};
  // This immutable artifact is the single bounded QA effect. Never append another one on replay.
  const bytes=canonicalJson(artifact)+'\n';
  await writeFile(successPath,bytes,{flag:'wx',mode:0o600});
  return {exitCode:0,cached:false,effectPerformed:true,attempt:2,evidenceFile:{path:successPath,sha256:evidenceHash(bytes)},firstFailureSha256:artifact.firstFailureSha256};
 }finally{await lock.close();await unlink(lockPath);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [operationId,sourceCommit,...extra]=process.argv.slice(2);
  if(process.platform!=='win32'||extra.length||process.cwd()!==B005_SOURCE+sourceCommit)throw Error('B00105_APPROVED_SOURCE_LOCATION_REQUIRED');
  const result=await runControlledProbe({directory:B005_EVIDENCE,operationId,sourceCommit,node:process.execPath});
  console.log(JSON.stringify(result));process.exitCode=result.exitCode;
 }catch(e){console.error(JSON.stringify({error:/^B00105_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00105_PROBE_RECONCILIATION_REQUIRED'}));process.exitCode=1;}
}
