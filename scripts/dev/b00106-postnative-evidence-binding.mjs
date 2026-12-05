// CST-DEV B001-06: pure cross-binding of independently observed native evidence.
// Source-only. Inputs are untrusted copies, not authenticated custodial proof.
// Even a structurally complete match can NEVER grant claim, result or ACK.
import {createHash} from 'node:crypto';
import {win32} from 'node:path';
import {canonicalBytes,POSTNATIVE_TOOL_ROOT} from './b00106-postnative-generation-contract.mjs';
import {verifyPostnativeOsExitWitness} from './b00106-postnative-exit-witness.mjs';
import {verifyPostnativeServerPreflight} from '../../artifacts/api-server/src/lib/b00106-postnative-server-preflight.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

const deny=reason=>{throw Error('B00106_POSTNATIVE_CROSS_BINDING_'+reason)};
const sha=value=>createHash('sha256').update(value).digest('hex');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===[...keys].sort().join('|');
const TRACE_KEYS=[
 'kind','state','generationId','sessionIdSha256','sessionKeySha256',
 'runIdSha256','toolCallIdSha256','commandSha256',
 'toolCallEventSha256','toolResultEventSha256','numericToolExitCode',
 'nativeToolReceiptAuthenticated','nativeToolChildExitVerified',
 'workerResultAccepted','grantsClaim','grantsExecution','grantsResult',
 'grantsAck','releaseDecision'
];
const FENCE_KEYS=['kind','bridgeId','sourceCommit','batchId','jobKey','status',
 'owner','source','leaseFenceSha256','leaseUntil','claimEventId','claimReceiptId',
 'thirdClaimReceiptId','custodianReceiptId','ownerReceiptId',
 'historicalEventCount','priorNativeRunId','callbackRecorded','resultRecorded',
 'ackRecorded','observedAt'];
function readCanonicalJson(b,max){
 if(!Buffer.isBuffer(b)||b.length<1||b.length>max)deny('UNSAFE_INPUT_BYTES');
 let value;
 try{value=JSON.parse(b.toString('utf8'))}catch{deny('MALFORMED_INPUT_JSON')}
 if(!b.equals(canonicalBytes(value)))deny('NONCANONICAL_INPUT_BYTES');
 return value;
}

// This is the ONLY exec tool command whose SHA can be admitted for the
// sealed qaCommand. Do not accept a command digest supplied by the model.
// An agent using a differently quoted command must fail closed for review.
export function pinnedPostnativeQaExecCommand(ins){
 const c=ins?.qaCommand;
 if(!uuid(ins?.generationId)||ins.generationId===B006_RECLAIM_BRIDGE||
    ins.kind!=='B00106_POSTNATIVE_GENERATION_INSTRUCTION'||
    ins.batchId!==B006_RECLAIM_BATCH||ins.bridgeJobId!==B006_RECLAIM_BRIDGE||
    ins.scope!=='CST-DEV-B001-06-POSTNATIVE'||
    ins.jobKey!=='B001-06'||ins.phase!=='initial'||
    ins.sessionKey!==('batch-'+B006_RECLAIM_BATCH+'-B001-06-postnative-initial-'+ins.generationId)||
    ins.sourceCommit!==POSTNATIVE_SOURCE||ins.oldNativeRunId!==POSTNATIVE_RUN)
   deny('UNTRUSTED_GENERATION_INSTRUCTION');
 const wrapper=win32.join(POSTNATIVE_TOOL_ROOT,'scripts','dev','b00106-postnative-exit-wrapper.ps1');
 const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
   '-File',wrapper,'-GenerationId',ins.generationId];
 if(!exact(c,['executable','cwd','args','expectedChildExitCode'])||
    c.executable!=='powershell.exe'||c.cwd!==POSTNATIVE_TOOL_ROOT||
    c.expectedChildExitCode!==65||!Array.isArray(c.args)||
    c.args.length!==args.length||c.args.some((v,i)=>v!==args[i]))
   deny('QA_COMMAND_NOT_PINNED');
 const legacyCommand='powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+
    wrapper+'" -GenerationId '+ins.generationId;
 const forwardedCommand='& '+legacyCommand+'; exit $LASTEXITCODE';
 const prefix='Native OpenClaw exec exact command: ';
 // Prior signed generations retain their original command digest. Future
 // generations must use the forwarded command. Never silently reinterpret
 // an old instruction as new or accept both pins in one release.
 if(!Array.isArray(ins.instructions)||
    ins.instructions.some(x=>typeof x!=='string')||
    ins.instructions.filter(x=>x.startsWith(prefix)).length!==1)
   deny('NATIVE_EXEC_COMMAND_PIN_AMBIGUOUS');
 const pinned=ins.instructions.find(x=>x.startsWith(prefix));
 if(pinned===prefix+forwardedCommand)return forwardedCommand;
 if(pinned===prefix+legacyCommand)return legacyCommand;
 deny('NATIVE_EXEC_COMMAND_PIN_CHANGED');
}

/**
 * Cross-check a newly approved generation's independent readbacks.
 * The release readback is a frozen canonical snapshot bound into the root
 * release. The current readback must come from a separate TLS read-only role,
 * but this pure function cannot authenticate that origin. Return NO_GO.
 */
