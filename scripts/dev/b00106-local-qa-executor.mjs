#!/usr/bin/env node
// Unmounted Linux QA candidate. No network, credentials, model, ledger,
// claim or ACK. It may only touch a private disposable fixture directory.
import {constants} from 'node:fs';
import {lstat,open,realpath,readdir} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {runB006Qa} from './b00106-qa-operation.mjs';
import {selectB00106LocalQaRepair} from '../../artifacts/api-server/src/lib/b00106-local-qa-plan.mjs';
import {B006_JSON,canonicalJson,evidenceHash,requireB006ExecutableOperation} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

const fail=s=>{throw Error('B00106_LOCAL_EXECUTOR_'+s)};
const initialFiles=['initial-intent.json','original.json','attempt1.json'];
const resultFiles=[...initialFiles,'local-plan.json','local-repair-intent.json','local-repaired.json','local-result.json'];
const bytes=o=>Buffer.from(canonicalJson(o)+'\n');
const flags=()=>({sourceOnly:true,modelInvocationRequired:false,processExitAuthenticated:false,
 independentOriginAuthenticated:false,independentDbAuthenticated:false,
 grantsClaim:false,grantsExecution:false,grantsAck:false});
const sameStat=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.uid===b.uid&&
 a.mode===b.mode&&a.nlink===b.nlink&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const safeFile=s=>s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n&&
 s.uid===BigInt(process.getuid())&&(s.mode&0o077n)===0n&&s.size>0n&&s.size<=32768n;
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===ks.slice().sort().join('|');

