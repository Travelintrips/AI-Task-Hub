// CST-DEV B001-06: bind one actual postclaim API receipt to a separately
// authenticated PostgreSQL reader before any root files can be staged.
// NO CLI/claim/worker/ACK. The caller must preserve the raw authenticated
// producer response durably before calling this module (no claim replay).
import {randomUUID} from 'node:crypto';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {candidateRootRelease} from './b00106-postnative-root-release-producer.mjs';
import {materializeCandidateOnce} from './b00106-postnative-root-file-publisher.mjs';
import {readAuthenticatedB00106DbFacts} from './b00106-postnative-direct-reader.mjs';
import {readCapturedB00106Claim} from './b00106-postnative-claim-journal.mjs';
import {verifyFrozenSource} from './b00106-root-reclaim-custody.mjs';
const DENY=x=>{throw Error('B00106_POSTNATIVE_BOUND_PUBLISHER_'+x)};

/** Default disabled. No service credentials or root paths can be supplied
 * by an HTTP request; root-owned caller must source them independently.
 * No synthetic fixture or injected observer is allowed outside node --test.
 */
export async function bindPostclaimAndStageRootOnce({
 claimBytes,planBytes,reviewedToolCommit,
 generationId=randomUUID(),
 credentialsDirectory=process.env.CREDENTIALS_DIRECTORY,
 testHooks
}={}){
 if(testHooks && process.env.NODE_TEST_CONTEXT!=='child-v8')DENY('TEST_HOOK_DENIED');
 if(!testHooks && (process.platform!=='linux'||process.geteuid?.()!==0||
   process.env.AI_TASK_DEV_B00106_POSTNATIVE_ROOT_PUBLISHER_ENABLED!=='true'))
   DENY('ROOT_PUBLISHER_DISABLED');
 if(!testHooks&&claimBytes!==undefined)DENY('UNTRUSTED_CLAIM_INPUT_DENIED');
 if(!Buffer.isBuffer(planBytes)||
    !/^[0-9a-f]{40}$/.test(reviewedToolCommit??''))
   DENY('INPUTS_REQUIRED');
 // The real root path accepts ONLY the protected one-shot producer journal;
 // arbitrary bytes passed from a caller are never accepted in live mode.
 if(testHooks?.journalParent&&claimBytes!==undefined)
   DENY('TEST_JOURNAL_OR_RAW_CLAIM_ONLY');
 const trustedClaim=testHooks?.journalParent?
   (await readCapturedB00106Claim({journalParent:testHooks.journalParent,testOnly:true})).claimBytes:
   testHooks?claimBytes:(await readCapturedB00106Claim()).claimBytes;
 if(!Buffer.isBuffer(trustedClaim))DENY('PROTECTED_CLAIM_REQUIRED');
 // The caller cannot change buffers after validation while we do async I/O.
 const canonicalClaim=Buffer.from(trustedClaim);
 const canonicalPlan=Buffer.from(planBytes);
 let plan;try{plan=JSON.parse(canonicalPlan.toString('utf8'))}
 catch{DENY('PLAN_MALFORMED')}
 if(!canonicalPlan.equals(canonicalBytes(plan)))DENY('PLAN_NONCANONICAL');
 // Check frozen files before loading sensitive reader credentials and before
 // allocating any new root generation directory.
 const verifySource=testHooks?.verifySource??verifyFrozenSource;
 await verifySource(plan);
 const observe=testHooks?.observe??readAuthenticatedB00106DbFacts;
 const readbackBytes=await observe({credentialsDirectory,now:Date.now()});
 if(!Buffer.isBuffer(readbackBytes))DENY('OBSERVER_BYTES_REQUIRED');
 const bound=candidateRootRelease({
  claimBytes:canonicalClaim,readbackBytes,planBytes:canonicalPlan,
  toolCommit:reviewedToolCommit,generationId,now:Date.now(),
  // These are internal assertions AFTER the real direct reader's own
  // principal/RLS/TLS gates, not flags taken from HTTP or the model.
  producerVerified:true,readerVerified:true,rootVerified:true
 });
 // Production always uses the pinned root-owned protected prefix.
 const write=testHooks?.write??materializeCandidateOnce;
 const result=await write({candidate:bound,...(testHooks?.writeParams??{})});
 if(result?.stage!=='B00106_POSTNATIVE_ROOT_CANDIDATE_MATERIALIZED'||
    result?.generationId!==generationId||result?.grantsClaim!==false||
    result?.grantsExecution!==false||result?.grantsAck!==false)
   DENY('MATERIALIZATION_UNVERIFIED');
 return Object.freeze({
  stage:'B00106_POSTNATIVE_BOUND_ROOT_FILES_READY',
  generationId,claimMatchingIndependentReader:true,
  releaseSha256:result.rootReleaseSha256,
  claimsIssuedByThisModule:0,workerInvocations:0,ackIssued:0,
  grantsClaim:false,grantsExecution:false,grantsAck:false
 });
}
