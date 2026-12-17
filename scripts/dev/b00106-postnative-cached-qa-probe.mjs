#!/usr/bin/env node
// Forensic cached-only CST-DEV B001-06 QA probe, independent of OpenClaw.
// It is safe to inspect AFTER the old lease/root release expired, because it
// MUST find a completed QA initial artifact before invoking the frozen cache.
// No new QA effect, new worker, producer/receiver call, claim or ACK.
import {createHash} from 'node:crypto';
import {lstat,readFile,readdir} from 'node:fs/promises';
import {join,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {POSTNATIVE_DELL_GENERATIONS,POSTNATIVE_FROZEN_FILES} from
 './b00106-postnative-generation-contract.mjs';
import {POSTNATIVE_OBSERVED_FILES} from './b00106-postnative-initial-observer.mjs';
import {checkTrustedSource,actualOldHashes} from './b00106-postnative-qa-child.mjs';
import {POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SOURCE=win32.join('C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-source',POSTNATIVE_SOURCE);
const sha=b=>createHash('sha256').update(b).digest('hex');
const deny=x=>{throw Error('B00106_POSTNATIVE_CACHED_QA_'+x)};
async function safeBytes(p,max=1048576) {
 const stat=await lstat(p,{bigint:true});
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||
    stat.size<1n||stat.size>BigInt(max))deny('UNTRUSTED_FILE');
 const b=await readFile(p);
 const after=await lstat(p,{bigint:true});
 if(BigInt(b.length)!==stat.size||after.ino!==stat.ino||
   after.dev!==stat.dev||after.size!==stat.size||after.mtimeNs!==stat.mtimeNs)
    deny('FILE_CHANGED_DURING_READ');
 return b;
}
const exactNames=()=>POSTNATIVE_OBSERVED_FILES.slice().sort().join('|');
export async function runCachedPostnativeQa({
 generationId,operationDir=win32.join(POSTNATIVE_DELL_GENERATIONS,generationId),
 platform=process.platform,env=process.env,
 checkSource=checkTrustedSource,readOldHashes=actualOldHashes,qaImpl
}={}) {
 if(platform!=='win32'||env.AI_TASK_DEV_B00106_POSTNATIVE_CACHED_QA_OBSERVE!=='true'||
   !UUID.test(generationId??'')||generationId===BRIDGE)
    deny('CACHED_ONLY_PROBE_DISABLED');
 const dir=await lstat(operationDir);
 if(!dir.isDirectory()||dir.isSymbolicLink())deny('UNSAFE_GENERATION_DIR');
 const names=(await readdir(operationDir)).sort();
 if(names.join('|')!==exactNames())deny('NO_PREEXISTING_COMPLETE_NATIVE_AND_QA');
 const ins=JSON.parse((await safeBytes(join(operationDir,'initial-instruction.json'))).toString('utf8'));
 if(ins.kind!=='B00106_POSTNATIVE_GENERATION_INSTRUCTION'||
    ins.phase!=='initial'||ins.generationId!==generationId||
    ins.bridgeJobId!==BRIDGE||ins.sourceCommit!==POSTNATIVE_SOURCE||
    (operationDir!==ins.operationDir&&
     operationDir===win32.join(POSTNATIVE_DELL_GENERATIONS,generationId)))
    deny('GENERATION_REPLAY_OR_SCOPE_CHANGED');
 const initialIntent=JSON.parse((await safeBytes(join(operationDir,'initial-intent.json'))).toString('utf8'));
 const nativeIntent=JSON.parse((await safeBytes(join(operationDir,'initial-native-intent.json'))).toString('utf8'));
 const qa=JSON.parse((await safeBytes(join(operationDir,'attempt1.json'))).toString('utf8'));
 const original=await safeBytes(join(operationDir,'original.json'));
 if(initialIntent.kind!=='B00106_INITIAL_INTENT'||initialIntent.operationId!==BRIDGE||
    initialIntent.sourceCommit!==POSTNATIVE_SOURCE||
    nativeIntent.kind!=='B00106_POSTNATIVE_NATIVE_ONCE_INTENT'||
    nativeIntent.generationId!==generationId||nativeIntent.phase!=='initial'||
    qa.kind!=='B00106_QA_FAILURE'||qa.operationId!==BRIDGE||
    qa.sourceCommit!==POSTNATIVE_SOURCE||qa.exitCode!==65||
    qa.failureCode!=='JSON_PARSE_ERROR'||qa.inputSha256!==sha(original))
    deny('CACHED_QA_FILE_ALREADY_CHANGED');
 await readOldHashes(); // Includes the exact protected old seven-file baseline.
 await checkSource(ins); // Includes the root-reviewed tool commit and frozen SHA.
 const snapshot=Object.fromEntries(await Promise.all(names.map(async name=>
   [name,sha(await safeBytes(join(operationDir,name)))])));
 if(!qaImpl){
   const srcPath=join(SOURCE,'scripts','dev','b00106-qa-operation.mjs');
   const src=await safeBytes(srcPath);
   if(sha(src)!==POSTNATIVE_FROZEN_FILES[1].sha256)
      deny('FROZEN_QA_SOURCE_SHA_CHANGED');
   const mod=await import(pathToFileURL(srcPath).href);
   if(typeof mod.runB006Qa!=='function')deny('FROZEN_QA_EXPORT_CHANGED');
   qaImpl=mod.runB006Qa;
 }
 const r=await qaImpl({root:operationDir,operationId:BRIDGE,
   sourceCommit:POSTNATIVE_SOURCE,phase:'initial'});
 if(r.cached!==true||r.exitCode!==65||
   r.artifact?.kind!=='B00106_QA_FAILURE'||
   r.artifact?.failureCode!=='JSON_PARSE_ERROR'||
   r.artifactSha256!==snapshot['attempt1.json']||
   r.originalSha256!==snapshot['original.json'])
    deny('NONCACHED_QA_EFFECT_DENIED');
 if((await readdir(operationDir)).sort().join('|')!==names.join('|'))
    deny('FORENSIC_QA_CREATED_FILES');
 for(const name of names){
   if(sha(await safeBytes(join(operationDir,name)))!==snapshot[name])
      deny('FORENSIC_QA_CHANGED_FILE');
 }
 await checkSource(ins);
 return {...r,kind:'B00106_POSTNATIVE_GENERATION_QA_OBSERVED',
   generationId,newOperationDir:operationDir,
   originalOperationDirUnchanged:true,
   forensicCachedReadback:true,noNewEffect:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==4||process.argv[2]!=='initial')
    deny('CLI_ARGUMENTS_INVALID');
  const r=await runCachedPostnativeQa({generationId:process.argv[3]});
  process.stdout.write(JSON.stringify(r)+'\n');
  process.exitCode=r.exitCode;
 }catch(e){
  process.stderr.write(JSON.stringify({stage:'B00106_POSTNATIVE_CACHED_QA_BLOCKED',
   error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?
     e.message:'B00106_POSTNATIVE_CACHED_QA_UNCERTAIN'})+'\n');
  process.exitCode=70;
 }
}
