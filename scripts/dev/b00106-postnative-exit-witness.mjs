// CST-DEV B001-06: verify a direct Windows QA-child exit witness.
// The witness is written by the pinned PowerShell wrapper, outside the nine
// native/QA files. It does NOT prove what OpenClaw's exec tool returned.
// Pure verification only: no DB, OpenClaw, file writes, lease or ACK authority.
import {createHash} from 'node:crypto';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE} from
 '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const deny=x=>{throw Error('B00106_POSTNATIVE_OS_WITNESS_'+x)};
const REQUIRED=[
 'kind','version','generationId','bridgeJobId','sourceCommit',
 'oldNativeRunId','sessionKey','rootReleaseSha256','instructionSha256',
 'qaArtifactSha256','originalSha256','recordedAt','childExitCode',
 'wrapperPlannedExitCode','measurementSource','nativeToolExecExitVerified',
 'grantsClaim','grantsResult','grantsAck','releaseDecision'
];
const exact=o=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===REQUIRED.slice().sort().join('|');
const parse=x=>{try{return JSON.parse(x.toString('utf8'))}catch{deny('INVALID_JSON')}};

/**
 * Verify immutable witness content against separately supplied file bytes.
 * A direct Windows child's actual exit is meaningful for QA, but is NOT an
 * authenticated OpenClaw tool result and cannot become WORKER_FAILED/ACK.
 */
export function verifyPostnativeOsExitWitness({
 witnessBytes,instructionBytes,artifactBytes,originalBytes,observedAt=Date.now()
}={}){
 for(const [name,b,max] of [
  ['witnessBytes',witnessBytes,8192],
  ['instructionBytes',instructionBytes,262144],
  ['artifactBytes',artifactBytes,1048576],
  ['originalBytes',originalBytes,1048576]
 ]){
  if(!Buffer.isBuffer(b)||b.length<1||b.length>max)deny('MISSING_OR_OVERSIZED_'+name);
 }
 if(!Number.isFinite(observedAt))deny('UNTRUSTED_CLOCK');
 const w=parse(witnessBytes),ins=parse(instructionBytes),a=parse(artifactBytes);
 if(!exact(w)||w.kind!=='B00106_POSTNATIVE_DIRECT_CHILD_EXIT_WITNESS'||
    w.version!==1||!uuid.test(w.generationId??'')||w.generationId===BRIDGE||
    w.bridgeJobId!==BRIDGE||w.sourceCommit!==POSTNATIVE_SOURCE||
    w.oldNativeRunId!==POSTNATIVE_RUN||
    typeof w.sessionKey!=='string'||!w.sessionKey||
    !hash(w.rootReleaseSha256)||!hash(w.instructionSha256)||
    !hash(w.qaArtifactSha256)||!hash(w.originalSha256)||
    w.childExitCode!==65||w.wrapperPlannedExitCode!==65||
    w.measurementSource!=='PINNED_WINDOWS_POWERSHELL_WRAPPER'||
    w.nativeToolExecExitVerified!==false||
    w.grantsClaim!==false||w.grantsResult!==false||w.grantsAck!==false||
    w.releaseDecision!=='NO_GO')
    deny('WITNESS_SCOPE_OR_AUTHORITY_INVALID');
 if(ins.kind!=='B00106_POSTNATIVE_GENERATION_INSTRUCTION'||
    ins.generationId!==w.generationId||ins.bridgeJobId!==BRIDGE||
    ins.sourceCommit!==POSTNATIVE_SOURCE||ins.oldNativeRunId!==POSTNATIVE_RUN||
    ins.sessionKey!==w.sessionKey||
    ins.release?.rootReleaseSha256!==w.rootReleaseSha256||
    w.instructionSha256!==sha(instructionBytes)||
    w.qaArtifactSha256!==sha(artifactBytes)||
    w.originalSha256!==sha(originalBytes))
    deny('WITNESS_FILE_BINDING_INVALID');
 if(a.kind!=='B00106_QA_FAILURE'||a.operationId!==BRIDGE||
    a.sourceCommit!==POSTNATIVE_SOURCE||a.exitCode!==65||
    a.failureCode!=='JSON_PARSE_ERROR'||
    a.inputSha256!==w.originalSha256)
    deny('WITNESS_QA_FAILURE_UNVERIFIED');
 const qaAt=Date.parse(a.recordedAt),recorded=Date.parse(w.recordedAt),
   lease=Date.parse(ins.release?.leaseUntil),release=Date.parse(ins.release?.expiresAt);
 if(!Number.isFinite(qaAt)||!Number.isFinite(recorded)||
    !Number.isFinite(lease)||!Number.isFinite(release)||
    recorded<qaAt||recorded-qaAt>120000||
    recorded>observedAt+5000||qaAt>lease||qaAt>release)
    deny('WITNESS_CHRONOLOGY_INVALID');
 return Object.freeze({
   kind:'B00106_POSTNATIVE_DIRECT_QA_EXIT_VERIFIED',
   generationId:w.generationId,
   directChildExitCode:65,
   witnessSha256:sha(witnessBytes),
   source:'PINNED_WINDOWS_POWERSHELL_WRAPPER',
   wrapperPlannedExitCode:65,
   nativeToolExecExitVerified:false,
   nativeToolReportAccepted:false,
   workerResultAccepted:false,
   grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
   releaseDecision:'NO_GO'
 });
}
