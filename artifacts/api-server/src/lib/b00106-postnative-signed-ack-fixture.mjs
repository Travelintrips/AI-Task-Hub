// Synthetic signed ACK fixture, disposable private keys never stored in files.
import {randomBytes,createHash,generateKeyPairSync,sign} from 'node:crypto';
import {evidenceHash,B006_BATCH,B006_JOB} from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {reviewB00106PostnativeIndependentReceiver as crossReview}
 from './b00106-postnative-independent-receiver.mjs';
import {makeSyntheticB00106AckFixture as fixture}
 from './b00106-postnative-independent-receiver-fixture.mjs';
import {b00106AckEventsSha256,b00106PostnativeReceiverSigningBytes}
 from './b00106-postnative-signed-receiver.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const key=()=>{
 const pair=generateKeyPairSync('ed25519');
 return {secret:pair.privateKey,publicKeyPem:pair.publicKey.export({
  format:'pem',type:'spki'}),
  spkiSha256:sha(pair.publicKey.export({format:'der',type:'spki'}))};
};
const KINDS={
 observer:'B00106_POSTNATIVE_NATIVE_OBSERVER_ACK_ATTESTATION_V1',
 receiver:'B00106_POSTNATIVE_INDEPENDENT_RECEIVER_ACK_ATTESTATION_V1'
};
export function makeSignedAckFixture(options={}){
 const args=fixture(options).args,now=Date.now();
 const first=key(),second=key(),review=crossReview(args);
 const common={
  version:1,environment:'CST-DEV',batchId:B006_BATCH,jobKey:B006_JOB,
  bridgeJobId:B006_RECLAIM_BRIDGE,generationId:review.generationId,
  sourceCommit:POSTNATIVE_SOURCE,failureProofHash:review.genuineFailureProofHash,
  solutionProofHash:review.solverProofHash,
  executionProofHash:review.executionProofHash,
  resultReceiptId:review.resultReceiptId,callbackId:review.callbackId,
  receiver:args.receiver,observedSha256:evidenceHash(args.observed),
  dbHistorySha256:b00106AckEventsSha256(args.eventRows),
  resultSummarySha256:evidenceHash(args.preflight.proofs.execution.summary),
  nonce:randomBytes(32).toString('base64url'),
  issuedAt:new Date(now-1000).toISOString(),
  expiresAt:new Date(now+90000).toISOString()
 };
 const makeEnvelope=(role,claims,signer)=>{
  return {claims,signature:sign(null,b00106PostnativeReceiverSigningBytes(role,claims),
   signer.secret).toString('base64url')};
 };
 return {
  ...args,now,first,second,common,makeEnvelope,
  observerAttestation:makeEnvelope('observer',{kind:KINDS.observer,...common},first),
  receiverAttestation:makeEnvelope('receiver',{kind:KINDS.receiver,...common},second),
  trustedPins:{
   observer:{publicKeyPem:first.publicKeyPem,spkiSha256:first.spkiSha256},
   receiver:{publicKeyPem:second.publicKeyPem,spkiSha256:second.spkiSha256}
  }
 };
}
