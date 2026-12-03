// CST-DEV B001-06 post-native reconciliation: evidence-only, NEVER authorizes
// a lease, retry, worker invocation, result, ACK or Owner acceptance.
import {createHash} from 'node:crypto';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const INITIAL='5ac89adf746c2df4f0d8030446ec9fd0f01d519e3a9bb00beca733d83fae1cdb';
const BLOCKED_RUN='3974e24f-803f-44d5-8f92-94632e1ed161';
const fail=code=>{throw Error('B00106_POSTNATIVE_'+code)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const parse=x=>{try{return JSON.parse(x.toString('utf8'))}catch{fail('MALFORMED_PROOF')}};
const isHex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const exactly=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...keys].sort().join('|');

/**
 * Candidate evidence is the actual immutable DELL bytes, not a claimed
 * summary. No model narrative is interpreted as authorization.
 */
export function verifyPostNativeBlockedCapture({
 instructionBytes,intentBytes,rawBytes,captureBytes,receiptBytes,artifactBytes,
 originalBytes,successorStateBytes,rootReadbackBytes,operationFiles,
}, {now=Date.now(),expectedInstructionSha256=INITIAL,expectedRunId=BLOCKED_RUN}={}) {
 const inputs={instructionBytes,intentBytes,rawBytes,captureBytes,receiptBytes,
  artifactBytes,originalBytes,successorStateBytes,rootReadbackBytes};
 for(const [k,b] of Object.entries(inputs)) {
  if(!Buffer.isBuffer(b)||b.length===0||b.length>1048576)fail('MISSING_OR_UNBOUNDED_'+k);
 }
 if(!Array.isArray(operationFiles)||operationFiles.some(x=>typeof x!=='string')||
   !operationFiles.includes('initial-native-intent.json')||
   !operationFiles.includes('initial-native.stdout.json')||
   !operationFiles.includes('initial-native.capture.json')||
   !operationFiles.includes('initial-native.receipt.json')||
   !operationFiles.includes('initial-instruction.json')||
   !operationFiles.includes('original.json')||
   !operationFiles.includes('attempt1.json')||
   operationFiles.some(n=>['repaired.json','attempt2.json','solution.json',
     'solve-native-intent.json','execute-native-intent.json'].includes(n)))
    fail('UNEXPECTED_OPERATION_HISTORY');
 const instruction=parse(instructionBytes),intent=parse(intentBytes),raw=parse(rawBytes);
 const capture=parse(captureBytes),receipt=parse(receiptBytes),qa=parse(artifactBytes);
 const state=parse(successorStateBytes),root=parse(rootReadbackBytes);
 if(instruction?.kind!=='B00106_WORKER_INSTRUCTION'||instruction.phase!=='initial'||
  instruction.operationId!==BRIDGE||instruction.config?.sourceCommit!==SOURCE||
  sha(instructionBytes)!==expectedInstructionSha256||!isHex(instruction.release?.leaseFenceHash))
    fail('ORIGINAL_STAGED_INSTRUCTION_CHANGED');
 if(!exactly(intent,['instructionHash','kind','operationId','phase','releaseHash','sourceCommit'])||
    intent.kind!=='B00106_NATIVE_ONCE_INTENT'||intent.phase!=='initial'||
    intent.operationId!==BRIDGE||intent.sourceCommit!==SOURCE||
    intent.instructionHash!==sha(instructionBytes)||
    intent.releaseHash!==instruction.release.releaseHash)
    fail('NATIVE_ONCE_INTENT_CHANGED');
 if(!exactly(capture,['exitCode','instructionHash','kind','operationId','phase','releaseHash','sourceCommit','stdoutSha256','uncertain'])||
    capture.kind!=='B00106_NATIVE_CAPTURE'||capture.operationId!==BRIDGE||
    capture.phase!=='initial'||capture.sourceCommit!==SOURCE||
    capture.instructionHash!==intent.instructionHash||
    capture.releaseHash!==intent.releaseHash||capture.stdoutSha256!==sha(rawBytes)||
    capture.uncertain!==false||capture.exitCode!==0)
    fail('NATIVE_CAPTURE_CHANGED');
 if(raw.status!=='ok'||raw.runId!==expectedRunId||receipt.status!=='ok'||
    receipt.runId!==raw.runId||
    receipt.result?.payloads?.[0]?.text!==raw.result?.payloads?.[0]?.text)
    fail('ACTUAL_NATIVE_RECEIPT_CHANGED');
 let model;
 try{model=JSON.parse(receipt.result.payloads[0].text)}catch{fail('MODEL_PAYLOAD_MALFORMED')}
 if(model.kind!=='B00106_FAILED_ATTEMPT'||model.outcome!=='BLOCKED'||
    model.failureCode!=='EXIT_CODE_OBSERVATION_MISMATCH'||
    model.exitCode!==0||model.validatorReportedExitCode!==65||
    model.validatorFailureCode!=='JSON_PARSE_ERROR'||
    model.sourceCommit!==SOURCE||model.operationId!==BRIDGE||
    model.release?.releaseHash!==instruction.release.releaseHash||
    ('command' in model)||('commandHash' in model))
    fail('MODEL_BLOCKED_REPORT_CHANGED');
 if(qa.kind!=='B00106_QA_FAILURE'||qa.operationId!==BRIDGE||
    qa.sourceCommit!==SOURCE||qa.exitCode!==65||
    qa.failureCode!=='JSON_PARSE_ERROR'||!Number.isFinite(Date.parse(qa.recordedAt))||
    Date.parse(qa.recordedAt)<Date.parse(instruction.release.issuedAt)-5000||
    Date.parse(qa.recordedAt)>=Date.parse(instruction.release.leaseExpiresAt)||
    qa.inputSha256!==sha(originalBytes))
    fail('QA_ARTIFACT_CHANGED');
 if(state.steps?.['native-initial']?.intent!==true||
    Object.hasOwn(state.steps['native-initial'],'result')||
    state.steps?.['initial-claim']?.result?.task?.id!==BRIDGE)
    fail('FIRST_POSTNATIVE_JOURNAL_CHANGED');
 if(root.releaseDecision!=='NO_GO'||root.stage!=='DIAGNOSTIC_READBACK_ONLY'||
    root.modelOutcome!=='BLOCKED'||root.qaArtifactExitCode!==65||
    root.modelReportedExitCode!==0||
    root.grantsClaim!==false||root.grantsExecution!==false||
    root.grantsAck!==false||root.workerResultVerified!==false||
    root.nativeRunId!==raw.runId)
    fail('ROOT_READBACK_UNTRUSTED');
 if(!Number.isFinite(now))fail('CLOCK_INVALID');
 return Object.freeze({
  kind:'B00106_POSTNATIVE_ACTUAL_CAPTURE_VERIFIED',
  bridgeId:BRIDGE,sourceCommit:SOURCE,
  runId:raw.runId,modelOutcome:'BLOCKED',
  wrapperExitCode:0,qaArtifactExitCode:65,
  originalNativeBytesPreserved:true,
  nativeResultValid:false,
  noEffectRecoveryEligible:false,
  grantsClaim:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO',
  evidenceHashes:Object.freeze({
   instruction:sha(instructionBytes),nativeIntent:sha(intentBytes),
   raw:sha(rawBytes),capture:sha(captureBytes),receipt:sha(receiptBytes),
   qa:sha(artifactBytes),original:sha(originalBytes),
   successor:sha(successorStateBytes),root:sha(rootReadbackBytes)
  })
 });
}

/** Independently measured subprocess exit vs any native wrapper observation. */
export function verifyExitEnvelope({childProcessExitCode,wrapperExitCode,
 recordedChildExitCode,commandCompleted,childExitEvidenceSha256}) {
 if(!Number.isInteger(childProcessExitCode)||childProcessExitCode<0||
    childProcessExitCode>255||!Number.isInteger(wrapperExitCode)||
    wrapperExitCode<0||wrapperExitCode>255||
    !Number.isInteger(recordedChildExitCode)||
    !isHex(childExitEvidenceSha256)||commandCompleted!==true)
     fail('EXIT_ENVELOPE_INVALID');
 if(childProcessExitCode!==recordedChildExitCode)
     fail('CHILD_EXIT_PROOF_MISMATCH');
 if(wrapperExitCode!==childProcessExitCode)
     fail('WRAPPER_EXIT_MASKED');
 return {verified:true,childExitCode:childProcessExitCode,
  wrapperExitCode,childExitEvidenceSha256};
}