async function fixtureRoot(root){
 if(process.platform!=='linux'||process.env.NODE_ENV!=='test'||
    process.env.B00106_QA_CHILD_FIXTURE!=='true'||
    process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true')fail('DISPOSABLE_ONLY');
 if(typeof root!=='string'||root!==resolve(root)||dirname(root)!==await realpath(tmpdir())||
    !/^b00106-full-local-[a-zA-Z0-9_]+$/.test(basename(root)))fail('FIXTURE_ROOT_REQUIRED');
 const s=await lstat(root);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||
    (s.mode&0o077)!==0||await realpath(root)!==root)fail('UNSAFE_ROOT');
 return root;
}
async function inventory(root){
 return (await readdir(root)).sort().join('|');
}
const namesKey=names=>names.slice().sort().join('|');
async function read(root,name){
 const path=join(root,name),before=await lstat(path,{bigint:true});
 if(!safeFile(before))fail('UNSAFE_FILE');
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const opened=await fd.stat({bigint:true});
  if(!safeFile(opened)||!sameStat(before,opened))fail('FILE_CHANGED');
  const b=await fd.readFile(),after=await fd.stat({bigint:true});
  if(b.length!==Number(opened.size)||!sameStat(opened,after)||
     !sameStat(after,await lstat(path,{bigint:true})))fail('FILE_CHANGED');
  return b;
 }finally{await fd.close()}
}
async function writeNew(root,name,data){
 // An existing name (even with identical bytes) is never another write.
 const fd=await open(join(root,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{await fd.writeFile(data);await fd.sync()}finally{await fd.close()}
 const dir=await open(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{await dir.sync()}finally{await dir.close()}
}
async function initial(root,operationId,sourceCommit){
 const input=await read(root,'original.json'),failure=await read(root,'attempt1.json');
 const plan=selectB00106LocalQaRepair({operationId,sourceCommit,inputBytes:input,failureBytes:failure});
 const expected=bytes({kind:'B00106_INITIAL_INTENT',operationId,sourceCommit,inputSha256:plan.inputSha256});
 if(!(await read(root,'initial-intent.json')).equals(expected))fail('INITIAL_INTENT_CHANGED');
 const failureTime=JSON.parse(failure.toString('utf8')).recordedAt;
 return {input,failure,plan,planBytes:bytes(plan),failureTime};
}
function repairIntent(p){
 return {kind:'B00106_LOCAL_QA_REPAIR_INTENT',operationId:p.plan.operationId,
  sourceCommit:p.plan.sourceCommit,planSha256:evidenceHash(p.planBytes),
  inputSha256:p.plan.inputSha256,failureArtifactSha256:p.plan.failureArtifactSha256,
  action:p.plan.action};
}
function resultRecord(p,recordedAt){
 return {kind:'B00106_LOCAL_QA_RESULT',operationId:p.plan.operationId,
  sourceCommit:p.plan.sourceCommit,planSha256:evidenceHash(p.planBytes),
  inputSha256:p.plan.inputSha256,failureArtifactSha256:p.plan.failureArtifactSha256,
  outputSha256:evidenceHash(B006_JSON),action:p.plan.action,validatorExitCode:0,
  effectCount:1,recordedAt};
}
function validateOutput(output){
 try{
  if(!output.equals(Buffer.from(B006_JSON))||
     canonicalJson(JSON.parse(output.toString('utf8')))!==canonicalJson(JSON.parse(B006_JSON)))
   fail('OUTPUT_MISMATCH');
 }catch{fail('OUTPUT_MISMATCH')}
}
async function inspect(root,operationId,sourceCommit){
 if(await inventory(root)!==namesKey(resultFiles))fail('INCOMPLETE_OR_FOREIGN_STATE');
 const p=await initial(root,operationId,sourceCommit);
 const plan=await read(root,'local-plan.json'),intent=await read(root,'local-repair-intent.json');
 if(!plan.equals(p.planBytes)||!intent.equals(bytes(repairIntent(p))))fail('PLAN_OR_INTENT_CHANGED');
 const output=await read(root,'local-repaired.json');validateOutput(output);
 if(!output.equals(p.input.subarray(3)))fail('OUTPUT_NOT_BOUND_TO_INPUT');
 const resultBytes=await read(root,'local-result.json');let result;
 try{result=JSON.parse(resultBytes.toString('utf8'))}catch{fail('RESULT_INVALID')}
 if(!exact(result,Object.keys(resultRecord(p,'')))||typeof result.recordedAt!=='string'||
    !Number.isFinite(Date.parse(result.recordedAt))||
    Date.parse(result.recordedAt)<Date.parse(p.failureTime)||
    !resultBytes.equals(bytes(resultRecord(p,result.recordedAt))))fail('RESULT_CHANGED');
 // Check the same frozen evidence again before returning read-only proof.
 if(!(await read(root,'original.json')).equals(p.input)||
    !(await read(root,'attempt1.json')).equals(p.failure)||
    await inventory(root)!==namesKey(resultFiles))fail('HISTORY_CHANGED');
 return {kind:'B00106_LOCAL_QA_READBACK',...flags(),result,
  resultSha256:evidenceHash(resultBytes),inputSha256:p.plan.inputSha256,
  failureArtifactSha256:p.plan.failureArtifactSha256,
  outputSha256:evidenceHash(output),planSha256:evidenceHash(plan)};
}
export async function runB00106LocalQaCandidate({root,operationId,sourceCommit,phase}={}){
 requireB006ExecutableOperation(operationId);
 if(typeof sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(sourceCommit)||
    !['initial','execute','inspect'].includes(phase))fail('SCOPE_REQUIRED');
 root=await fixtureRoot(root);
 const current=await inventory(root);
 if(phase==='inspect')return inspect(root,operationId,sourceCommit);
 if(phase==='initial'){
  if(current!==''&&current!==namesKey(initialFiles))fail('INCOMPLETE_OR_FOREIGN_STATE');
  if(current!=='')await initial(root,operationId,sourceCommit);
  const r=await runB006Qa({root,operationId,sourceCommit,phase:'initial'});
  await initial(root,operationId,sourceCommit);
  return {...r,kind:'B00106_LOCAL_QA_INITIAL',...flags()};
 }
 if(current===namesKey(resultFiles)){
  const readback=await inspect(root,operationId,sourceCommit);
  return {...readback,kind:'B00106_LOCAL_QA_EXECUTION',exitCode:0,cached:true,effectPerformed:false};
 }
 if(current!==namesKey(initialFiles))fail('INCOMPLETE_OR_FOREIGN_STATE');
 const p=await initial(root,operationId,sourceCommit);
 const repaired=p.input.subarray(3);validateOutput(repaired);
 // No legacy solution format or model receipt. A partial intent is never
 // replayed as a new repair; it requires a separately authorized reconciliation.
 await writeNew(root,'local-plan.json',p.planBytes);
 await writeNew(root,'local-repair-intent.json',bytes(repairIntent(p)));
 if(!(await read(root,'original.json')).equals(p.input)||
    !(await read(root,'attempt1.json')).equals(p.failure))fail('HISTORY_CHANGED');
 await writeNew(root,'local-repaired.json',repaired);
 const result=resultRecord(p,new Date().toISOString());
 await writeNew(root,'local-result.json',bytes(result));
 const readback=await inspect(root,operationId,sourceCommit);
 return {...readback,kind:'B00106_LOCAL_QA_EXECUTION',exitCode:0,cached:false,effectPerformed:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==6)fail('SCOPE_REQUIRED');
  const [root,operationId,sourceCommit,phase]=process.argv.slice(2);
  const r=await runB00106LocalQaCandidate({root,operationId,sourceCommit,phase});
  process.stdout.write(JSON.stringify(r)+'\n');
  process.exitCode=phase==='initial'?65:0;
 }catch(e){
  const reason=/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_LOCAL_EXECUTOR_RECONCILIATION_REQUIRED';
  process.stderr.write(JSON.stringify({error:reason})+'\n');process.exitCode=70;
 }
}
