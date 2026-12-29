import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {runControlledProbe} from './b00105-controlled-recovery-probe.mjs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';
import {SOURCE,NODE} from './b00105-evidence-fixture.mjs';
async function isolated(fn){const directory=await mkdtemp(join(tmpdir(),'b00105-disposable-'));try{await fn({directory,operationId:randomUUID(),sourceCommit:SOURCE,node:NODE});}finally{await rm(directory,{recursive:true,force:true});}}
test('actual child exits75, recovery exits0, immutable failure is preserved, later invocation is cached',()=>isolated(async config=>{
 const url=new URL('./b00105-controlled-recovery-probe.mjs',import.meta.url).href;
 const source='import {runControlledProbe} from '+JSON.stringify(url)+';const r=await runControlledProbe(JSON.parse(process.argv[1]));console.log(JSON.stringify(r));process.exitCode=r.exitCode;';
 const invoke=()=>spawnSync(process.execPath,['--input-type=module','-e',source,JSON.stringify(config)],{encoding:'utf8'});
 const first=invoke();assert.equal(first.status,75,first.stderr);
 const failed=JSON.parse(first.stdout),bytes=await readFile(failed.evidenceFile.path,'utf8');
 assert.equal(evidenceHash(bytes),failed.evidenceFile.sha256);
 const second=invoke();assert.equal(second.status,0,second.stderr);const recovered=JSON.parse(second.stdout);
 assert.equal(recovered.effectPerformed,true);assert.equal(recovered.firstFailureSha256,evidenceHash(bytes));
 const third=invoke();assert.equal(third.status,0);assert.equal(JSON.parse(third.stdout).cached,true);
 assert.equal(JSON.parse(third.stdout).effectPerformed,false);assert.equal(await readFile(failed.evidenceFile.path,'utf8'),bytes);
 assert.deepEqual((await readdir(config.directory)).sort(),[config.operationId+'.attempt1.json',config.operationId+'.attempt2.json']);
}));
test('concurrent resumed invocations perform at most one completion effect',()=>isolated(async config=>{
 assert.equal((await runControlledProbe(config)).exitCode,75);
 const results=await Promise.allSettled(Array.from({length:8},()=>runControlledProbe(config)));
 assert.equal(results.filter(x=>x.status==='fulfilled'&&x.value.effectPerformed).length,1);
 for(const r of results)if(r.status==='rejected')assert.match(r.reason.message,/IN_PROGRESS_RECONCILE/);else assert.equal(r.value.exitCode,0);
 assert.equal((await readdir(config.directory)).length,2);
}));
test('uncertain lock, corrupt failure, source mismatch and orphan success fail closed without reset',()=>isolated(async config=>{
 const lock=join(config.directory,config.operationId+'.lock');await writeFile(lock,'unknown interrupted operation');
 await assert.rejects(()=>runControlledProbe(config),/IN_PROGRESS_RECONCILE/);assert.equal(await readFile(lock,'utf8'),'unknown interrupted operation');
 await rm(lock);await runControlledProbe(config);
 await assert.rejects(()=>runControlledProbe({...config,sourceCommit:'b'.repeat(40)}),/HISTORY_INVALID/);
 const first=join(config.directory,config.operationId+'.attempt1.json');await writeFile(first,'{broken');
 await assert.rejects(()=>runControlledProbe(config),/HISTORY_INVALID/);
 assert.equal(await readFile(first,'utf8'),'{broken');
}));
