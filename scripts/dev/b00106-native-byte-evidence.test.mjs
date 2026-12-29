import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {verifyNativeByteEvidence} from './b00106-openai-solution-worker.mjs';
import {B006_SOURCE_FILES,sourceManifest} from './b00106-openai-solution-orchestration.mjs';
import {evidenceHash,canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

async function fixture(t,phase='initial'){
  const root=await mkdtemp(join(tmpdir(),'b00106-byte-proof-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const sourceCommit='6'.repeat(40);
  const files=Object.fromEntries(B006_SOURCE_FILES.map(path=>[path,Buffer.from('\uFEFFé\r\n'+path)]));
  for(const [path,bytes] of Object.entries(files)){
    const dest=join(root,...path.split('/'));await mkdir(dirname(dest),{recursive:true});await writeFile(dest,bytes);
  }
  const manifest=sourceManifest(sourceCommit,files),manifestBytes=Buffer.from(canonicalJson(manifest)+'\n');
  const manifestPath=join(root,'source-manifest.json');await writeFile(manifestPath,manifestBytes);
  const solutionBytes='{"rationale":"é"}\n';
  return {phase,operationId:'11111111-1111-4111-8111-111111111111',config:{sourceCommit},
    release:{sourceCommit,releaseHash:'a'.repeat(64)},sourcePlan:{sourceRoot:root,manifestPath,manifest,manifestSha256:evidenceHash(manifestBytes)},
    solutionProof:{solutionBytes,solutionHash:evidenceHash(solutionBytes)},files};
}
test('actual raw byte evidence preserves BOM, UTF8, CRLF, binds scope, and does not execute QA',async t=>{
  const i=await fixture(t),v=await verifyNativeByteEvidence(i);
  assert.equal(v.kind,'B00106_DETERMINISTIC_BYTE_READBACK');
  assert.equal(v.releaseHash,i.release.releaseHash);
  assert.equal(v.operationId,i.operationId);
  assert.equal(v.phase,'initial');
  assert.equal(Object.hasOwn(i,'sourceCommit'),false);
  assert.equal(v.sourceCommit,i.config.sourceCommit);
  assert.equal(v.manifestSha256,i.sourcePlan.manifestSha256);
  assert.deepEqual(v.files,i.sourcePlan.manifest.files);
  assert.equal(v.solution,null);
  assert.notEqual(v.files[0].sha256,evidenceHash(i.files[B006_SOURCE_FILES[0]].toString().replace(/^\uFEFF/,'').replaceAll('\r\n','\n')));
});
test('manifest or source byte drift rejected before native message',async t=>{
  const i=await fixture(t),p=i.sourcePlan.manifestPath;
  await writeFile(p,canonicalJson(i.sourcePlan.manifest)+'\r\n');
  await assert.rejects(verifyNativeByteEvidence(i),/B00106_WORKER_MANIFEST_CHANGED/);
  await writeFile(p,canonicalJson(i.sourcePlan.manifest)+'\n');
  await writeFile(join(i.sourcePlan.sourceRoot,...B006_SOURCE_FILES[0].split('/')),'changed');
  await assert.rejects(verifyNativeByteEvidence(i),/B00106_WORKER_SOURCE_CHANGED/);
});
test('execute requires byte-for-byte staged solution; solve does not read solution',async t=>{
  const i=await fixture(t,'execute'),reads=[];
  let solution=Buffer.from(i.solutionProof.solutionBytes);
  const fs=await import('node:fs/promises');
  const read=async p=>{reads.push(p);return p.endsWith('solution.json')?solution:fs.readFile(p);};
  const proof=await verifyNativeByteEvidence(i,{read});
  assert.equal(proof.solution.sha256,i.solutionProof.solutionHash);
  assert.equal(reads.length,5);
  solution=Buffer.from(i.solutionProof.solutionBytes.replace('\n','\r\n'));
  await assert.rejects(verifyNativeByteEvidence(i,{read}),/B00106_WORKER_SOLUTION_BYTES_CHANGED/);
  reads.length=0;
  const solve=await verifyNativeByteEvidence({...i,phase:'solve'},{read});
  assert.equal(solve.solution,null);assert.equal(reads.length,4);
});
