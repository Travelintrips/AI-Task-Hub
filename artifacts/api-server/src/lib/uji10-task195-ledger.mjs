import { randomBytes, randomUUID } from 'node:crypto';
import { SCOPE, verifyRecoveredSource, verifyRecoveredReceiver, verifyTrustConfiguration, verifyPersistedSourceForReceiver } from './uji10-task195-reconciliation.mjs';

const TABLE = 'ai_task_bridge.uji10_task195_reconciliation';
const fail = code => { throw new Error(code); };
const time = value => value == null ? null : new Date(value).toISOString();
// Never expose archived messages, envelopes, or credentials through owner readback.
function state(r) {
  if (!r) return null;
  return {
    environment: r.environment, companyId: r.company_id, taskId: r.task_id, taskNumber: r.task_number,
    bindingId: r.binding_id, sessionId: r.session_id, runId: r.run_id, nonce: r.nonce,
    challengeIssuedAt: time(r.challenge_issued_at), challengeExpiresAt: time(r.challenge_expires_at),
    status: r.status, dispatched: false, originalExecutionId: null,
    sourceProofSha256: r.source_proof_sha256, resultReceiptId: r.result_receipt_id,
    resultPersistedAt: time(r.result_persisted_at), ackReceiptId: r.ack_receipt_id,
    receiverProofSha256: r.receiver_proof_sha256, ackPersistedAt: time(r.ack_persisted_at)
  };
}
function publicReceipt(r) {
  if (!r) return null;
  const {nonce, sessionId, ...s} = state(r);
  return { ...s, result: r.result_receipt_id ? SCOPE.result : null,
    finalAckVerified: r.status === 'COMPLETED' && !!r.ack_receipt_id && !!r.ack_persisted_at &&
      !!r.source_proof_sha256 && !!r.receiver_proof_sha256 };
}
export function configuredScope(env, hostname) {
  return env.NODE_ENV === 'development' && env.APP_ENV === 'development' &&
    hostname === 'dev-ai-task.cstlogistic.co.id';
}
function assertTrust(trust) { verifyTrustConfiguration(trust); }
const trustTable='ai_task_bridge.uji10_task195_trust';
const mappedTrust=r=>r?({enabled:r.enabled,environment:r.environment,companyId:r.company_id,taskId:r.task_id,
  sessionId:r.session_id,runId:r.run_id,resultSha256:r.result_sha256,sourceLogSha256:r.source_log_sha256,
  sourcePublicKey:r.source_public_key,receiverPublicKey:r.receiver_public_key,
  sourceFingerprint:r.source_fingerprint,receiverFingerprint:r.receiver_fingerprint}):null;
export async function loadScopedTrust(pool) {
 const {rows}=await pool.query('SELECT * FROM '+trustTable+' WHERE task_id=$1 AND enabled=true',[SCOPE.taskId]);
 const trust=mappedTrust(rows[0]); assertTrust(trust); return trust;
}
async function lockTrust(client,trust) {
 const {rows}=await client.query('SELECT * FROM '+trustTable+' WHERE task_id=$1 AND enabled=true FOR SHARE',[SCOPE.taskId]);
 const actual=mappedTrust(rows[0]); assertTrust(actual);
 if(Object.keys(actual).some(k=>actual[k]!==trust[k])) fail('TRUST_CONFIGURATION_CHANGED');
}
async function transaction(pool, fn) {
 const client = await pool.connect();
 try {
  await client.query('BEGIN');
  const result = await fn(client);
  await client.query('COMMIT');
  return result;
 } catch (error) {
  await client.query('ROLLBACK').catch(()=>{});
  throw error;
 } finally { client.release(); }
}
async function lockTask(client) {
 const {rows} = await client.query(
   'SELECT id,company_id,task_number,title,status FROM public.ai_tasks WHERE id=$1 AND company_id=$2 AND task_number=$3 FOR UPDATE',
   [SCOPE.taskId,SCOPE.companyId,SCOPE.taskNumber]);
 if (rows.length!==1 || rows[0].title!=='[INTERNAL-E2E] UJI-10-E2E-20261220 (CST-DEV / HOLD)' ||
     rows[0].status!=='new_inquiry') fail('TASK_IDENTITY_DENIED');
 // The exact task is also blocked in the normal execution POST when this path is enabled.
 const existing = await client.query(
   'SELECT 1 FROM public.ai_execution_jobs WHERE task_id=$1 AND company_id=$2 LIMIT 1',
   [SCOPE.taskId,SCOPE.companyId]);
 if (existing.rows.length) fail('ORIGINAL_EXECUTION_ALREADY_EXISTS');
}
async function lockRow(client) {
 const {rows} = await client.query('SELECT * FROM '+TABLE+' WHERE task_id=$1 FOR UPDATE',[SCOPE.taskId]);
 return rows[0]??null;
}
const matchesTrust = (r, trust) => r && r.session_id===trust.sessionId && r.run_id===trust.runId &&
 r.source_fingerprint===trust.sourceFingerprint && r.receiver_fingerprint===trust.receiverFingerprint;
