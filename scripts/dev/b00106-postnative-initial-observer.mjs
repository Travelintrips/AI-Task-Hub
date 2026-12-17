// CST-DEV B001-06: independent source-only post-native INITIAL observer.
// A valid QA failure is NOT an authenticated worker result or receiver ACK.
// No worker dispatch, lease, database, auth, producer, or OpenClaw invocation.
import {createHash} from 'node:crypto';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {verifyPostnativeDellHandoff,POSTNATIVE_OLD_FILE_HASHES} from './b00106-postnative-dell-stage.mjs';
import {makePostnativeNativeIntent} from './b00106-postnative-qa-child.mjs';
import {projectB006Native,B006_INPUT,B006_BATCH,evidenceHash,canonicalJson} from
 '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE} from
 '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const fail=x=>{throw Error('B00106_POSTNATIVE_OBSERVER_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const parse=x=>{try{return JSON.parse(x.toString('utf8'))}catch{fail('INVALID_JSON')}};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===[...keys].sort().join('|');
const FIELDS=['instructionBytes','sealBytes','nativeIntentBytes','rawBytes','captureBytes',
 'nativeReceiptBytes','qaIntentBytes','originalBytes','artifactBytes'];
const required=['kind','phase','generationId','bridgeJobId','sourceCommit','outcome',
 'exitCode','failureCode','commandHash','artifactSha256','originalNativeRunId',
 'sessionKey','rootReleaseSha256'];
export const POSTNATIVE_OBSERVED_FILES=Object.freeze([
 'initial-instruction.json','handoff-seal.json','initial-native-intent.json',
 'initial-native.stdout.json','initial-native.capture.json',
 'initial-native.receipt.json','initial-intent.json','original.json','attempt1.json'
]);

/**
 * Pure, independently supplied bytes. Values measured outside the OpenClaw
 * turn (cached QA child exit and before/after hash inventory) are required.
 * The output ALWAYS has NO_GO until a separately authorized receiver accepts
 * an independently observed failure + later solver, execution and ACK.
 */
