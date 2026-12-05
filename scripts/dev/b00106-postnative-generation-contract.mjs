// CST-DEV B001-06 future post-native generation, pure / default inert.
// Builds an independently fenced, token-free DELL handoff contract; NEVER
// claims a lease, invokes native OpenClaw, writes a result or ACK.
import {createHash} from 'node:crypto';
import {win32} from 'node:path';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from
  '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN,POSTNATIVE_IMMUTABLE} from
  '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

export const POSTNATIVE_FROZEN_FILES=Object.freeze([
 {path:'artifacts/api-server/src/lib/b00106-openai-solution.mjs',
  sha256:'6c998e5739f4f46dc1f0b4fff178595afc9106fa2f72b3c841d7e3db75e0c010'},
 {path:'scripts/dev/b00106-qa-operation.mjs',
  sha256:'fdf1efb6569dd6b6fc699d705111431cf8d99b17361956e19678badea4e77f1f'},
 {path:'scripts/dev/b00106-openai-solution-worker.mjs',
  sha256:'8598737684d02b0534785f8efa62aace572fbb2048c1de9a7b65d976da5261da'}
]);
export const POSTNATIVE_FROZEN_NODE=String.raw`C:\Users\user\AppData\Local\OpenClaw\deps\node24-compatible\node-v24.22.1-win-x64\node.exe`;
export const POSTNATIVE_GENERATION_INDEX=4;
export const POSTNATIVE_MODEL_WORKER='gpt02-dev';
export const POSTNATIVE_DELL_GENERATIONS=win32.join(
 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-postnative-generations',B006_RECLAIM_BRIDGE);
export const POSTNATIVE_ROOT_GENERATIONS='/etc/ai-task/b00106-postnative-generations';
export const POSTNATIVE_TOOL_ROOT=win32.join('C:\\Users\\user','ai-task-b00106-postnative-tools');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const COMMIT=/^[a-f0-9]{40}$/;
const deny=x=>{throw Error('B00106_POSTNATIVE_GENERATION_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
export const canonicalBytes=x=>Buffer.from(canonicalJson(x)+'\n','utf8');
const json=b=>{try{return JSON.parse(b.toString('utf8'))}catch{deny('MALFORMED_JSON')}};
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===[...keys].sort().join('|');
const bytes=b=>Buffer.isBuffer(b)&&b.length>0&&b.length<=1048576;
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));

/**
 * Review of the *server-side* fresh fourth claim: the producer receipt and
 * a separate read-only database query must match. Lease token is never
 * included in the materialized DELL instruction or disclosure.
 */
export function preparePostnativeGeneration({
 claimBytes,readbackBytes,rootReleaseBytes,planBytes,now=Date.now()
}) {
 if(![claimBytes,readbackBytes,rootReleaseBytes,planBytes].every(bytes)||!Number.isFinite(now))
    deny('UNTRUSTED_INPUT_BYTES');
 const claim=json(claimBytes),db=json(readbackBytes),release=json(rootReleaseBytes),plan=json(planBytes);
 for(const [b,j] of [[claimBytes,claim],[readbackBytes,db],[rootReleaseBytes,release]])
   if(!b.equals(canonicalBytes(j)))deny('NONCANONICAL_RECEIPT');
 if(claim?.accepted!==true||claim.postNative!==true||
    claim.scope!=='CST-DEV-B00106-POSTNATIVE-BLOCKED'||
    claim.task?.id!==B006_RECLAIM_BRIDGE||claim.task.owner!=='gpt02-dev'||
    claim.task.status!=='RUNNING'||!UUID.test(claim.task.lease_token??'')||
    !date(claim.task.lease_until)||claim.priorNativeRunId!==POSTNATIVE_RUN||
    !UUID.test(claim.thirdClaimReceiptId??'')||
    !UUID.test(claim.custodianReceiptId??'')||
    !UUID.test(claim.ownerReceiptId??''))
    deny('POSTNATIVE_CLAIM_UNVERIFIED');
 const fence=sha(claim.task.lease_token),until=Date.parse(claim.task.lease_until);
 if(until-now<600000||until-now>905000)deny('INSUFFICIENT_NEW_LEASE_BUDGET');
 if(!exact(db,['kind','bridgeId','sourceCommit','batchId','jobKey','status','owner',
  'source','leaseFenceSha256','leaseUntil','claimEventId','claimReceiptId',
  'thirdClaimReceiptId','custodianReceiptId','ownerReceiptId',
  'historicalEventCount','priorNativeRunId','callbackRecorded','resultRecorded',
  'ackRecorded','observedAt'])||
   db.kind!=='B00106_POSTNATIVE_INDEPENDENT_DB_READBACK'||
   db.bridgeId!==B006_RECLAIM_BRIDGE||db.batchId!==B006_RECLAIM_BATCH||
   db.jobKey!=='B001-06'||db.sourceCommit!==POSTNATIVE_SOURCE||
   db.status!=='RUNNING'||db.owner!=='gpt02-dev'||db.source!=='OPENCLAW'||
   db.leaseFenceSha256!==fence||Date.parse(db.leaseUntil)!==until||
   db.claimEventId!=='claimed:'+claim.task.lease_token||
   !UUID.test(db.claimReceiptId??'')||
   ![11,13].includes(db.historicalEventCount)||
   db.thirdClaimReceiptId!==claim.thirdClaimReceiptId||
   db.custodianReceiptId!==claim.custodianReceiptId||
   db.ownerReceiptId!==claim.ownerReceiptId||
   db.priorNativeRunId!==POSTNATIVE_RUN||
   db.callbackRecorded!==false||db.resultRecorded!==false||db.ackRecorded!==false||
   !date(db.observedAt)||now-Date.parse(db.observedAt)>30000||
   Date.parse(db.observedAt)>now+5000)
    deny('INDEPENDENT_DB_READBACK_CHANGED');
 const gen=release?.generationId,issued=Date.parse(release?.issuedAt),
   expiry=Date.parse(release?.expiresAt);
 if(!exact(release,['kind','scope','bridgeId','generationId','generationIndex',
   'frozenSourceCommit','reviewedToolCommit','originalNativeRunId','previousJournalSha256',
   'protectedReadbackSha256','newLeaseFenceSha256','claimSha256','dbReadbackSha256',
   'planSha256','custodianReceiptId','ownerReceiptId','claimReceiptId',
   'issuedAt','expiresAt'])||
   release.kind!=='B00106_POSTNATIVE_ROOT_RELEASE'||
   release.scope!=='CST-DEV-B001-06-POSTNATIVE'||
   release.bridgeId!==B006_RECLAIM_BRIDGE||
   !UUID.test(gen??'')||gen===B006_RECLAIM_BRIDGE||
   release.generationIndex!==POSTNATIVE_GENERATION_INDEX||
   release.frozenSourceCommit!==POSTNATIVE_SOURCE||
   !COMMIT.test(release.reviewedToolCommit??'')||
   release.originalNativeRunId!==POSTNATIVE_RUN||
   release.previousJournalSha256!==POSTNATIVE_IMMUTABLE.postnativeJournalSha256||
   release.protectedReadbackSha256!==POSTNATIVE_IMMUTABLE.protectedReadbackSha256||
   release.newLeaseFenceSha256!==fence||
   release.claimSha256!==sha(claimBytes)||
   release.dbReadbackSha256!==sha(readbackBytes)||
   release.planSha256!==sha(planBytes)||
   release.custodianReceiptId!==claim.custodianReceiptId||
   release.ownerReceiptId!==claim.ownerReceiptId||
   release.claimReceiptId!==db.claimReceiptId||
   !Number.isFinite(issued)||!Number.isFinite(expiry)||
   issued>now+5000||now-issued>120000||
   expiry<=now||expiry-issued>120000)
    deny('ROOT_RELEASE_CHANGED_OR_EXPIRED');
 if(plan?.config?.sourceCommit!==POSTNATIVE_SOURCE||
   plan?.config?.releaseId!=='b00106-dev-20261203-pr286'||
   plan?.config?.provider!=='openai'||
   plan?.config?.model!=='gpt-6-astra'||
   plan?.config?.node!==POSTNATIVE_FROZEN_NODE||
   plan?.manifest?.sourceCommit!==POSTNATIVE_SOURCE||
   plan.manifest.kind!=='B00106_SOURCE_MANIFEST'||
   !Array.isArray(plan.manifest.files)||plan.manifest.files.length!==3||
   plan.manifest.files.some((f,i)=>f.path!==POSTNATIVE_FROZEN_FILES[i].path||
       f.sha256!==POSTNATIVE_FROZEN_FILES[i].sha256))
    deny('FROZEN_SOURCE_PLAN_CHANGED');
 const operationDir=win32.join(POSTNATIVE_DELL_GENERATIONS,gen);
 const sessionKey='batch-'+B006_RECLAIM_BATCH+'-B001-06-postnative-initial-'+gen;
 const qaWrapper=win32.join(POSTNATIVE_TOOL_ROOT,'scripts','dev','b00106-postnative-exit-wrapper.ps1');
 const qaCommand={executable:'powershell.exe',cwd:POSTNATIVE_TOOL_ROOT,
   args:['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
     qaWrapper,'-GenerationId',gen],expectedChildExitCode:65};
 // OpenClaw on Windows already launches PowerShell -Command. The nested
 // powershell.exe QA wrapper must forward its exact process exit, otherwise
 // Windows PowerShell can normalize child exit 65 to 1 or lose it.
 // Bind the native agent to ONE exact shell string including that forwarding.
 const pinnedQaExec='& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+
   qaWrapper+'" -GenerationId '+gen+'; exit $LASTEXITCODE';

 // Safe instruction never contains any lease token or service credential.
 const instruction={
   kind:'B00106_POSTNATIVE_GENERATION_INSTRUCTION',version:1,
   scope:'CST-DEV-B001-06-POSTNATIVE',generationId:gen,
   generationIndex:POSTNATIVE_GENERATION_INDEX,
   batchId:B006_RECLAIM_BATCH,jobKey:'B001-06',bridgeJobId:B006_RECLAIM_BRIDGE,
   operationId:B006_RECLAIM_BRIDGE,
   phase:'initial',sourceCommit:POSTNATIVE_SOURCE,
   toolCommit:release.reviewedToolCommit,
   oldNativeRunId:POSTNATIVE_RUN,
   oldNativeOutcome:'BLOCKED',frozenCaptureSha256:POSTNATIVE_IMMUTABLE.receiptSha256,
   originalJournalSha256:POSTNATIVE_IMMUTABLE.postnativeJournalSha256,
   sourcePlan:plan,operationDir,
   modelWorker:POSTNATIVE_MODEL_WORKER,sessionKey,qaCommand,
   release:{kind:'B00106_POSTNATIVE_BOUND_RELEASE',
     generationId:gen,newLeaseFenceSha256:fence,
     claimReceiptId:db.claimReceiptId,
     custodianReceiptId:claim.custodianReceiptId,
     ownerReceiptId:claim.ownerReceiptId,
     issuedAt:release.issuedAt,expiresAt:release.expiresAt,
     leaseUntil:claim.task.lease_until,
     rootReleaseSha256:sha(rootReleaseBytes),
     dbReadbackSha256:sha(readbackBytes)},
   allowedPhase:'INITIAL_QA_ONLY',
   instructions:[
    'New post-native generation: do not open or alter the original B001-06 operation directory.',
    'Use only a separate operation folder and new OpenClaw session key for this exact generation.',
    'This release is for one new native gpt02-dev turn only. Run qaCommand exactly once with native exec using the existing OpenClaw agent, and preserve the actual OS child exit; do not mask it with shell commands.',
    'Native OpenClaw exec exact command: '+pinnedQaExec,
    'Never prepend or append commands, change shell quoting, use a different wrapper or execute a second exec tool call.',
    'The QA script imports the frozen B001-06 validator and writes only inside operationDir. It is an independent new generation; never replay the previous native intent.',
    'If QA reports exit 65 and JSON_PARSE_ERROR, return a structured factual outcome for this exact generation. If the native tool reports a different exit, respond BLOCKED and preserve the discrepancy.',

    'On OpenClaw 2026.11.13, exec status completed can still have exitCode 65; the status label is not proof of exitCode 0 or QA success. Read and preserve the tool result numeric exitCode explicitly.',
    'Treat absence of the tool numeric exitCode as UNKNOWN: report outcome BLOCKED, exitCode null, failureCode NATIVE_TOOL_EXIT_UNAVAILABLE. Never infer exit 0 from status completed or from a missing field.',
    'If exec status is completed with explicit numeric exitCode 65 and QA artifact JSON_PARSE_ERROR, report that numeric 65 without claiming server WORKER_FAILED, result, ACK or Owner acceptance.',
    'Observe the actual child OS exit code; never rewrite the previous BLOCKED native report.',
    'Return ONLY a structured JSON B00106_POSTNATIVE_INITIAL_REPORT with exactly these keys: kind, phase, generationId, bridgeJobId, sourceCommit, outcome, exitCode, failureCode, commandHash, artifactSha256, originalNativeRunId, sessionKey, rootReleaseSha256.',
    'For actual new QA child exit 65 / JSON_PARSE_ERROR and unchanged output, use outcome FAILED with exitCode 65. Hash the frozen canonical qaCommand and actual attempt1.json bytes; never invent either hash.',
    'If the native exec wrapper reports exit 0 or differs from the actual QA child exit 65, report outcome BLOCKED, failureCode EXIT_CODE_OBSERVATION_MISMATCH and the actually reported exitCode (0). Never change the observation to FAILED.',
    'No cloud provider change, producer or receiver secret, Owner approval, result or ACK.'
   ]
 };
 const raw=canonicalBytes(instruction);
 if(raw.includes(Buffer.from(claim.task.lease_token))||
    raw.includes(Buffer.from('AI_TASK_BRIDGE_TOKEN')))deny('SENSITIVE_LEASE_LEAK');
 return {kind:'B00106_POSTNATIVE_HANDOFF_PREPARED',
   instruction,operationDir,sessionKey,generationId:gen,
   instructionBytes:raw,instructionSha256:sha(raw),
   claimHash:sha(claimBytes),readbackHash:sha(readbackBytes),
   rootReleaseHash:sha(rootReleaseBytes),leaseUntil:claim.task.lease_until,
   releaseExpiresAt:release.expiresAt,workerInvocations:0,dbMutations:0,
   ackIssued:0,grantsExecution:false};
}
