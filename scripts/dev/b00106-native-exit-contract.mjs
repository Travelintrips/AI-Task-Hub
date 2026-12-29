// CST-DEV B001-06: separate OS child exit from wrapper/tool/model exit.
// No live B001-06 launch, claim, ACK, approval, DB or filesystem mutation.
// Importing this module is inert. Synthetic fixtures may inject spawnImpl.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';

const fail=code=>{throw Error('B00106_EXIT_'+code);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const validExit=exit=>Number.isInteger(exit)&&exit>=0&&exit<=255;
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);

export function inspectNativeExitEvidence({
  operationId,sourceCommit,
  nativeCaptureExitCode,nativeReportOutcome,nativeReportExitCode,nativeFailureCode,
  qaArtifactExitCode,qaFailureCode,qaArtifactSha256,
  initialNativeIntentPresent,nativeReceiptPresent,rawNativePresent,
  qaOriginalPresent,repairedAbsent,attempt2Absent
}) {
  if(operationId!=='978fd789-c82f-487a-8a6c-ba5039f0bf5c'||
    sourceCommit!=='3f4fd7d8bdfd9254e987b462eb93dc56da718299'||
    initialNativeIntentPresent!==true||nativeReceiptPresent!==true||rawNativePresent!==true||
    qaOriginalPresent!==true||repairedAbsent!==true||attempt2Absent!==true||
    qaArtifactExitCode!==65||qaFailureCode!=='JSON_PARSE_ERROR'||!hash(qaArtifactSha256)||
    !validExit(nativeCaptureExitCode)||!validExit(nativeReportExitCode)||
    typeof nativeReportOutcome!=='string'||typeof nativeFailureCode!=='string')
    fail('BOUND_EVIDENCE_REQUIRED');
  const mismatch=nativeReportOutcome==='BLOCKED'&&
    nativeReportExitCode===0&&nativeFailureCode==='EXIT_CODE_OBSERVATION_MISMATCH'&&
    nativeCaptureExitCode===0;
  if(!mismatch)fail('NATIVE_BLOCKED_MISMATCH_NOT_OBSERVED');
  return Object.freeze({
    stage:'B00106_NATIVE_EXIT_RECONCILIATION_REQUIRED',
    decision:'NO_GO',
    qaArtifactExitCode:65,
    nativeCaptureExitCode,nativeReportExitCode,
    nativeReportOutcome,
    actualNativeRunPreserved:true,
    effectStatus:'QA_ARTIFACT_PRESENT_NATIVE_REPORT_BLOCKED',
    grantsNewClaim:false,grantsWorkerRetry:false,grantsAck:false,grantsOwnerAcceptance:false
  });
}

/**
 * Interpret a STRUCTURED OpenClaw 2026.11.13 exec result, not a model's
 * narrative. On that runtime a process exit65 has status "completed" with
 * exitCode:65; status alone is not a numeric exit report.
 * The supplied tool result is NOT independently authenticated here.
 * This function cannot grant failure acceptance, claim, result or ACK.
 */
export function classifyPostnativeOpenClawExec({toolResult,artifactExitCode=65}={}){
 if(artifactExitCode!==65||!toolResult||typeof toolResult!=='object'||
    Array.isArray(toolResult)||!['completed','failed'].includes(toolResult.status))
   fail('STRUCTURED_TOOL_RESULT_REQUIRED');
 const code=toolResult.exitCode;
 const explicit=Number.isInteger(code)&&code>=0&&code<=255;
 const status=!explicit?'NATIVE_TOOL_EXIT_UNAVAILABLE':
   toolResult.exitReason!=='exit'||toolResult.status!=='completed'?
     'UNEXPECTED_TOOL_TERMINATION':
     code===65?'STRUCTURED_TOOL_EXIT65':'CHILD_AND_TOOL_EXIT_MISMATCH';
 return Object.freeze({
   kind:'B00106_OPENCLAW_EXEC_RESULT_CLASSIFIED',
   observedStatus:toolResult.status,
   explicitToolExitCode:explicit?code:null,
   outcome:status,
   reportsZeroFromCompletedStatus:false,
   nativeToolReceiptAuthenticated:false,
   nativeToolChildExitVerified:false,
   grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
   releaseDecision:'NO_GO'
 });
}

export function reconcileChildExit({
  childExitCode,execToolExitCode,agentReportedExitCode,artifactExitCode,
  childStdoutSha256,workerReceiptSha256
}) {
  if(![childExitCode,execToolExitCode,agentReportedExitCode,artifactExitCode].every(validExit)||
    !hash(childStdoutSha256)||!hash(workerReceiptSha256))
    fail('EXIT_PROVENANCE_MISSING');
  if(childExitCode!==artifactExitCode) {
    return {outcome:'CHILD_AND_ARTIFACT_DIFFER',decision:'NO_GO',grantsRetry:false,grantsAck:false};
  }
  if(childExitCode!==execToolExitCode||childExitCode!==agentReportedExitCode) {
    return {outcome:'CHILD_EXIT_MASKED_BY_WRAPPER',decision:'NO_GO',grantsRetry:false,grantsAck:false};
  }
  return {outcome:'EXIT_CODE_CONSISTENT',decision:'PROBE_ONLY',grantsRetry:false,grantsAck:false};
}

// Run a disposable, explicitly supplied child in an isolated test process,
// never in a shell. It returns the *child* close status, rather than the
// wrapper's process exit code or a model's interpretation of stdout.
export async function observeChildProcessExit({
  executable,args,cwd,spawnImpl=spawn,maximumOutputBytes=16384
}) {
  if(typeof executable!=='string'||!executable||
    !Array.isArray(args)||args.some(s=>typeof s!=='string'||s.includes('\0'))||
    typeof cwd!=='string'||!cwd||
    !Number.isInteger(maximumOutputBytes)||maximumOutputBytes<1||maximumOutputBytes>65536)
    fail('INVALID_CHILD_SPEC');
  return await new Promise((resolve,reject)=>{
    let child,stdout=[],stderr=[],size=0,settled=false;
    const finish=(err,value)=>{
      if(settled)return;
      settled=true;
      if(err)reject(err);else resolve(value);
    };
    try {
      child=spawnImpl(executable,args,{cwd,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
      for(const [stream,buf] of [[child.stdout,stdout],[child.stderr,stderr]]) {
        stream.on('data',chunk=>{
          size+=chunk.length;
          if(size>maximumOutputBytes) {
            child.kill();
            finish(Error('B00106_EXIT_OUTPUT_TOO_LARGE'));
            return;
          }
          buf.push(Buffer.from(chunk));
        });
      }
      child.once('error',()=>finish(Error('B00106_EXIT_CHILD_UNAVAILABLE')));
      child.once('close',(code,signal)=>{
        if(signal||!validExit(code))return finish(Error('B00106_EXIT_CHILD_UNCERTAIN'));
        const out=Buffer.concat(stdout),err=Buffer.concat(stderr);
        finish(null,{exitCode:code,stdoutSha256:sha(out),stderrSha256:sha(err),
          stdoutBytes:out.length,stderrBytes:err.length,shell:false});
      });
    }catch{finish(Error('B00106_EXIT_CHILD_UNAVAILABLE'));}
  });
}
