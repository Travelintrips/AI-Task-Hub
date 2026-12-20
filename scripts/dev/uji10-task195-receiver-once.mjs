// Runs on the VPS, not DELL. The receiver's private key never leaves its
// dedicated host directory. Only the already configured DEV ACK credential
// in the existing container authenticates the local official receiver route.
import { createHash,createPrivateKey,createPublicKey,sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { SCOPE,receiverSigningBytes,verifyPersistedSourceForReceiver,verifyTrustConfiguration } from '../../artifacts/api-server/src/lib/uji10-task195-reconciliation.mjs';
const fp=key=>createHash('sha256').update(createPublicKey(key).export({type:'spki',format:'der'})).digest('hex');
const transportCode=String.raw`
const e=process.env;
if(e.NODE_ENV!=='development'||e.APP_ENV!=='development'||e.PORT!=='8080'||
   !e.AI_TASK_BRIDGE_ACK_TOKEN||e.AI_TASK_BRIDGE_ACK_TOKEN===e.AI_TASK_BRIDGE_TOKEN)throw Error('DEV_RECEIVER_AUTH_UNAVAILABLE');
const [phase,payload]=process.argv.slice(1);
if(!['receiver-evidence','ack'].includes(phase))throw Error('RECEIVER_PATH_DENIED');
const r=await fetch('http://127.0.0.1:8080/api/ai-tasks/195/openclaw-reconciliation/'+phase,{
 method:phase==='ack'?'POST':'GET',redirect:'error',headers:{Host:'dev-ai-task.cstlogistic.co.id',
 Authorization:'Bearer '+e.AI_TASK_BRIDGE_ACK_TOKEN,'Content-Type':'application/json'},
 body:phase==='ack'?payload:undefined,signal:AbortSignal.timeout(10000)});
if(!r.ok)throw Error('RECEIVER_HTTP_'+r.status);
process.stdout.write(JSON.stringify(await r.json()));
`;
function transport(phase,envelope) {
  // The token value is never printed, retrieved, copied, exported, or transmitted
  // to the source. The local app performs the existing authenticated request.
  return JSON.parse(execFileSync('docker',['exec','ai-task-development','node','--input-type=module','-e',
   transportCode,phase,...(envelope?[JSON.stringify(envelope)]:[])],{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','ignore']}));
}
export function receiveOnce({trust,privateKeyPath}) {
  verifyTrustConfiguration(trust);
  if(process.platform!=='linux')throw Error('VPS_LINUX_REQUIRED');
  const {ledger,sourceProof}=transport('receiver-evidence');
  const proof=verifyPersistedSourceForReceiver({trust,ledger,sourceProof});
  const key=createPrivateKey(readFileSync(privateKeyPath));
  if(fp(key)!==trust.receiverFingerprint)throw Error('RECEIVER_KEY_MISMATCH');
  const payload={kind:'UJI10_INDEPENDENT_RECEIVER_READBACK_V1',...SCOPE,sessionId:trust.sessionId,runId:trust.runId,
    resultSha256:trust.resultSha256,sourceLogSha256:trust.sourceLogSha256,bindingId:ledger.bindingId,nonce:ledger.nonce,
    sourceProofSha256:proof.sourceProofSha256,resultReceiptId:proof.resultReceiptId,
    verifiedAt:new Date().toISOString(),dispatched:false,verification:'PERSISTED_RESULT_AND_SOURCE_MATCH'};
  const envelope={payload,signature:sign(null,receiverSigningBytes(payload),key).toString('base64url')};
  const response=transport('ack',envelope).reconciliation;
  if(response?.bindingId!==ledger.bindingId||response.status!=='COMPLETED'||response.finalAckVerified!==true||!response.ackReceiptId)
    throw Error('DURABLE_ACK_NOT_RETURNED');
  return response;
}
