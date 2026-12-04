// CST-DEV B001-06: read-only, independent DELL file observations for
// post-native SOLVE and EXECUTE. No OpenClaw invocation, model, lease, DB,
// credentials, signing, receiver ACK or Owner acceptance.
import {constants} from 'node:fs';
import {lstat,open} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {B006_EVIDENCE,B006_BATCH,B006_JOB,B006_WORKER,B006_INPUT,B006_JSON,
 canonicalJson,evidenceHash,scopeFor,validateRelease,projectB006Native,
 b006Command,parseSolver,parseExecution,findProof} from
 '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from
 '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from
 '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {readB00106PostnativeFailureContext} from
 '../../artifacts/api-server/src/lib/b00106-postnative-failure-adapter.mjs';
import {pinnedWorkerSessionKey} from './b00106-openai-solution-worker.mjs';

const deny=x=>{throw Error('B00106_DELL_RECEIVER_READBACK_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const scope=scopeFor(B006_RECLAIM_BRIDGE);
const NAMES={
 solve:['solve-instruction.json','solve-native-intent.json',
  'solve-native.stdout.json','solve-native.capture.json','solve-native.receipt.json',
  'solution.json'],
 execute:['execute-instruction.json','execute-native-intent.json',
  'execute-native.stdout.json','execute-native.capture.json','execute-native.receipt.json',
  'original.json','repaired.json','attempt2.json']
};
const MAX_SIZE=1048576;
async function bounded(path){
 const st=await lstat(path,{bigint:true});
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1n||
    st.size<1n||st.size>BigInt(MAX_SIZE))deny('UNTRUSTED_FILE_METADATA');
 // Windows symlink/link protections + stable open-handle read. A native
 // independent publisher must separately establish DELL OS principal.
 let fd;try{fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW)}
 catch{deny('FILE_OPEN_NOFOLLOW_FAILED')}
 try{
  const before=await fd.stat({bigint:true});
  if(before.ino!==st.ino||before.dev!==st.dev||before.size!==st.size||
     before.mtimeNs!==st.mtimeNs)deny('FILE_CHANGED_BEFORE_READ');
  const content=await fd.readFile(),after=await fd.stat({bigint:true});
  if(BigInt(content.length)!==st.size||before.size!==after.size||
     before.mtimeNs!==after.mtimeNs)deny('FILE_CHANGED_DURING_READ');
  return content;
 }finally{await fd.close()}
}
function json(b){
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))}
 catch{deny('NATIVE_FILE_NOT_UTF8_JSON')}
}
function canonical(b,kind){
 const v=json(b);
 if(!b.equals(Buffer.from(canonicalJson(v)+'\n','utf8')))
   deny('NONCANONICAL_'+kind);
 return v;
}
function exactObject(value,keys){
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).sort().join('|')===[...keys].sort().join('|');
}
function recorded(ins,phase,config,failure,solution){
 if(ins.kind!=='B00106_WORKER_INSTRUCTION'||ins.version!==1||
    ins.phase!==phase||
    ins.batchId!==B006_BATCH||ins.jobKey!==B006_JOB||
    ins.bridgeJobId!==B006_RECLAIM_BRIDGE||
    ins.operationId!==B006_RECLAIM_BRIDGE||
    ins.callbackId!==scope.callbackId||
    ins.config?.sourceCommit!==POSTNATIVE_SOURCE||
    ins.config?.releaseId!==config.releaseId||
    ins.config?.provider!==config.provider||
    ins.config?.model!==config.model||
    ins.config?.node!==config.node||
    ins.openClaw?.agent!==B006_WORKER||
    ins.openClaw?.sessionKey!==pinnedWorkerSessionKey(ins,{
     phase,operationId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE
    })||
    ins.openClaw.timeoutSeconds!==(phase==='solve'?240:300)||
    ins.failureProof?.proofHash!==failure.proofHash||
    ins.resultContract?.release?.releaseHash!==ins.release?.releaseHash||
    ins.resultContract?.sourceCommit!==POSTNATIVE_SOURCE||
    ins.solutionProof?.proofHash!==(phase==='execute'?solution.proofHash:undefined)||
    (phase==='solve'&&ins.solutionProof!==undefined)||
    (phase==='execute'&&canonicalJson(ins.command)!==canonicalJson(
       b006Command({scope,sourceCommit:POSTNATIVE_SOURCE,node:config.node,phase})))||
    (phase==='solve'&&ins.command!==null))
   deny('PINNED_POSTNATIVE_INSTRUCTION_CHANGED');
 validateRelease(ins.release,scope,phase,config);
 if(!Number.isFinite(Date.parse(ins.release.issuedAt))||
    !Number.isFinite(Date.parse(ins.release.leaseExpiresAt))||
    Date.parse(ins.release.issuedAt)>=Date.parse(ins.release.leaseExpiresAt))
   deny('ORIGINAL_LEASE_CHRONOLOGY_INVALID');
}
function matchCapture(ins,phase,bytes){
 const intent=canonical(bytes[phase+'-native-intent.json'],'INTENT');
 const cap=canonical(bytes[phase+'-native.capture.json'],'CAPTURE');
 const shaInstruction=sha(bytes[phase+'-instruction.json']);
 const stdout=bytes[phase+'-native.stdout.json'];
 if(!exactObject(intent,['kind','phase','operationId','sourceCommit',
    'instructionHash','releaseHash'])||
    intent.kind!=='B00106_NATIVE_ONCE_INTENT'||intent.phase!==phase||
    intent.operationId!==B006_RECLAIM_BRIDGE||
    intent.sourceCommit!==POSTNATIVE_SOURCE||
    intent.instructionHash!==shaInstruction||
    intent.releaseHash!==ins.release.releaseHash||
    !exactObject(cap,['kind','phase','operationId','sourceCommit','instructionHash',
     'releaseHash','exitCode','uncertain','stdoutSha256'])||
    cap.kind!=='B00106_NATIVE_CAPTURE'||cap.exitCode!==0||
    cap.uncertain!==false||cap.stdoutSha256!==sha(stdout)||
    ['phase','operationId','sourceCommit','instructionHash','releaseHash']
     .some(k=>cap[k]!==intent[k]))
   deny('OPENCLAW_NATIVE_CAPTURE_OR_INTENT_CHANGED');
 const raw=json(stdout);
 const native=projectB006Native(raw,phase,ins.config);
 const receipt=canonical(bytes[phase+'-native.receipt.json'],'RECEIPT');
 if(canonicalJson(receipt)!==canonicalJson(native))
   deny('NATIVE_RECEIPT_AND_RAW_RUN_DIFFER');
 return native;
}

