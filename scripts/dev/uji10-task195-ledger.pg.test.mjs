// Requires a disposable local PostgreSQL fixture; never run against a live DEV/PROD URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { SCOPE, sourceSigningBytes, receiverSigningBytes, verifyPersistedSourceForReceiver } from '../../artifacts/api-server/src/lib/uji10-task195-reconciliation.mjs';
import { reserveReconciliation, persistRecoveredSource, readReceiverEvidence,
  persistRecoveredAck, readReconciliation, configuredScope, loadScopedTrust } from '../../artifacts/api-server/src/lib/uji10-task195-ledger.mjs';
const env=process.env;
if(env.UJI10_DISPOSABLE_DB!=='true'||env.PGHOST!=='uji10-ledger-pg'||env.PGDATABASE!=='uji10_fixture'||env.PGUSER!=='uji10_fixture')
 throw Error('DISPOSABLE_DATABASE_ONLY');
const require=createRequire(env.UJI10_PG_PACKAGE_PATH||new URL('../../artifacts/api-server/package.json',import.meta.url));
const {Pool}=require('pg');
const pool=new Pool({host:env.PGHOST,database:env.PGDATABASE,user:env.PGUSER,password:env.PGPASSWORD});
const src=generateKeyPairSync('ed25519'),rec=generateKeyPairSync('ed25519');
const fp=k=>createHash('sha256').update(k.export({type:'spki',format:'der'})).digest('hex');
const scope={...SCOPE,sessionId:'25cf327b-208e-4a0a-8f62-6d56897c749c',runId:'uji10-195-disposable-fixture',
 resultSha256:'b'.repeat(64),sourceLogSha256:'c'.repeat(64)};
const trust={...scope,enabled:true,sourcePublicKey:src.publicKey.export({type:'spki',format:'pem'}),
 receiverPublicKey:rec.publicKey.export({type:'spki',format:'pem'}),sourceFingerprint:fp(src.publicKey),receiverFingerprint:fp(rec.publicKey)};
