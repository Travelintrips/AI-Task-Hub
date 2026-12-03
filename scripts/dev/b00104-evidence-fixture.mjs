// Synthetic data for isolated tests only. These are never live worker receipts.
import { randomUUID } from 'node:crypto';
import { B00104_BATCH_ID, B00104_EVIDENCE_DIRECTORY, evidenceHash, canonicalJson, makeCheckpointProof } from '../../artifacts/api-server/src/lib/b00104-worker-evidence.mjs';
export function nativeFixture(payload,runId=randomUUID()) {
 return {status:'ok',runId,result:{payloads:[{text:JSON.stringify(payload)}],meta:{agentMeta:{terminalReceipt:{
  runId,turnId:runId,sessionId:randomUUID(),terminalDisposition:'visible',rerouted:false,successfulToolNames:['synthetic_fixture_tool']
 }}}}};
}
export function controlledFixture(scope={batchId:B00104_BATCH_ID,jobKey:'B001-04',bridgeJobId:randomUUID(),callbackId:'synthetic-controlled-callback'}) {
 const workerRun=nativeFixture({kind:'B00104_CONTROLLED_CHECKPOINT',outcome:'PARTIAL',...scope,
  sourceCommit:'a'.repeat(40),completedStep:'Synthetic fixture phase one only',remainingStep:'Synthetic fixture continuation only',
  evidenceFile:{path:B00104_EVIDENCE_DIRECTORY+'synthetic-phase1.json',sha256:'b'.repeat(64)},evidence:['synthetic fixture evidence, not actual OpenClaw work']});
 return {scope,workerRun};
}
export function proofFixture(input=controlledFixture()) {
 const proof=makeCheckpointProof({...input,normalClaim:{receiptId:randomUUID(),owner:'gpt02-dev',receivedAt:'2026-12-01T00:00:00.000Z'},
  previousCheckpoint:'historical synthetic checkpoint',recordedAt:'2026-12-01T00:00:01.000Z'});
 return {...input,proof};
}
export function functionalFixture(proof,scope) {
 const initial=JSON.parse(proof.workerRun.result.payloads[0].text);
 return nativeFixture({kind:'B00104_FUNCTIONAL_RESULT',outcome:'PASS',...scope,
  checkpointProofHash:proof.checkpointProofHash,initialSourceCommit:initial.sourceCommit,sourceCommit:'c'.repeat(40),
  completedStep:'Synthetic isolated continuation assertions only',
  checks:{checkpointRead:true,priorEvidenceSha256:initial.evidenceFile.sha256,continuationExitCode:0,passedTests:3,failedTests:0},
  evidenceFile:{path:B00104_EVIDENCE_DIRECTORY+'synthetic-phase2.json',sha256:'d'.repeat(64)}});
}
export const receiptFixture=workerRun=>({path:B00104_EVIDENCE_DIRECTORY+workerRun.runId+'.receipt.json',sha256:evidenceHash(canonicalJson(workerRun)+'\n')});
