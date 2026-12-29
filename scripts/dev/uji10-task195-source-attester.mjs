import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { SCOPE,sourceSigningBytes,verifyRecoveredSource,verifyTrustConfiguration } from '../../artifacts/api-server/src/lib/uji10-task195-reconciliation.mjs';
const sha=data=>createHash('sha256').update(data).digest('hex');
const deny=()=>{throw Error('AUTHENTICATED_HISTORY_MISMATCH');};
export function verifyExactHistory(history,trust,archivedLog) {
  const h=history;
  if (!h || h.sessionId!==trust.sessionId || h.sessionInfo?.sessionId!==trust.sessionId ||
      h.hasMore!==false || !Array.isArray(h.messages) || h.totalMessages!==h.messages.length ||
      h.sessionInfo.lastRunId!==trust.runId || h.sessionInfo.hasActiveRun!==false ||
      h.sessionInfo.status!=='done' || !Array.isArray(h.sessionInfo.activeRunIds) || h.sessionInfo.activeRunIds.length ||
      h.pendingInputs?.total!==0 || h.pendingInputs?.queuedCount!==0) deny();
  const requests=h.messages.map((m,i)=>({m,i})).filter(({m})=>m.role==='user'&&
    typeof m.content==='string'&&m.content.includes(trust.runId));
  if(requests.length!==1||requests[0].i!==h.messages.length-2) deny();
  const last=h.messages.at(-1);
  if(last?.role!=='assistant'||last.stopReason!=='stop'||
     !Array.isArray(last.content)||last.content.length!==1||last.content[0].type!=='text') deny();
  const matches=h.messages.filter(m=>m.role==='assistant'&&Array.isArray(m.content)&&
       m.content.some(c=>c.type==='text'&&typeof c.text==='string'&&c.text.includes(SCOPE.result)));
  if(matches.length!==1) deny();
  const result=JSON.parse(last.content[0].text);
  if(result.task!==SCOPE.taskId||result.checkpoint!==SCOPE.checkpoint||result.digitSum!==15||
    result.result!==SCOPE.result||result.finalAckVerified!==false||
    sha(JSON.stringify(result))!==trust.resultSha256||sha(archivedLog)!==trust.sourceLogSha256) deny();
  return {requestCount:1,assistantResultCount:1,hasActiveRun:false};
}
// The actual gateway RPC is invoked locally on DELL via the existing
// authenticated loopback CLI. No caller-supplied message data is accepted.
export async function attestFromDell({trust,ledger,directory}) {
  verifyTrustConfiguration(trust);
  if(process.platform!=='win32') throw Error('DELL_WINDOWS_REQUIRED');
  const root=resolve(directory),require=createRequire(resolve(root,'abort-rpc.cjs'));
  const {rpc}=require(resolve(root,'abort-rpc.cjs'));
  const h=rpc('chat.history',{sessionKey:trust.sessionKey,limit:100});
  if(h.sessionKey!==trust.sessionKey) deny();
  const observedAt=new Date().toISOString();
  const verified=verifyExactHistory(h,trust,readFileSync(resolve(root,'reviewer-resume-authorized-20261220-082932-502.log')));
  const key=createPrivateKey(readFileSync(resolve(root,'private','source-ed25519.pem')));
  if(sha(createPublicKey(key).export({type:'spki',format:'der'}))!==trust.sourceFingerprint) throw Error('SOURCE_KEY_MISMATCH');
  const payload={kind:'UJI10_OPENCLAW_AUTHENTICATED_HISTORY_V1',...SCOPE,sessionId:trust.sessionId,runId:trust.runId,
    resultSha256:trust.resultSha256,sourceLogSha256:trust.sourceLogSha256,bindingId:ledger.bindingId,nonce:ledger.nonce,
    observedAt,...verified,provenance:'AUTHENTICATED_GATEWAY_READBACK',signedAt:new Date().toISOString()};
  const envelope={payload,signature:sign(null,sourceSigningBytes(payload),key).toString('base64url')};
  verifyRecoveredSource({trust,ledger,sourceProof:envelope});
  const response=await fetch('https://dev-ai-task.cstlogistic.co.id/api/ai-tasks/195/openclaw-reconciliation/source',{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(envelope),
    signal:AbortSignal.timeout(15000)});
  if(response.status!==202) throw Error('SOURCE_ENDPOINT_REJECTED_'+response.status);
  const body=await response.json();
  if(body.reconciliation?.bindingId!==ledger.bindingId||body.reconciliation?.status!=='WAITING_FOR_ACK'||
     body.reconciliation.finalAckVerified!==false) throw Error('UNEXPECTED_SOURCE_READBACK');
  return body.reconciliation;
}