export async function reserveReconciliation(pool,trust,ownerId) {
 assertTrust(trust);
 if (typeof ownerId!=='string'||ownerId.length<1||ownerId.length>180) fail('OWNER_REQUIRED');
 return transaction(pool,async client=>{
  await lockTrust(client,trust);
  await lockTask(client);
  const previous=await lockRow(client);
  if (previous) {
   if (!matchesTrust(previous,trust)) fail('BINDING_CONFLICT');
   // No deletion or challenge renewal after a recorded result. An expired
   // empty reservation may be refreshed by its authenticated Owner.
   if (previous.status!=='RECONCILIATION_PENDING' || new Date(previous.challenge_expires_at).getTime()>Date.now())
    return state(previous);
   if(previous.owner_id!==ownerId) fail('OWNER_MISMATCH');
   const {rows}=await client.query('UPDATE '+TABLE+' SET nonce=$2,challenge_issued_at=clock_timestamp(),challenge_expires_at=clock_timestamp()+interval \'4 minutes\' WHERE binding_id=$1 AND status=\'RECONCILIATION_PENDING\' RETURNING *',[previous.binding_id,randomBytes(32).toString('hex')]);
   return state(rows[0]);
  }
  const {rows}=await client.query('INSERT INTO '+TABLE+' (binding_id,task_id,company_id,task_number,environment,session_id,run_id,source_fingerprint,receiver_fingerprint,nonce,challenge_issued_at,challenge_expires_at,owner_id,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,clock_timestamp(),clock_timestamp()+interval \'4 minutes\',$11,\'RECONCILIATION_PENDING\') RETURNING *',
   [randomUUID(),SCOPE.taskId,SCOPE.companyId,SCOPE.taskNumber,SCOPE.environment,trust.sessionId,trust.runId,trust.sourceFingerprint,trust.receiverFingerprint,randomBytes(32).toString('hex'),ownerId]);
  return state(rows[0]);
 });
}
export async function persistRecoveredSource(pool,trust,envelope) {
 assertTrust(trust);
 return transaction(pool,async client=>{
  await lockTrust(client,trust);
  await lockTask(client);
  const row=await lockRow(client);
  if (!matchesTrust(row,trust)) fail('BINDING_REQUIRED');
  const verified=verifyRecoveredSource({trust,ledger:state(row),sourceProof:envelope});
  const {rows}=await client.query('UPDATE '+TABLE+' SET status=\'WAITING_FOR_ACK\',source_proof=$2::jsonb,source_proof_sha256=$3,result_receipt_id=$4,result_persisted_at=clock_timestamp() WHERE binding_id=$1 AND status=\'RECONCILIATION_PENDING\' RETURNING *',
   [row.binding_id,JSON.stringify(envelope),verified.sourceProofSha256,randomUUID()]);
  if(rows.length!==1) fail('SOURCE_WRITE_CONFLICT');
  return publicReceipt(rows[0]);
 });
}
// Only the independently authenticated receiver may retrieve this persisted
// envelope. It must verify it before signing its own receipt.
export async function readReceiverEvidence(pool,trust) {
 assertTrust(trust);
 return transaction(pool,async client=>{
  await lockTrust(client,trust);
  await lockTask(client);
  const row=await lockRow(client);
  if (!matchesTrust(row,trust) || row.status!=='WAITING_FOR_ACK') fail('RECEIVER_STATE_DENIED');
  const ledger=state(row),sourceProof=row.source_proof;
  verifyPersistedSourceForReceiver({trust,ledger,sourceProof});
  return {ledger,sourceProof};
 });
}
export async function persistRecoveredAck(pool,trust,receiverProof) {
 assertTrust(trust);
 return transaction(pool,async client=>{
  await lockTrust(client,trust);
  await lockTask(client);
  const row=await lockRow(client);
  if (!matchesTrust(row,trust)) fail('BINDING_REQUIRED');
  const verified=verifyRecoveredReceiver({trust,ledger:state(row),sourceProof:row.source_proof,receiverProof});
  const {rows}=await client.query('UPDATE '+TABLE+' SET status=\'COMPLETED\',receiver_proof=$2::jsonb,receiver_proof_sha256=$3,ack_receipt_id=$4,ack_persisted_at=clock_timestamp() WHERE binding_id=$1 AND status=\'WAITING_FOR_ACK\' RETURNING *',
   [row.binding_id,JSON.stringify(receiverProof),verified.receiverProofSha256,randomUUID()]);
  if(rows.length!==1) fail('ACK_WRITE_CONFLICT');
  return publicReceipt(rows[0]);
 });
}
export async function readReconciliation(pool,trust) {
 assertTrust(trust);
 return transaction(pool,async client=>{
  await lockTrust(client,trust);
  const {rows}=await client.query('SELECT * FROM '+TABLE+' WHERE task_id=$1',[SCOPE.taskId]);
  if(!rows.length) return null;
  if(!matchesTrust(rows[0],trust)) fail('BINDING_CONFLICT');
  return publicReceipt(rows[0]);
 });
}
