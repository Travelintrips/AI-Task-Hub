#!/usr/bin/env node
// B006 controlled DEV QA only. Model-selected actions never become shell commands.
import {mkdir,lstat,open,readFile} from 'node:fs/promises';
import {join,resolve,dirname,parse} from 'node:path';
import {pathToFileURL} from 'node:url';
import {B006_INPUT,B006_JSON,B006_EVIDENCE,B006_ACTIONS,scopeFor,evidenceHash,canonicalJson,validateSolutionPlan,requireB006ExecutableOperation} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

const COMMIT=/^[a-f0-9]{40}$/;
const fail=code=>{throw Error(code);};
async function safeDirectory(root) {
  const full=resolve(root),base=parse(full).root;
  let cursor=base;
  for (const part of full.slice(base.length).split(/[\\/]/).filter(Boolean)) {
    cursor=join(cursor,part);
    try {const stat=await lstat(cursor);if (stat.isSymbolicLink() || !stat.isDirectory()) fail('B00106_QA_DIRECTORY_UNSAFE');}
    catch(error) {if(error.code!=='ENOENT')throw error;await mkdir(cursor,{mode:0o700});}
  }
  return full;
}
async function readOnce(path, optional=false) {
  try {
    const before=await lstat(path);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink!==1 || before.size>32768) fail('B00106_QA_FILE_UNSAFE');
    const handle=await open(path,'r');
    try {
      const opened=await handle.stat();
      if (before.dev!==opened.dev || before.ino!==opened.ino || before.size!==opened.size || before.mtimeMs!==opened.mtimeMs) fail('B00106_QA_FILE_CHANGED');
      const bytes=await handle.readFile();
      const after=await handle.stat();
      if (after.size!==opened.size || after.mtimeMs!==opened.mtimeMs) fail('B00106_QA_FILE_CHANGED');
      return bytes;
    } finally {await handle.close();}
  } catch(error) {if(optional&&error.code==='ENOENT')return null;throw error;}
}
async function writeOnce(path, bytes) {
  const expected=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
  let handle;
  try {handle=await open(path,'wx',0o600);await handle.writeFile(expected);await handle.sync();}
  catch(error) {
    if(error.code!=='EEXIST')throw error;
    const existing=await readOnce(path);
    if(!existing.equals(expected))fail('B00106_QA_IMMUTABLE_CONFLICT');
    return false;
  } finally {if(handle)await handle.close();}
  // fsync the directory where supported; Windows files are individually synced above.
  let directory;
  try {directory=await open(dirname(path),'r');await directory.sync();}
  catch(error) {if(!['EISDIR','EPERM','EACCES','EINVAL'].includes(error.code))throw error;}
  finally {if(directory)await directory.close();}
  return true;
}
function decode(bytes) {try{return JSON.parse(bytes.toString('utf8'));}catch{fail('B00106_QA_HISTORY_CORRUPT');}}
function validate(bytes) {
  try {
    const data=JSON.parse(bytes.toString('utf8'));
    if(canonicalJson(data)!==canonicalJson(JSON.parse(B006_JSON)))return {exitCode:65,failureCode:'QA_SCHEMA_MISMATCH',diagnostic:'Fixture schema does not match B001-06.'};
    return {exitCode:0};
  } catch(error) {return {exitCode:65,failureCode:'JSON_PARSE_ERROR',diagnostic:String(error.message).slice(0,1000)};}
}
function scopeAndSource(operationId,sourceCommit) {
  const scope=scopeFor(operationId);if(!COMMIT.test(sourceCommit??''))fail('B00106_QA_SOURCE_REQUIRED');return scope;
}
function verifyFailure(bytes,operationId,sourceCommit) {
  const p=decode(bytes);
  if(p.kind!=='B00106_QA_FAILURE'||p.operationId!==operationId||p.sourceCommit!==sourceCommit||p.inputSha256!==evidenceHash(B006_INPUT)||
      p.exitCode!==65||p.failureCode!=='JSON_PARSE_ERROR'||typeof p.diagnostic!=='string'||!Number.isFinite(Date.parse(p.recordedAt)))fail('B00106_QA_HISTORY_CORRUPT');
  return p;
}
export async function stageB006Solution({root,operationId,sourceCommit,solutionBytes}) {
  const scope=scopeAndSource(operationId,sourceCommit);root=await safeDirectory(root);
  const failure=await readOnce(join(root,'attempt1.json'));verifyFailure(failure,operationId,sourceCommit);
  const solution=decode(Buffer.from(solutionBytes));
  if(canonicalJson(solution)+'\n'!==solutionBytes)fail('B00106_QA_NONCANONICAL_SOLUTION');
  validateSolutionPlan(solution,scope,{sourceCommit},{proofHash:solution.failureProofHash});
  if(!/^[a-f0-9]{64}$/.test(solution.failureProofHash))fail('B00106_QA_SOLUTION_PROOF_REQUIRED');
  await writeOnce(join(root,'solution.json'),solutionBytes);
  return {solutionHash:evidenceHash(solutionBytes)};
}
export async function runB006Qa({root,operationId,sourceCommit,phase,now=()=>new Date().toISOString()}) {
  const scope=scopeAndSource(operationId,sourceCommit);
  if(!['initial','execute'].includes(phase))fail('B00106_QA_PHASE_INVALID');
  root=await safeDirectory(root);
  const inputPath=join(root,'original.json'),failurePath=join(root,'attempt1.json'),outputPath=join(root,'repaired.json'),successPath=join(root,'attempt2.json');
  if(phase==='initial') {
    if(await readOnce(outputPath,true)||await readOnce(successPath,true)||await readOnce(join(root,'solution.json'),true))fail('B00106_QA_ALREADY_ADVANCED');
    const existing=await readOnce(failurePath,true);
    if(existing) {
      const artifact=verifyFailure(existing,operationId,sourceCommit),original=await readOnce(inputPath);
      if(evidenceHash(original)!==artifact.inputSha256)fail('B00106_QA_ORIGINAL_CHANGED');
      return {exitCode:65,cached:true,artifact,artifactSha256:evidenceHash(existing),originalSha256:evidenceHash(original),outputAbsent:true};
    }
    await writeOnce(join(root,'initial-intent.json'),canonicalJson({kind:'B00106_INITIAL_INTENT',operationId,sourceCommit,inputSha256:evidenceHash(B006_INPUT)})+'\n');
    await writeOnce(inputPath,B006_INPUT);
    const input=await readOnce(inputPath),checked=validate(input);
    if(checked.exitCode!==65||checked.failureCode!=='JSON_PARSE_ERROR')fail('B00106_QA_EXPECTED_PARSE_FAILURE_MISSING');
    const artifact={kind:'B00106_QA_FAILURE',operationId,sourceCommit,inputSha256:evidenceHash(input),...checked,recordedAt:now()};
    const bytes=canonicalJson(artifact)+'\n';await writeOnce(failurePath,bytes);
    return {exitCode:65,cached:false,artifact,artifactSha256:evidenceHash(bytes),originalSha256:evidenceHash(input),outputAbsent:true};
  }
  const failure=await readOnce(failurePath),first=verifyFailure(failure,operationId,sourceCommit),input=await readOnce(inputPath);
  if(evidenceHash(input)!==first.inputSha256)fail('B00106_QA_ORIGINAL_CHANGED');
  const solutionBytes=await readOnce(join(root,'solution.json')),solution=decode(solutionBytes);
  validateSolutionPlan(solution,scope,{sourceCommit},{proofHash:solution.failureProofHash});
  if(!/^[a-f0-9]{64}$/.test(solution.failureProofHash)||canonicalJson(solution)+'\n'!==solutionBytes.toString())fail('B00106_QA_SOLUTION_PROOF_REQUIRED');
  const solutionHash=evidenceHash(solutionBytes),intent={kind:'B00106_REPAIR_INTENT',operationId,sourceCommit,solutionHash,action:solution.action,inputSha256:evidenceHash(input)};
  const existing=await readOnce(successPath,true);
  if(existing) {
    const artifact=decode(existing),output=await readOnce(outputPath),recordedIntent=await readOnce(join(root,'repair-intent.json'));
    if(artifact.kind!=='B00106_QA_SUCCESS'||artifact.operationId!==operationId||artifact.sourceCommit!==sourceCommit||artifact.solutionHash!==solutionHash||
        artifact.inputSha256!==first.inputSha256||artifact.outputSha256!==evidenceHash(output)||artifact.outputSha256!==evidenceHash(B006_JSON)||
        artifact.action!==solution.action||artifact.effectCount!==1||artifact.exitCode!==0||!Number.isFinite(Date.parse(artifact.recordedAt))||
        recordedIntent.toString()!==canonicalJson(intent)+'\n')fail('B00106_QA_HISTORY_CORRUPT');
    return {exitCode:0,cached:true,artifact,artifactSha256:evidenceHash(existing),originalSha256:evidenceHash(input),outputSha256:evidenceHash(output),solutionHash,effectPerformed:false};
  }
  // Durable intent precedes the only repair effect; an uncertain return is reconciled by exact bytes.
  await writeOnce(join(root,'repair-intent.json'),canonicalJson(intent)+'\n');
  let repaired;
  if(solution.action===B006_ACTIONS[0]) {
    if(input[0]!==0xef||input[1]!==0xbb||input[2]!==0xbf)fail('B00106_QA_BOM_REQUIRED');
    repaired=input.subarray(3);
  } else if(solution.action===B006_ACTIONS[1]) repaired=Buffer.from(input.toString('utf8').replaceAll('\r\n','\n'));
  else fail('B00106_QA_ACTION_DENIED');
  const checked=validate(repaired);
  if(checked.exitCode!==0)fail('B00106_QA_SOLUTION_DID_NOT_FIX_FAILURE');
  if(evidenceHash(repaired)!==evidenceHash(B006_JSON))fail('B00106_QA_OUTPUT_MISMATCH');
  const effectPerformed=await writeOnce(outputPath,repaired),observed=await readOnce(outputPath);
  if(evidenceHash(await readOnce(inputPath))!==first.inputSha256||validate(observed).exitCode!==0)fail('B00106_QA_POSTCONDITION_FAILED');
  const artifact={kind:'B00106_QA_SUCCESS',operationId,sourceCommit,inputSha256:first.inputSha256,outputSha256:evidenceHash(observed),solutionHash,
    action:solution.action,exitCode:0,effectCount:1,recordedAt:now()};
  const bytes=canonicalJson(artifact)+'\n';await writeOnce(successPath,bytes);
  return {exitCode:0,cached:false,artifact,artifactSha256:evidenceHash(bytes),originalSha256:first.inputSha256,outputSha256:evidenceHash(observed),solutionHash,effectPerformed};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if(process.platform!=='win32'||process.argv.length!==5)fail('B00106_DELL_QA_RUNTIME_REQUIRED');
    const [phase,operationId,sourceCommit]=process.argv.slice(2);scopeAndSource(operationId,sourceCommit);
    requireB006ExecutableOperation(operationId);
    const result=await runB006Qa({phase,operationId,sourceCommit,root:join(B006_EVIDENCE,operationId)});
    process.stdout.write(JSON.stringify(result)+'\n');process.exitCode=result.exitCode;
  } catch(error) {process.stderr.write(JSON.stringify({error:/^B00106_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00106_QA_RECONCILIATION_REQUIRED'})+'\n');process.exitCode=70;}
}
