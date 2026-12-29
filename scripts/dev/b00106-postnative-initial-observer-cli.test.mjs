import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,statSync,
  existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {observePostnativeInitial} from './b00106-postnative-initial-observer-cli.mjs';
import {fixtureEvidence} from './b00106-postnative-observer-fixture.mjs';
import {POSTNATIVE_OBSERVED_FILES} from './b00106-postnative-initial-observer.mjs';
import {POSTNATIVE_OLD_FILE_HASHES} from './b00106-postnative-dell-stage.mjs';
import {gen} from './b00106-postnative-generation-test-fixture.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const names={
 'initial-instruction.json':'instructionBytes',
 'handoff-seal.json':'sealBytes',
 'initial-native-intent.json':'nativeIntentBytes',
 'initial-native.stdout.json':'rawBytes',
 'initial-native.capture.json':'captureBytes',
 'initial-native.receipt.json':'nativeReceiptBytes',
 'initial-intent.json':'qaIntentBytes',
 'original.json':'originalBytes',
 'attempt1.json':'artifactBytes'
};
async function disk(){
 const f=await fixtureEvidence();
 const dir=mkdtempSync(join(tmpdir(),'b006-postnative-independent-')),
   op=join(dir,'new-generation'),out=join(dir,'independent-observation');
 mkdirSync(op,{mode:0o700});
 const old={};
 for(const [name,prop] of Object.entries(names)){
  writeFileSync(join(op,name),f.input[prop],{mode:0o600});
  old[name]=sha(f.input[prop]);
 }
 const input=f.input;
 const qa=JSON.parse(input.artifactBytes.toString('utf8'));
 let calls=0;
 const probe=async()=>{calls++;
  return {status:65,signal:null,error:undefined,
   stdout:JSON.stringify({
    kind:'B00106_POSTNATIVE_GENERATION_QA_OBSERVED',
    generationId:gen,newOperationDir:op,cached:true,exitCode:65,
    artifact:{kind:'B00106_QA_FAILURE',failureCode:'JSON_PARSE_ERROR',
      recordedAt:qa.recordedAt},
    artifactSha256:sha(input.artifactBytes),
    originalSha256:sha(input.originalBytes),
    forensicCachedReadback:true,noNewEffect:true,
    originalOperationDirUnchanged:true
   })+'\n'};
 };
 const opts={generationId:gen,operationDir:op,outputRoot:out,
  platform:'win32',env:{AI_TASK_DEV_B00106_INDEPENDENT_OBSERVER_EXECUTE:'true'},
  now:()=>f.now,readOldHashes:async()=>({...POSTNATIVE_OLD_FILE_HASHES}),
  checkSource:async()=>{},checkOperationPath:()=>true,probe};
 return {dir,op,out,opts,old,get calls(){return calls}};
}
test('independent observer measures cached QA OS 65 and seals a single NO_GO receipt outside generation',async()=>{
 const t=await disk();try{
  const r=await observePostnativeInitial(t.opts);
  assert.equal(r.kind,undefined);
  assert.equal(r.stage,'B00106_POSTNATIVE_INDEPENDENT_QA_OBSERVED');
  assert.equal(r.generationId,gen);assert.equal(r.independentOsChildExit,65);
  assert.equal(r.grantsResult,false);assert.equal(r.grantsAck,false);
  assert.equal(r.releaseDecision,'NO_GO');
  assert.equal(t.calls,1);
  const receipt=join(t.out,gen+'.json');
  const j=JSON.parse(readFileSync(receipt));
  assert.equal(j.releaseDecision,'NO_GO');
  assert.equal(j.nativeToolChildExitVerified,false);
  assert.equal(j.actualIndependentQaExitCode,65);
  if(process.platform==='win32'){
    const acl=execFileSync('icacls.exe',[receipt],{encoding:'utf8'});
    assert.doesNotMatch(acl,/CodexSandboxUsers|BUILTIN\\Users|Everyone|Authenticated Users/i);
    const protectedAcl=execFileSync('powershell.exe',[
      '-NoProfile','-NonInteractive','-Command',
      '(Get-Acl -LiteralPath '+JSON.stringify(receipt)+').AreAccessRulesProtected'
    ],{encoding:'utf8'}).trim();
    assert.equal(protectedAcl.toLowerCase(),'true');
  }else assert.equal(statSync(receipt).mode&0o777,0o600);
  assert.deepEqual(readdirSync(t.op).sort(),POSTNATIVE_OBSERVED_FILES.slice().sort());
  for(const [n,h] of Object.entries(t.old))assert.equal(sha(readFileSync(join(t.op,n))),h);
  await assert.rejects(observePostnativeInitial(t.opts),/EEXIST|B00106_INDEPENDENT_OBSERVER_/);
  assert.equal(t.calls,1,'preexisting observation must block any duplicate QA process');
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('observer refuses masked exit 0 even if model says FAILED and QA artifact exits 65',async()=>{
 const t=await disk();try{
  await assert.rejects(observePostnativeInitial({...t.opts,
   probe:async()=>({status:0,stdout:'{}'})}),
   /B00106_INDEPENDENT_OBSERVER_ACTUAL_QA_EXIT65_NOT_OBSERVED/);
  assert.equal(existsSync(t.out),false);
  assert.deepEqual(readdirSync(t.op).sort(),POSTNATIVE_OBSERVED_FILES.slice().sort());
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('observer refuses absent original QA artifact before any probe',async()=>{
 const t=await disk();try{
  const f=join(t.op,'attempt1.json');
  const {unlinkSync}=await import('node:fs');unlinkSync(f);
  await assert.rejects(observePostnativeInitial(t.opts),
   /B00106_INDEPENDENT_OBSERVER_NATIVE_INITIAL_NOT_COMPLETED_EXACTLY_ONCE/);
  assert.equal(t.calls,0);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('observer rejects post-probe file mutation and never writes a receipt',async()=>{
 const t=await disk();try{
  const src=t.opts.probe;
  t.opts.probe=async args=>{
   const res=await src(args);
   writeFileSync(join(t.op,'attempt1.json'),Buffer.from('changed file'));
   return res;
  };
  await assert.rejects(observePostnativeInitial(t.opts),
   /B00106_INDEPENDENT_OBSERVER_QA_PROBE_MODIFIED_NATIVE_OR_QA_FILE/);
  assert.equal(existsSync(t.out),false);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});
test('observer denies missing explicit independent flag or changed generation',async()=>{
 const t=await disk();try{
  await assert.rejects(observePostnativeInitial({...t.opts,env:{}}),
   /B00106_INDEPENDENT_OBSERVER_EXECUTION_DISABLED/);
  await assert.rejects(observePostnativeInitial({...t.opts,
   generationId:'00000000-0000-4000-8000-000000000777'}),
   /B00106_INDEPENDENT_OBSERVER_ACTUAL_GENERATION_DIRECTORY_MISMATCH/);
  assert.equal(t.calls,0);
 }finally{rmSync(t.dir,{recursive:true,force:true});}
});

test('independent cached QA probe uses only pinned PowerShell args and removes every secret',async()=>{
 const {realCachedQaProbe}=await import('./b00106-postnative-initial-observer-cli.mjs');
 const {preparePostnativeGeneration,canonicalBytes}=await import('./b00106-postnative-generation-contract.mjs');
 const {fixture}=await import('./b00106-postnative-generation-test-fixture.mjs');
 const f=fixture(),at=Date.parse('2026-12-03T17:12:00Z');
 const prepared=preparePostnativeGeneration({
  claimBytes:canonicalBytes(f.claim),readbackBytes:canonicalBytes(f.readback),
  rootReleaseBytes:canonicalBytes(f.release),planBytes:canonicalBytes(f.plan),now:at
 });
 let calls=0;
 const output=await realCachedQaProbe({
  instruction:prepared.instruction,operationDir:'synthetic-safe',
  env:{PATH:'C:\\Node',SYSTEMROOT:'C:\\Windows',TEMP:'C:\\Temp',
   SUPABASE_DATABASE_URL_DEV:'secret-dsn',AI_TASK_BRIDGE_TOKEN:'secret-token',
   OPENAI_API_KEY:'secret-provider-key',DANGEROUS_OVERRIDE:'bad'}
 },{spawnImpl:(command,args,opts)=>{
  calls++;
  assert.equal(command,prepared.instruction.sourcePlan.config.node);
  assert.equal(args[1],'initial');
  assert.equal(args[2],prepared.instruction.generationId);
  assert.match(args[0],/b00106-postnative-cached-qa-probe\.mjs$/);
  assert.equal(opts.shell,false);
  assert.equal(opts.windowsHide,true);
  assert.equal(opts.timeout,30000);
  assert.equal(opts.env.SUPABASE_DATABASE_URL_DEV,undefined);
  assert.equal(opts.env.AI_TASK_BRIDGE_TOKEN,undefined);
  assert.equal(opts.env.OPENAI_API_KEY,undefined);
  assert.equal(opts.env.DANGEROUS_OVERRIDE,undefined);
  assert.equal(opts.env.PATH,'C:\\Node');
  assert.equal(opts.env.AI_TASK_DEV_B00106_POSTNATIVE_CACHED_QA_OBSERVE,'true');
  return {status:65,stdout:'synthetic probe'};
 }});
 assert.equal(output.status,65);assert.equal(calls,1);
});
test('independent cached QA probe never spawns a changed PowerShell wrapper',async()=>{
 const {realCachedQaProbe}=await import('./b00106-postnative-initial-observer-cli.mjs');
 const {preparePostnativeGeneration,canonicalBytes}=await import('./b00106-postnative-generation-contract.mjs');
 const {fixture}=await import('./b00106-postnative-generation-test-fixture.mjs');
 const f=fixture();
 const prep=preparePostnativeGeneration({claimBytes:canonicalBytes(f.claim),
  readbackBytes:canonicalBytes(f.readback),rootReleaseBytes:canonicalBytes(f.release),
  planBytes:canonicalBytes(f.plan),now:Date.parse('2026-12-03T17:12:00Z')});
 const bad={...prep.instruction,qaCommand:{...prep.instruction.qaCommand,
  args:[...prep.instruction.qaCommand.args]}};
 bad.qaCommand.args[5]='C:\\Somewhere\\unauthorized.ps1';
 let invoked=false;
 await assert.rejects(realCachedQaProbe({instruction:bad,operationDir:'synthetic'},
  {spawnImpl:()=>{invoked=true;return {status:65}}}),
  /B00106_INDEPENDENT_OBSERVER_QA_COMMAND_CHANGED/);
 assert.equal(invoked,false);
});