const signEnvelope=(payload,bytes,key)=>({payload,signature:sign(null,bytes(payload),key).toString('base64url')});
const now=()=>new Date().toISOString();
const bad=async(p,regex)=>assert.rejects(p,regex);
test('isolated PostgreSQL: atomic reservation, source persistence, independent ACK and replay fence',async()=>{
 try{
  assert.equal(configuredScope({NODE_ENV:'production',APP_ENV:'development',UJI10_TASK195_ENABLED:'true'},'dev-ai-task.cstlogistic.co.id'),false);
  assert.equal(configuredScope({NODE_ENV:'development',APP_ENV:'development',UJI10_TASK195_ENABLED:'true'},'ai-task.cstlogistic.co.id'),false);
  assert.equal(configuredScope({NODE_ENV:'development',APP_ENV:'development',UJI10_TASK195_ENABLED:'true'},'dev-ai-task.cstlogistic.co.id'),true);
  await bad(loadScopedTrust(pool),/DEV_SCOPE_DENIED/);
  await pool.query(`INSERT INTO ai_task_bridge.uji10_task195_trust(task_id,environment,company_id,enabled,session_id,run_id,result_sha256,source_log_sha256,source_public_key,receiver_public_key,source_fingerprint,receiver_fingerprint)
    VALUES(195,'CST-DEV','default',true,$1,$2,$3,$4,$5,$6,$7,$8)`,
   [trust.sessionId,trust.runId,trust.resultSha256,trust.sourceLogSha256,trust.sourcePublicKey,trust.receiverPublicKey,trust.sourceFingerprint,trust.receiverFingerprint]);
  assert.equal((await loadScopedTrust(pool)).sourceFingerprint,trust.sourceFingerprint);
  assert.equal(await readReconciliation(pool,trust),null);
  // Original execution conflict must not allow a second source.
  await pool.query("INSERT INTO public.ai_execution_jobs(task_id,company_id) VALUES(195,'default')");
  await bad(reserveReconciliation(pool,trust,'fixture-owner'),/ORIGINAL_EXECUTION_ALREADY_EXISTS/);
  await pool.query("DELETE FROM public.ai_execution_jobs WHERE task_id=195");
  await pool.query('UPDATE ai_task_bridge.uji10_task195_trust SET enabled=false WHERE task_id=195');
  await bad(reserveReconciliation(pool,trust,'fixture-owner'),/DEV_SCOPE_DENIED/);
  await pool.query('UPDATE ai_task_bridge.uji10_task195_trust SET enabled=true WHERE task_id=195');
  const [a,b]=await Promise.all([reserveReconciliation(pool,trust,'fixture-owner'),reserveReconciliation(pool,trust,'fixture-owner')]);
  assert.equal(a.bindingId,b.bindingId);
  await bad(pool.query("INSERT INTO public.ai_execution_jobs(task_id,company_id) VALUES(195,'default')"),/UJI10_TASK195_RECONCILIATION_NO_REDISPATCH/);
  await pool.query("INSERT INTO public.ai_execution_jobs(task_id,company_id) VALUES(196,'default')");
  const p={kind:'UJI10_OPENCLAW_AUTHENTICATED_HISTORY_V1',...scope,bindingId:a.bindingId,nonce:a.nonce,
   observedAt:now(),requestCount:1,assistantResultCount:1,hasActiveRun:false,provenance:'AUTHENTICATED_GATEWAY_READBACK',signedAt:now()};
  const sourceProof=signEnvelope(p,sourceSigningBytes,src.privateKey);
  await bad(persistRecoveredSource(pool,trust,{payload:p,signature:''}),/SIGNATURE_REQUIRED/);
  assert.equal((await readReconciliation(pool,trust)).status,'RECONCILIATION_PENDING');
  const races=await Promise.allSettled([persistRecoveredSource(pool,trust,sourceProof),persistRecoveredSource(pool,trust,sourceProof)]);
  assert.equal(races.filter(r=>r.status==='fulfilled').length,1);
  assert.match(races.find(r=>r.status==='rejected').reason.message,/SOURCE_ALREADY_RECORDED/);
  const sourceReceipt=races.find(r=>r.status==='fulfilled').value;
  assert.equal(sourceReceipt.status,'WAITING_FOR_ACK');assert.equal(sourceReceipt.finalAckVerified,false);
  // Trust rotation cannot reinterpret an already persisted binding.
  const newReceiver=generateKeyPairSync('ed25519');
  await pool.query("UPDATE ai_task_bridge.uji10_task195_trust SET receiver_public_key=$1,receiver_fingerprint=$2 WHERE task_id=195",
   [newReceiver.publicKey.export({type:'spki',format:'pem'}),fp(newReceiver.publicKey)]);
  const changed=await loadScopedTrust(pool);
  await bad(readReceiverEvidence(pool,changed),/RECEIVER_STATE_DENIED/);
  await bad(readReceiverEvidence(pool,trust),/TRUST_CONFIGURATION_CHANGED/);
  await pool.query("UPDATE ai_task_bridge.uji10_task195_trust SET receiver_public_key=$1,receiver_fingerprint=$2 WHERE task_id=195",
   [trust.receiverPublicKey,trust.receiverFingerprint]);
  const evidence=await readReceiverEvidence(pool,trust);
  const verified=verifyPersistedSourceForReceiver({trust,...evidence});
  assert.equal(verified.resultReceiptId,sourceReceipt.resultReceiptId);
  const receiverPayload={kind:'UJI10_INDEPENDENT_RECEIVER_READBACK_V1',...scope,bindingId:a.bindingId,nonce:a.nonce,
   sourceProofSha256:verified.sourceProofSha256,resultReceiptId:verified.resultReceiptId,
   verifiedAt:now(),dispatched:false,verification:'PERSISTED_RESULT_AND_SOURCE_MATCH'};
  await bad(persistRecoveredAck(pool,trust,signEnvelope(receiverPayload,receiverSigningBytes,src.privateKey)),/SIGNATURE_INVALID/);
  assert.equal((await readReconciliation(pool,trust)).status,'WAITING_FOR_ACK');
  const receiverProof=signEnvelope(receiverPayload,receiverSigningBytes,rec.privateKey);
  const acks=await Promise.allSettled([persistRecoveredAck(pool,trust,receiverProof),persistRecoveredAck(pool,trust,receiverProof)]);
  assert.equal(acks.filter(r=>r.status==='fulfilled').length,1);
  assert.match(acks.find(r=>r.status==='rejected').reason.message,/RECEIVER_STATE_DENIED/);
  const ack=acks.find(r=>r.status==='fulfilled').value, reread=await readReconciliation(pool,trust);
  assert.equal(reread.status,'COMPLETED');assert.equal(reread.finalAckVerified,true);
  assert.equal(reread.ackReceiptId,ack.ackReceiptId);assert.equal(reread.dispatched,false);
  const db=await pool.query('SELECT count(*)::int AS n,count(ack_receipt_id)::int AS a FROM ai_task_bridge.uji10_task195_reconciliation');
  assert.deepEqual(db.rows[0],{n:1,a:1});
  assert.equal((await pool.query("SELECT status FROM public.ai_tasks WHERE id=195")).rows[0].status,'new_inquiry');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM public.ai_execution_jobs WHERE task_id=195')).rows[0].n,0);
 } finally {await pool.end();}
});
