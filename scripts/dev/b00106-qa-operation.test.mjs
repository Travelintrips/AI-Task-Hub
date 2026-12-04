import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,lstat,symlink,unlink,link} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {runB006Qa,stageB006Solution} from './b00106-qa-operation.mjs';
import {B006_INPUT,B006_JSON,scopeFor,evidenceHash,canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const sourceCommit='6'.repeat(40);
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'b00106-qa-'));t.after(()=>rm(root,{recursive:true,force:true}));return {root,operationId:randomUUID(),sourceCommit};}
function solution(o,action='STRIP_UTF8_BOM_TO_NEW_FILE') {return canonicalJson({kind:'B00106_OPENAI_SOLUTION',...scopeFor(o.operationId),sourceCommit,failureProofHash:'a'.repeat(64),inputSha256:evidenceHash(B006_INPUT),action,rationale:'Synthetic isolated solution fixture.',expectedValidatorExitCode:0})+'\n';}
test('actual JSON.parse failure is repaired once and replay preserves original and output bytes',async t=>{
  const o=await fixture(t),first=await runB006Qa({...o,phase:'initial'});assert.equal(first.exitCode,65);assert.match(first.artifact.diagnostic,/JSON|Unexpected|token/i);
  const original=await readFile(join(o.root,'original.json')),failure=await readFile(join(o.root,'attempt1.json'));
  await stageB006Solution({...o,solutionBytes:solution(o)});
  const done=await runB006Qa({...o,phase:'execute'});assert.equal(done.exitCode,0);assert.equal(done.effectPerformed,true);assert.equal(done.artifact.effectCount,1);
  assert.equal((await readFile(join(o.root,'repaired.json'))).toString(),B006_JSON);
  const stat=await lstat(join(o.root,'repaired.json')),replay=await runB006Qa({...o,phase:'execute'}),after=await lstat(join(o.root,'repaired.json'));
  assert.equal(replay.cached,true);assert.equal(replay.effectPerformed,false);assert.equal(after.mtimeMs,stat.mtimeMs);
  assert.deepEqual(await readFile(join(o.root,'original.json')),original);assert.deepEqual(await readFile(join(o.root,'attempt1.json')),failure);
  await assert.rejects(runB006Qa({...o,phase:'initial'}),/ALREADY_ADVANCED/);
});
test('wrong model action does not silently fall back to a hardcoded repair',async t=>{
  const o=await fixture(t);await runB006Qa({...o,phase:'initial'});await stageB006Solution({...o,solutionBytes:solution(o,'NORMALIZE_LINE_ENDINGS_TO_NEW_FILE')});
  await assert.rejects(runB006Qa({...o,phase:'execute'}),/DID_NOT_FIX_FAILURE/);
  await assert.rejects(readFile(join(o.root,'repaired.json')),error=>error.code==='ENOENT');
});
test('missing, corrupted and changed checkpoint data fail closed without replacing history',async t=>{
  const o=await fixture(t);await assert.rejects(runB006Qa({...o,phase:'execute'}),error=>error.code==='ENOENT');
  await runB006Qa({...o,phase:'initial'});await stageB006Solution({...o,solutionBytes:solution(o)});
  await writeFile(join(o.root,'original.json'),'changed');await assert.rejects(runB006Qa({...o,phase:'execute'}),/ORIGINAL_CHANGED/);
  await assert.rejects(stageB006Solution({...o,solutionBytes:solution(o).replace('isolated','different')}),/IMMUTABLE_CONFLICT/);
});
test('an existing output with the wrong bytes cannot be blessed as a recovered effect',async t=>{
  const o=await fixture(t);await runB006Qa({...o,phase:'initial'});await stageB006Solution({...o,solutionBytes:solution(o)});await writeFile(join(o.root,'repaired.json'),'wrong');
  await assert.rejects(runB006Qa({...o,phase:'execute'}),/IMMUTABLE_CONFLICT/);
});
test('symlink substitution is rejected before reading or writing outside the QA operation',async t=>{
  const o=await fixture(t);await runB006Qa({...o,phase:'initial'});await stageB006Solution({...o,solutionBytes:solution(o)});
  const outside=join(o.root,'outside.txt');await writeFile(outside,'preserve');await unlink(join(o.root,'original.json'));
  try{await symlink(outside,join(o.root,'original.json'))}
  catch(error){
    // Non-elevated Windows processes cannot create symlinks unless Windows
    // Developer Mode or SeCreateSymbolicLinkPrivilege is enabled. This is
    // an OS enforcement, not a QA implementation failure. Linux CI must
    // still create the link and assert our application rejects it.
    if(process.platform==='win32'&&['EPERM','EACCES','ENOTSUP'].includes(error?.code)){
      t.skip('Windows OS refuses unprivileged symlink creation before QA reader');
      return;
    }
    throw error;
  }
  await assert.rejects(runB006Qa({...o,phase:'execute'}),/FILE_UNSAFE/);
  assert.equal((await readFile(outside)).toString(),'preserve');
});
test('hardlink substitution is rejected on Linux and Windows without special privileges',async t=>{
  const o=await fixture(t);await runB006Qa({...o,phase:'initial'});
  await stageB006Solution({...o,solutionBytes:solution(o)});
  const original=join(o.root,'original.json'),hardlink=join(o.root,'extra-hardlink.json');
  const before=await readFile(original);
  await link(original,hardlink);
  await assert.rejects(runB006Qa({...o,phase:'execute'}),/FILE_UNSAFE/);
  assert.deepEqual(await readFile(original),before);
  assert.deepEqual(await readFile(hardlink),before);
});