/** Source-only readback, without native or network calls. The signed
 * server preflight must come from the real server, not the producer.
 * No attestation is made about the caller's OS principal by this function.
 *
 * In real runtime root is fixed to the original DELL evidence directory.
 * Test-only temporary roots are supported under NODE_ENV=test.
 */
export async function readB00106DellPostnativeNativeEvidence({
 preflight,root=B006_EVIDENCE,platform=process.platform,
 now=Date.now()
}={}){
 if(!(platform==='win32'||process.env.NODE_ENV==='test')||
    (process.env.NODE_ENV!=='test'&&root!==B006_EVIDENCE)||
    !Number.isSafeInteger(now)||now<0||
    !preflight||preflight.config?.sourceCommit!==POSTNATIVE_SOURCE)
   deny('ACTUAL_DELL_AND_SERVER_SCOPE_REQUIRED');
 const {config}=preflight;
 const failure=readB00106PostnativeFailureContext({
  evidence:[JSON.stringify(preflight.proofs?.failure)],scope,config
 });
 const solution=findProof([JSON.stringify(preflight.proofs?.solution)],
  'B00106_SOLUTION_PROOF',scope,config);
 const execution=findProof([JSON.stringify(preflight.proofs?.execution)],
  'B00106_EXECUTION_PROOF',scope,config);
 const dir=join(root,B006_RECLAIM_BRIDGE);
 const st=await lstat(dir);
 if(!st.isDirectory()||st.isSymbolicLink())
  deny('UNTRUSTED_DELL_OPERATION_DIRECTORY');
 const bytes={};
 // Only named fixed paths; no glob, no model-supplied paths and no writes.
 for(const name of [...new Set([...NAMES.solve,...NAMES.execute])])
  bytes[name]=await bounded(join(dir,name));
 const solveIns=canonical(bytes['solve-instruction.json'],'SOLVER_INSTRUCTION');
 const executeIns=canonical(bytes['execute-instruction.json'],'EXECUTION_INSTRUCTION');
 recorded(solveIns,'solve',config,failure,solution);
 recorded(executeIns,'execute',config,failure,solution);
 const solverNative=matchCapture(solveIns,'solve',bytes);
 const executorNative=matchCapture(executeIns,'execute',bytes);
 const original=bytes['original.json'],output=bytes['repaired.json'],
  artifact=bytes['attempt2.json'],
  solutionBytes=bytes['solution.json'].toString('utf8');
 if(sha(original)!==evidenceHash(B006_INPUT)||
    sha(output)!==evidenceHash(B006_JSON)||
    solutionBytes!==solution.solutionBytes||
    sha(bytes['solution.json'])!==solution.solutionHash)
   deny('ORIGINAL_OR_REMEDY_FILE_BYTES_UNTRUSTED');
 const observed={
  solve:{workerRun:solverNative,observation:{solutionBytes}},
  execute:{workerRun:executorNative,observation:{
   exitCode:0,artifactBytes:artifact.toString('utf8'),
   originalSha256:sha(original),outputSha256:sha(output),solutionBytes
  }}
 };
 const parsedSolve=parseSolver(observed.solve,scope,config,failure);
 const parsedExec=parseExecution(observed.execute,scope,config,failure,solution);
 if(parsedSolve.report.release.releaseHash!==solveIns.release.releaseHash||
    parsedExec.report.release.releaseHash!==executeIns.release.releaseHash)
   deny('NATIVE_REPORT_RELEASE_DIFFERS_FROM_INDEPENDENT_INSTRUCTION');
 if(parsedSolve.native.runId!==solution.native.runId||
    parsedExec.native.runId!==execution.native.runId||
    parsedSolve.solutionHash!==solution.solutionHash||
    parsedExec.report.artifact.sha256!==execution.report.artifact.sha256||
    new Set([failure.native.runId,parsedSolve.native.runId,
      parsedExec.native.runId]).size!==3)
   deny('INDEPENDENT_NATIVE_RUNS_OR_ARTIFACT_CHANGED');
 return Object.freeze({
  kind:'B00106_DELL_POSTNATIVE_SOLVE_EXECUTE_READBACK',
  scope:'CST-DEV-B00106',
  generationId:failure.generationId,
  phaseCount:2,
  exactFileCount:Object.keys(bytes).length,
  originalInputSha256:sha(original),repairedOutputSha256:sha(output),
  solutionSha256:sha(bytes['solution.json']),
  solverNativeReceiptSha256:sha(bytes['solve-native.receipt.json']),
  executionNativeReceiptSha256:sha(bytes['execute-native.receipt.json']),
  observed,
  observerOsPrincipalAuthenticated:false,
  senderSignatureVerified:false,
  runtimeTrajectoryAuthenticated:false,
  ackIssued:false,ownerAccepted:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
