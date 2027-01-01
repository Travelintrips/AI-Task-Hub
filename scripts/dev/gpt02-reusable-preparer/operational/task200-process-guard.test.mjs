import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
test('Linux process guard requires its own native addon and real cgroup readback',()=>{
 assert.equal(process.platform,'linux');
 const dir=mkdtempSync(join(tmpdir(),'task200-process-guard-test-'));
 try{
  copyFileSync(join(here,'task200-process-guard.mjs'),join(dir,'task200-process-guard.mjs'));
  const url=pathToFileURL(join(dir,'task200-process-guard.mjs')).href;
  const run=(script)=>spawnSync(process.execPath,['--input-type=module','-e',script,url],{encoding:'utf8'});
  let r=run("import assert from 'node:assert/strict'; const m=await import(process.argv[1]); assert.throws(()=>m.assertTask200ProcessNoDump());");
  assert.equal(r.status,0,r.stderr);
  const include=[join(dirname(process.execPath),'../include/node'),'/usr/include/node'].find(x=>existsSync(join(x,'node_api.h')));
  assert.ok(include,'Node-API headers required');
  r=spawnSync('cc',['-Wall','-Wextra','-Werror','-O2','-fPIC','-shared','-I'+include,
   '-o',join(dir,'task200-process-guard.node'),join(here,'task200-process-guard.c')],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  r=run("const m=await import(process.argv[1]); m.assertTask200ProcessNoDump(); console.log('DUMPABLE_ZERO');");
  assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'DUMPABLE_ZERO');
  // The child inherits the actual test cgroup; never inject a fictitious path.
  const cg=/^0::(\/[^\n]*)\n$/.exec(readFileSync('/proc/self/cgroup','utf8'));
  let expected=false;
  if(cg)try{
   const p='/sys/fs/cgroup'+(cg[1]==='/'?'':cg[1]);
   expected=readFileSync(p+'/memory.swap.max','utf8')==='0\n'&&readFileSync(p+'/memory.swap.current','utf8')==='0\n';
  }catch{}
  r=run("import assert from 'node:assert/strict'; const m=await import(process.argv[1]); "+(expected?"m.assertTask200ProcessContainment();":"assert.throws(()=>m.assertTask200ProcessContainment());"));
  assert.equal(r.status,0,r.stderr);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