export function verifyPostnativeInitialObservation(input,{
 observationAt=Date.now(),expectedOldHashes=POSTNATIVE_OLD_FILE_HASHES
}={}) {
 for(const name of FIELDS)
   if(!Buffer.isBuffer(input?.[name])||input[name].length<1||
      input[name].length>1048576)fail('MISSING_OR_OVERSIZED_'+name);
 const inventory=input.fileNames;
 if(!Array.isArray(inventory)||inventory.slice().sort().join('|')!==
   POSTNATIVE_OBSERVED_FILES.slice().sort().join('|'))fail('UNEXPECTED_GENERATION_FILES');
 const instruction=parse(input.instructionBytes),seal=parse(input.sealBytes),
   intent=parse(input.nativeIntentBytes),raw=parse(input.rawBytes),
   capture=parse(input.captureBytes),native=parse(input.nativeReceiptBytes),
   qaIntent=parse(input.qaIntentBytes),artifact=parse(input.artifactBytes);
 const gen=instruction.generationId;
 if(!uuid.test(gen??'')||gen===BRIDGE||instruction.operationId!==BRIDGE||
   instruction.oldNativeRunId!==POSTNATIVE_RUN||instruction.sourceCommit!==POSTNATIVE_SOURCE||
   !input.instructionBytes.equals(canonicalBytes(instruction))||
   !input.sealBytes.equals(canonicalBytes(seal))||
   !input.nativeIntentBytes.equals(canonicalBytes(intent))||
   !input.captureBytes.equals(canonicalBytes(capture))||
   !input.nativeReceiptBytes.equals(canonicalBytes(native))||
   !input.qaIntentBytes.equals(canonicalBytes(qaIntent))||
   !input.artifactBytes.equals(canonicalBytes(artifact)))
   fail('IMMUTABLE_BYTES_NONCANONICAL_OR_SCOPE');
 const started=Date.parse(instruction.release?.issuedAt),
   expiry=Date.parse(instruction.release?.expiresAt),
   lease=Date.parse(instruction.release?.leaseUntil),
   at=Date.parse(artifact.recordedAt);
 if(!Number.isFinite(observationAt)||!Number.isFinite(started)||
   !Number.isFinite(expiry)||!Number.isFinite(lease)||!Number.isFinite(at)||
   at<started-5000||at>=lease||at>=expiry||at>observationAt+5000||
   observationAt<started-5000)
   fail('OBSERVATION_LEASE_CHRONOLOGY_INVALID');
 // The DELL handoff validator runs against the actual release snapshot,
 // not the forensic query clock. Its 600s budget is for execution gating;
 // this read-only observer separately enforces actual QA + observation time.
 verifyPostnativeDellHandoff({
   instructionBytes:input.instructionBytes,sealBytes:input.sealBytes,
   oldFileHashes:input.oldFileHashes
 },{now:started+1000,minimumLeaseMs:600000,
    expectedOldHashes});
 const expectedIntent=makePostnativeNativeIntent({
   instructionBytes:input.instructionBytes,sealBytes:input.sealBytes});
 if(canonicalJson(intent)!==canonicalJson(expectedIntent))
   fail('ONE_SHOT_NATIVE_INTENT_MISMATCH');
 if(!exact(capture,['kind','version','phase','generationId','bridgeJobId',
     'sourceCommit','instructionSha256','sealSha256','sessionKey',
     'oldNativeRunId','authorization','exitCode','uncertain','stdoutSha256'])||
   capture.kind!=='B00106_NATIVE_CAPTURE'||capture.phase!=='initial'||
   capture.generationId!==gen||capture.bridgeJobId!==BRIDGE||
   capture.instructionSha256!==sha(input.instructionBytes)||
   capture.sealSha256!==sha(input.sealBytes)||
   capture.sessionKey!==instruction.sessionKey||
   capture.exitCode!==0||capture.uncertain!==false||
   capture.stdoutSha256!==sha(input.rawBytes))
   fail('NATIVE_CAPTURE_CHANGED_OR_UNCERTAIN');
 // "successful native exec tool" alone cannot prove its child process exit.
 // The raw/projection must match exactly, including terminal run/session.
 let projected;
 try{
   projected=projectB006Native(raw,'initial',instruction.sourcePlan.config);
 }catch{fail('OPENCLAW_NATIVE_PROVENANCE_INVALID')}
 if(!input.nativeReceiptBytes.equals(canonicalBytes(projected))||
   !uuid.test(projected.runId)||projected.runId===POSTNATIVE_RUN||
   projected.result.meta.agentMeta.terminalReceipt.sessionId===instruction.sessionKey)
   fail('PROJECTED_NATIVE_RECEIPT_MISMATCH');
 if(!exact(qaIntent,['kind','operationId','sourceCommit','inputSha256'])||
   qaIntent.kind!=='B00106_INITIAL_INTENT'||qaIntent.operationId!==BRIDGE||
   qaIntent.sourceCommit!==POSTNATIVE_SOURCE||
   qaIntent.inputSha256!==sha(input.originalBytes)||
   !input.originalBytes.equals(Buffer.from(B006_INPUT,'utf8')))
   fail('ORIGINAL_QA_INPUT_CHANGED');
 if(!exact(artifact,['kind','operationId','sourceCommit','inputSha256',
      'exitCode','failureCode','diagnostic','recordedAt'])||
   artifact.kind!=='B00106_QA_FAILURE'||artifact.operationId!==BRIDGE||
   artifact.sourceCommit!==POSTNATIVE_SOURCE||
   artifact.inputSha256!==sha(input.originalBytes)||
   artifact.exitCode!==65||artifact.failureCode!=='JSON_PARSE_ERROR'||
   typeof artifact.diagnostic!=='string'||!artifact.diagnostic||
   artifact.diagnostic.length>1000)
   fail('ACTUAL_QA_FAILURE_NOT_VERIFIED');
 const child=input.measuredQa;
 if(!child||child.childExitCode!==65||child.wrapperExitCode!==65||
   child.cached!==true||child.artifactSha256!==sha(input.artifactBytes)||
   child.originalSha256!==sha(input.originalBytes)||
   child.filesUnchanged!==true||child.measurementSource!=='INDEPENDENT_DELL_PROCESS')
   fail('INDEPENDENT_QA_OS_EXIT65_REQUIRED');
 const reportedText=projected.result.payloads[0].text;
 let report;
 try{report=JSON.parse(reportedText)}catch{fail('MODEL_REPORT_NOT_JSON')}
 if(!exact(report,required)||report.kind!=='B00106_POSTNATIVE_INITIAL_REPORT'||
   report.phase!=='initial'||report.generationId!==gen||
   report.bridgeJobId!==BRIDGE||report.sourceCommit!==POSTNATIVE_SOURCE||
   report.originalNativeRunId!==POSTNATIVE_RUN||
   report.sessionKey!==instruction.sessionKey||
   report.rootReleaseSha256!==instruction.release.rootReleaseSha256||
   report.commandHash!==evidenceHash(instruction.qaCommand)||
   report.artifactSha256!==sha(input.artifactBytes)||
   !['FAILED','BLOCKED'].includes(report.outcome)||
   (report.exitCode!==null&&(!Number.isInteger(report.exitCode)||
     report.exitCode<0||report.exitCode>255))||
   !['JSON_PARSE_ERROR','EXIT_CODE_OBSERVATION_MISMATCH',
     'NATIVE_TOOL_EXIT_UNAVAILABLE'].includes(report.failureCode))
   fail('MODEL_REPORT_SCOPE_OR_SCHEMA_INVALID');
 if(report.outcome==='FAILED'&&
   (report.exitCode!==65||report.failureCode!=='JSON_PARSE_ERROR'))
   fail('FALSE_VERIFIED_FAILURE_DENIED');
 if(report.outcome==='BLOCKED'&&
   !((report.failureCode==='EXIT_CODE_OBSERVATION_MISMATCH'&&
      Number.isInteger(report.exitCode)&&report.exitCode!==65)||
     (report.failureCode==='NATIVE_TOOL_EXIT_UNAVAILABLE'&&
      report.exitCode===null)))
   fail('BLOCKED_REPORT_ALTERED');
 const hashes=Object.fromEntries(FIELDS.map(n=>[n,sha(input[n])]));
 return Object.freeze({
   kind:'B00106_POSTNATIVE_INITIAL_EVIDENCE_OBSERVED',version:1,
   bridgeJobId:BRIDGE,batchId:B006_BATCH,generationId:gen,
   oldNativeRunId:POSTNATIVE_RUN,newNativeRunId:projected.runId,
   sessionId:projected.result.meta.agentMeta.terminalReceipt.sessionId,
   phase:'initial',modelOutcome:report.outcome,
   modelReportedExitCode:report.exitCode,actualIndependentQaExitCode:65,
   qaFailureCode:'JSON_PARSE_ERROR',nativeTerminalObserved:true,
   nativeToolChildExitVerified:false,
   originalNativePreserved:true,
   evidenceHashes:hashes,observedAt:new Date(observationAt).toISOString(),
   forensicReadbackAfterLease:observationAt>=lease,
   provisionalFailure:report.outcome==='FAILED',
   grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
   releaseDecision:'NO_GO'
 });
}
