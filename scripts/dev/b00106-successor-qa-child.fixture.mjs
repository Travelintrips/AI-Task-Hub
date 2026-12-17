// Test-only real OS process exit witness. No OpenClaw invocation, hosted IO,
// credentials or worker authority. The operation is a disposable scratch dir.
import {realpath,lstat} from 'node:fs/promises';
import {dirname,basename,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {runB006Qa} from './b00106-qa-operation.mjs';
import {requireB006ExecutableOperation} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
try{
 if(process.env.NODE_ENV!=='test'||process.env.B00106_QA_CHILD_FIXTURE!=='true'||
    process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true'||process.argv.length!==7)
  throw Error('DISPOSABLE_ONLY');
 const [root,operationId,sourceCommit,phase,recordedAt]=process.argv.slice(2);
 requireB006ExecutableOperation(operationId);
 const path=await realpath(root),temp=await realpath(tmpdir()),s=await lstat(root);
 if(resolve(root).toLowerCase()!==path.toLowerCase()||
    dirname(path).toLowerCase()!==temp.toLowerCase()||!basename(path).startsWith('b00106-full-local-')||
    !s.isDirectory()||s.isSymbolicLink()||!['initial','execute'].includes(phase)||
    !/^[a-f0-9]{40}$/.test(sourceCommit)||!Number.isFinite(Date.parse(recordedAt)))
  throw Error('DISPOSABLE_SCOPE_REQUIRED');
 const result=await runB006Qa({root:path,operationId,sourceCommit,phase,now:()=>recordedAt});
 console.log(JSON.stringify(result));process.exitCode=result.exitCode;
}catch{console.error('B00106_QA_CHILD_FIXTURE_DENIED');process.exitCode=70;}
