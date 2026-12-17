// Isolated local filesystem and synthetic read tests; never reads canonical env/runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,chmod,rm,writeFile,readFile,lstat,symlink,link,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseInitialStage,requireLocalExecution,selectCanonicalEnvironment,openPrivateStore,
  readProtectedFile,assertApprovedCheckout,runInitialCli,materializeInitialResult,
} from './b00105-initial-cli.mjs';
import { B005_SOURCE_FILES,buildInitialSourceManifest,initialSourcePlan } from './b00105-initial-orchestration.mjs';
import { B005_BATCH,b005Admission } from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';
const owner={uid:process.getuid(),gid:process.getgid()};
async function temporary(fn){
  const directory=await mkdtemp(join(tmpdir(),'b00105-cli-fixture-'));await chmod(directory,0o700);
  try{return await fn(directory);}finally{await rm(directory,{recursive:true,force:true});}
}
test('strict stages and process-only opt-in fail closed before runtime I/O',async()=>{
  for(const value of [[],['activate'],['register','--env-file','/tmp/env'],['claim','extra']])assert.throws(()=>parseInitialStage(value),/CLI_STAGE_REQUIRED/);
  assert.equal(parseInitialStage(['show-plan']),'show-plan');
  assert.throws(()=>requireLocalExecution('register',{}),/EXECUTION_DISABLED/);
  await assert.rejects(runInitialCli(['register'],{}),/EXECUTION_DISABLED/); // no file or network is touched.
  const text=['NODE_ENV=development','APP_ENV=development','AI_TASK_DEV_BATCH_RECOVERY_ENABLED=true',
    'AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID='+B005_BATCH,'AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID=gpt02-dev-recovery',
    'AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED=true','AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID=fixture-only-b005',
    'AI_TASK_BRIDGE_TOKEN=synthetic-literal-$(not-executed)','AI_TASK_DEV_BATCH_RECOVERY_TOKEN=never-selected',
    'DATABASE_URL=never-selected','AI_TASK_DEV_B00105_INITIAL_EXECUTE=true'].join('\n');
  const selected=selectCanonicalEnvironment(text,{});
  assert.equal(b005Admission(selected),'fixture-only-b005');
  assert.equal(selected.AI_TASK_DEV_B00105_INITIAL_EXECUTE,undefined);
  assert.equal(selected.AI_TASK_DEV_BATCH_RECOVERY_TOKEN,undefined);assert.equal(selected.DATABASE_URL,undefined);
  assert.equal(selected.AI_TASK_BRIDGE_TOKEN,'synthetic-literal-$(not-executed)');
  assert.equal(selectCanonicalEnvironment(text,{AI_TASK_DEV_B00105_INITIAL_EXECUTE:'true'}).AI_TASK_DEV_B00105_INITIAL_EXECUTE,'true');
  assert.throws(()=>selectCanonicalEnvironment(text+'\nNODE_ENV=production',{}),/ENV_DUPLICATE_KEY/);
});
test('private journal is durable, atomic, exact0600 and refuses unsafe destinations',async()=>temporary(async directory=>{
  const store=await openPrivateStore(directory,{owner});
  assert.equal(await store.readState(),null);
  await store.writeState({version:1,phase:'CLAIM_REQUESTED'});
  await store.writeState({version:1,phase:'CLAIMED',privateSyntheticLease:'synthetic-only'});
  const restarted=await openPrivateStore(directory,{owner});
  assert.deepEqual(await restarted.readState(),{version:1,phase:'CLAIMED',privateSyntheticLease:'synthetic-only'});
  assert.equal((await lstat(join(directory,'state.json'))).mode&0o7777,0o600);
  assert.deepEqual((await readdir(directory)).filter(x=>x.endsWith('.tmp')),[]);
  await assert.rejects(store.write('../outside.json',{}),/FILENAME_INVALID/);
  await writeFile(join(directory,'other.json'),'unchanged',{mode:0o600});
  await symlink(join(directory,'other.json'),join(directory,'unsafe.json'));
  await assert.rejects(store.write('unsafe.json',{changed:true}),/PROTECTED_FILE_REQUIRED/);
  assert.equal(await readFile(join(directory,'other.json'),'utf8'),'unchanged');
  await chmod(join(directory,'state.json'),0o640);
  await assert.rejects(store.readState(),/PROTECTED_FILE_REQUIRED/);
}));
test('exclusive lock rejects concurrent and stale owners without deleting their lock',async()=>temporary(async directory=>{
  const store=await openPrivateStore(directory,{owner});let release,started;
  const ready=new Promise(resolve=>{started=resolve;});
  const held=new Promise(resolve=>{release=resolve;});
  const first=store.withLock(async()=>{started();await held;return 'done';});
  await ready;await assert.rejects(store.withLock(async()=>assert.fail()),/LOCK_RECONCILE/);
  assert.equal((await lstat(join(directory,'coordinator.lock'))).mode&0o7777,0o600);
  release();assert.equal(await first,'done');
  await writeFile(join(directory,'coordinator.lock'),'synthetic stale owner',{mode:0o600});
  await assert.rejects(store.withLock(async()=>assert.fail()),/LOCK_RECONCILE/);
  assert.equal(await readFile(join(directory,'coordinator.lock'),'utf8'),'synthetic stale owner');
}));
test('regular protected inputs reject symlink, hardlink, special mode and wrong owner',async()=>temporary(async directory=>{
  const file=join(directory,'input.json');await writeFile(file,'{}',{mode:0o600});
  assert.equal(await readProtectedFile(file,100,owner),'{}');
  await symlink(file,join(directory,'alias.json'));
  await assert.rejects(readProtectedFile(join(directory,'alias.json'),100,owner),/PROTECTED_FILE_REQUIRED/);
  await link(file,join(directory,'hardlink.json'));
  await assert.rejects(readProtectedFile(file,100,owner),/PROTECTED_FILE_REQUIRED/);
  await rm(join(directory,'hardlink.json'));
  await chmod(file,0o4600);
  await assert.rejects(readProtectedFile(file,100,owner),/PROTECTED_FILE_REQUIRED/);
  await chmod(file,0o600);
  await assert.rejects(readProtectedFile(file,100,{...owner,uid:owner.uid+1}),/PROTECTED_FILE_REQUIRED/);
  await chmod(directory,0o2700);
  await assert.rejects(openPrivateStore(directory,{owner}),/PROTECTED_DIRECTORY_REQUIRED/);
  await chmod(directory,0o700);
}));
function syntheticRead({data='{}',size=2,after={},current={},regular=true}={}){
  const baseline={dev:1n,ino:10n,mode:0o100600n,nlink:1n,uid:BigInt(owner.uid),gid:BigInt(owner.gid),
    size:BigInt(size),mtimeNs:1000n,ctimeNs:1000n,isFile:()=>regular};
  const bytes=Buffer.from(data);let position=0,stats=0,inspections=0,closed=false,opened=0,largestBuffer=0;
  return {
    io:{inspect:async()=>({...baseline,...(++inspections===1?{}:current)}),openFile:async()=>{
      opened++;return {stat:async()=>({...baseline,...(++stats===1?{}:after)}),
        read:async(buffer,offset,length)=>{largestBuffer=Math.max(largestBuffer,buffer.length);const part=bytes.subarray(position,position+length);part.copy(buffer,offset);position+=part.length;return {bytesRead:part.length};},
        close:async()=>{closed=true;}};
    }},
    inspect:()=>({closed,opened,largestBuffer,readBytes:position}),
  };
}
test('protected read is bounded and rejects in-place changes or post-read pathname replacement',async()=>{
  const stable=syntheticRead();assert.equal(await readProtectedFile('synthetic',8,owner,stable.io),'{}');assert.equal(stable.inspect().closed,true);
  for(const alteration of [{after:{mtimeNs:1001n,ctimeNs:1001n}},{current:{ino:11n}},{current:{size:3n}},{after:{mode:0o100640n}}]){
    const f=syntheticRead(alteration);await assert.rejects(readProtectedFile('synthetic',8,owner,f.io),/PROTECTED_FILE_CHANGED/);assert.equal(f.inspect().closed,true);
  }
  for(const when of ['open','after-read']){
    const f=syntheticRead(),inspect=f.io.inspect;let inspections=0;
    const removed=()=>{throw Object.assign(Error('synthetic removal'),{code:'ENOENT'});};
    if(when==='open')f.io.openFile=async()=>removed();
    else f.io.inspect=async(...args)=>++inspections===2?removed():inspect(...args);
    await assert.rejects(readProtectedFile('synthetic',8,owner,f.io),/PROTECTED_FILE_CHANGED/);
  }
  const growing=syntheticRead({data:'unbounded-growing-fixture',size:2});
  await assert.rejects(readProtectedFile('synthetic',3,owner,growing.io),/PROTECTED_FILE_REQUIRED/);
  assert.equal(growing.inspect().readBytes,4);assert.equal(growing.inspect().largestBuffer,4);assert.equal(growing.inspect().closed,true);
  const fifo=syntheticRead({regular:false});
  await assert.rejects(readProtectedFile('synthetic',8,owner,fifo.io),/PROTECTED_FILE_REQUIRED/);
  assert.equal(fifo.inspect().opened,0);
});
test('reviewed checkout binds all worker dependencies and coordinator files to clean exact HEAD',async()=>{
  const commit='a'.repeat(40),files=Object.fromEntries(B005_SOURCE_FILES.map(path=>[path,'// synthetic '+path+'\n']));
  const manifest=buildInitialSourceManifest(commit,files);
  const plan=initialSourcePlan({sourceCommit:commit,node:'C:\\Program Files\\nodejs\\node.exe',admissionId:'fixture-only-b005',manifest});
  const calls=[];
  const git=(_binary,args)=>{calls.push(args);return args[0]==='rev-parse'?commit+'\n':'';};
  const readSource=async path=>Buffer.from(files[B005_SOURCE_FILES.find(relative=>path.endsWith(relative))]);
  await assertApprovedCheckout(plan,{git,readSource});
  for(const command of ['ls-files','diff']){
    const args=calls.find(value=>value[0]===command);
    for(const file of [...B005_SOURCE_FILES,'scripts/dev/b00105-initial-orchestration.mjs','scripts/dev/b00105-initial-cli.mjs'])assert.ok(args.includes(file));
  }
  await assert.rejects(assertApprovedCheckout(plan,{git:()=> 'b'.repeat(40),readSource}),/REVIEWED_CHECKOUT_REQUIRED/);
  await assert.rejects(assertApprovedCheckout(plan,{git:(_b,args)=>{if(args[0]==='diff')throw Error('synthetic dirty source');return commit;},readSource}),/REVIEWED_CHECKOUT_REQUIRED/);
  await assert.rejects(assertApprovedCheckout(plan,{git,readSource:async()=>Buffer.from('changed')}),/REVIEWED_CHECKOUT_REQUIRED/);
  const wrongBlob=structuredClone(plan);wrongBlob.manifest.files[0].gitBlob='b'.repeat(40);
  await assert.rejects(assertApprovedCheckout(wrongBlob,{git,readSource}),/REVIEWED_CHECKOUT_REQUIRED/);
});

test('artifact read distinguishes absence from an existing JSON null and never overwrites the latter',async()=>temporary(async directory=>{
  const store=await openPrivateStore(directory,{owner});
  assert.deepEqual(await store.readEntry('claim-result.json'),{found:false});
  await store.write('claim-result.json',null);
  assert.deepEqual(await store.readEntry('claim-result.json'),{found:true,value:null});
  const file=join(directory,'claim-result.json'),before=await readFile(file,'utf8');
  await assert.rejects(store.withLock(()=>materializeInitialResult(store,'claim',{
    stage:'NORMAL_LEASE_HELD',phase1:{fixed:'synthetic instruction'},
  })),/PRIVATE_ARTIFACT_MISMATCH/);
  assert.equal(await readFile(file,'utf8'),before);
  assert.deepEqual(await store.readEntry('phase1-instruction.json'),{found:false});
}));
