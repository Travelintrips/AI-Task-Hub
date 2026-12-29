import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,stat,writeFile,readdir,unlink,symlink,link} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {B006_JSON,B006_RETIRED_OPERATION,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

const child=fileURLToPath(new URL('./b00106-local-qa-executor.mjs',import.meta.url));
const sourceCommit='6'.repeat(40);
async function fixture(t){
 if(process.platform!=='linux'){t.skip('Linux VPS candidate');return null}
 const root=await mkdtemp(join(tmpdir(),'b00106-full-local-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const operationId=randomUUID();
 function run(phase,{env={},id=operationId,commit=sourceCommit,path=root,disposable=true}={}){
  const p=spawnSync(process.execPath,[child,path,id,commit,phase],{
   shell:false,timeout:10000,maxBuffer:65536,
   env:{TMPDIR:tmpdir(),...(disposable?{NODE_ENV:'test',B00106_QA_CHILD_FIXTURE:'true',
      B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true'}:{}),...env}
  });
  assert.ifError(p.error);assert.equal(p.signal,null,p.stderr.toString());
  const out=p.stdout.toString();
  return {status:p.status,result:out?JSON.parse(out):null,stderr:p.stderr.toString()};
 }
 return {root,operationId,run};
}
function noAuthority(r){
 assert.equal(r.sourceOnly,true);assert.equal(r.modelInvocationRequired,false);
 for(const k of ['processExitAuthenticated','independentOriginAuthenticated','independentDbAuthenticated',
    'grantsClaim','grantsExecution','grantsAck'])assert.equal(r[k],false,k);
}
async function completed(t){
 const f=await fixture(t);if(!f)return;
 assert.equal(f.run('initial').status,65);assert.equal(f.run('execute').status,0);
 return f;
}
test('Linux actual exits 65 -> 0 with local plan and separate process readback, without legacy model format',async t=>{
 const f=await fixture(t);if(!f)return;
 const failed=f.run('initial');assert.equal(failed.status,65);noAuthority(failed.result);
 const original=await readFile(join(f.root,'original.json')),failure=await readFile(join(f.root,'attempt1.json'));
 assert.equal(failed.result.artifactSha256,evidenceHash(failure));
 const done=f.run('execute');assert.equal(done.status,0);noAuthority(done.result);
 assert.equal(done.result.effectPerformed,true);assert.equal(done.result.result.effectCount,1);
 const plan=JSON.parse(await readFile(join(f.root,'local-plan.json'),'utf8'));
 assert.equal(plan.kind,'B00106_LOCAL_QA_PLAN');
 assert.equal(plan.action,'STRIP_UTF8_BOM_TO_NEW_FILE');
 assert.deepEqual(await readFile(join(f.root,'local-repaired.json')),Buffer.from(B006_JSON));
 for(const name of ['solution.json','repair-intent.json','attempt2.json','repaired.json'])
  assert.ok(!(await readdir(f.root)).includes(name));
 const before=await stat(join(f.root,'local-repaired.json'));
 const readback=f.run('inspect');assert.equal(readback.status,0);noAuthority(readback.result);
 assert.equal(readback.result.kind,'B00106_LOCAL_QA_READBACK');
 assert.equal(readback.result.resultSha256,done.result.resultSha256);
 assert.equal(readback.result.failureArtifactSha256,evidenceHash(failure));
 const replay=f.run('execute');assert.equal(replay.status,0);assert.equal(replay.result.cached,true);
 assert.equal(replay.result.effectPerformed,false);
 assert.equal(replay.result.resultSha256,readback.result.resultSha256);
 assert.equal((await stat(join(f.root,'local-repaired.json'))).mtimeMs,before.mtimeMs);
 assert.deepEqual(await readFile(join(f.root,'original.json')),original);
 assert.deepEqual(await readFile(join(f.root,'attempt1.json')),failure);
});
test('partial intent and foreign or legacy state are blocked without another effect',async t=>{
 const f=await fixture(t);if(!f)return;assert.equal(f.run('initial').status,65);
 await writeFile(join(f.root,'local-plan.json'),'partial',{mode:0o600});
 for(const phase of ['initial','execute','inspect'])assert.equal(f.run(phase).status,70);
 assert.deepEqual(await readFile(join(f.root,'local-plan.json')),Buffer.from('partial'));
 assert.ok(!(await readdir(f.root)).includes('local-repaired.json'));
});
test('readback and cached replay reject modified plan, intent, result, input or output',async t=>{
 const f=await completed(t);if(!f)return;
 for(const file of ['local-plan.json','local-repair-intent.json','local-result.json','original.json','attempt1.json','local-repaired.json']){
  const p=join(f.root,file),prior=await readFile(p);
  await writeFile(p,Buffer.concat([prior,Buffer.from(' ')]));
  assert.equal(f.run('inspect').status,70,file);assert.equal(f.run('execute').status,70,file);
  await writeFile(p,prior);
 }
 assert.equal(f.run('inspect').status,0);
});
test('readback denies symlink and hardlink substitution',async t=>{
 const f=await completed(t);if(!f)return;
 const p=join(f.root,'local-result.json'),prior=await readFile(p);
 await unlink(p);await symlink(join(f.root,'local-plan.json'),p);
 assert.equal(f.run('inspect').status,70);await unlink(p);
 await writeFile(p,prior,{mode:0o600});
 const copy=join(f.root,'local-result.json.copy');
 await link(p,copy);assert.equal(f.run('inspect').status,70);
 await unlink(copy);assert.equal(f.run('inspect').status,0);
});
test('no live invocation, retired operation, different source or different operation may use fixture evidence',async t=>{
 const f=await fixture(t);if(!f)return;
 assert.equal(f.run('initial',{disposable:false}).status,70);
 assert.equal(f.run('initial',{id:B006_RETIRED_OPERATION}).status,70);
 assert.deepEqual(await readdir(f.root),[]);
 assert.equal(f.run('initial').status,65);
 assert.equal(f.run('execute',{id:randomUUID()}).status,70);
 assert.equal(f.run('execute',{commit:'7'.repeat(40)}).status,70);
 assert.ok(!(await readdir(f.root)).includes('local-repaired.json'));
});

test('two competing Linux executor processes cannot produce a second repair effect',async t=>{
 const f=await fixture(t);if(!f)return;
 assert.equal(f.run('initial').status,65);
 const before=await readFile(join(f.root,'original.json'));
 function attempt(){
  return new Promise((resolve,reject)=>{
   const p=spawn(process.execPath,[child,f.root,f.operationId,sourceCommit,'execute'],{
    shell:false,timeout:10000,env:{TMPDIR:tmpdir(),NODE_ENV:'test',
     B00106_QA_CHILD_FIXTURE:'true',B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true'}
   });
   let stdout='',stderr='';
   p.stdout.on('data',b=>{stdout+=b.toString()});
   p.stderr.on('data',b=>{stderr+=b.toString()});
   p.on('error',reject);
   p.on('close',(status,signal)=>resolve({status,signal,stdout,stderr}));
  });
 }
 const attempts=await Promise.all([attempt(),attempt()]);
 for(const a of attempts){
  assert.equal(a.signal,null,a.stderr);
  assert.ok([0,70].includes(a.status),a.stderr);
 }
 const successes=attempts.filter(a=>a.status===0).map(a=>JSON.parse(a.stdout));
 assert.equal(successes.filter(a=>a.effectPerformed===true).length,1);
 for(const a of successes)noAuthority(a);
 const readback=f.run('inspect');assert.equal(readback.status,0);noAuthority(readback.result);
 assert.equal(readback.result.result.effectCount,1);
 assert.deepEqual(await readFile(join(f.root,'original.json')),before);
 assert.deepEqual(await readFile(join(f.root,'local-repaired.json')),Buffer.from(B006_JSON));
});