export function verifyPostnativeEvidenceBinding({
 observation,releaseReadbackBytes,currentDbReadback,
 instructionBytes,artifactBytes,originalBytes,witnessBytes,
 trajectory,now=Date.now()
}={}){
 if(!Number.isFinite(now))deny('UNTRUSTED_CLOCK');
 const ins=readCanonicalJson(instructionBytes,262144);
 const released=readCanonicalJson(releaseReadbackBytes,1048576);
 const command=pinnedPostnativeQaExecCommand(ins);
 if(!exact(released,FENCE_KEYS)||
    !exact(currentDbReadback,FENCE_KEYS))
    deny('READBACK_SCHEMA_CHANGED');
 const preflight=verifyPostnativeServerPreflight({
   observation,dbReadback:currentDbReadback,now
 });
 if(preflight.releaseDecision!=='NO_GO'||preflight.grantsResult!==false)
   deny('SERVER_PREFLIGHT_AUTHORITY_CHANGED');
 if(ins.generationId!==observation.generationId||
    ins.release?.generationId!==observation.generationId||
    ins.release?.newLeaseFenceSha256!==currentDbReadback.leaseFenceSha256||
    ins.release?.claimReceiptId!==currentDbReadback.claimReceiptId||
    ins.release?.custodianReceiptId!==currentDbReadback.custodianReceiptId||
    ins.release?.ownerReceiptId!==currentDbReadback.ownerReceiptId||
    Date.parse(ins.release?.leaseUntil)!==Date.parse(currentDbReadback.leaseUntil)||
    ins.release?.dbReadbackSha256!==sha(releaseReadbackBytes)||
    observation.evidenceHashes.instructionBytes!==sha(instructionBytes)||
    observation.evidenceHashes.artifactBytes!==sha(artifactBytes)||
    observation.evidenceHashes.originalBytes!==sha(originalBytes))
   deny('ROOT_RELEASE_OBSERVER_OR_DB_NOT_BOUND');
 // The post-native claim and all its receipts must be exactly the same
 // in the frozen release readback and a fresh, independent DB readback.
 for(const key of FENCE_KEYS.filter(k=>k!=='observedAt')){
   if(released[key]!==currentDbReadback[key])
     deny('FROZEN_CLAIM_LINEAGE_CHANGED');
 }
 const releasedAt=Date.parse(released.observedAt);
 const issuedAt=Date.parse(ins.release.issuedAt);
 if(!Number.isFinite(releasedAt)||!Number.isFinite(issuedAt)||
    releasedAt>issuedAt+5000||issuedAt-releasedAt>120000)
   deny('FROZEN_READBACK_CHRONOLOGY_CHANGED');
 if(!Buffer.isBuffer(artifactBytes)||!Buffer.isBuffer(originalBytes))
   deny('QA_BYTES_REQUIRED');
 const witness=verifyPostnativeOsExitWitness({
  witnessBytes,instructionBytes,artifactBytes,originalBytes,observedAt:now
 });
 if(witness.generationId!==observation.generationId||
    witness.releaseDecision!=='NO_GO'||witness.nativeToolExecExitVerified!==false)
   deny('INDEPENDENT_OS_WITNESS_MISMATCH');
 if(!exact(trajectory,TRACE_KEYS)||
    trajectory.kind!=='B00106_NATIVE_TOOL_TRAJECTORY_READBACK'||
    trajectory.state!=='STRUCTURED_NATIVE_TOOL_EXIT65_OBSERVED_NOT_AUTHENTICATED'||
    trajectory.generationId!==ins.generationId||
    trajectory.sessionIdSha256!==sha(observation.sessionId)||
    trajectory.runIdSha256!==sha(observation.newNativeRunId)||
    trajectory.sessionKeySha256!==sha(ins.sessionKey)||
    trajectory.commandSha256!==sha(command)||
    ['toolCallIdSha256','toolCallEventSha256','toolResultEventSha256'].some(k=>!hash(trajectory[k]))||
    trajectory.numericToolExitCode!==65||
    trajectory.nativeToolReceiptAuthenticated!==false||
    trajectory.nativeToolChildExitVerified!==false||
    trajectory.workerResultAccepted!==false||
    ['grantsClaim','grantsExecution','grantsResult','grantsAck'].some(k=>trajectory[k]!==false)||
    trajectory.releaseDecision!=='NO_GO')
   deny('OPENCLAW_TRACE_UNBOUND_OR_UNTRUSTED');
 const active=Date.parse(currentDbReadback.leaseUntil)>now;
 return Object.freeze({
  kind:'B00106_POSTNATIVE_EVIDENCE_CROSS_BOUND',
  generationId:ins.generationId,
  modelOutcome:observation.modelOutcome,
  observedNativeExecExitCode:65,
  rootReleaseReadbackHashMatched:true,
  freshReadbackStructurallyMatched:true,
  exitWitnessHash:witness.witnessSha256,
  traceEventHashesMatchedToGeneration:true,
  claimLeaseActiveAtInspection:active,
  classification:observation.modelOutcome==='FAILED'?
     'PROVISIONAL_FAILURE_NOT_AUTHENTICATED':'MODEL_BLOCKED_NOT_PROMOTED',
  dbReadbackAuthenticated:false,nativeToolReceiptAuthenticated:false,
  workerFailureAccepted:false,receiverAckVerified:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
