// Real disposable PostgreSQL 17 TLS/SCRAM/RLS verification, never DEV/PROD.
// Invoked exclusively by the isolated Python QA fixture.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {insertB00106ApprovalEvidenceOnce as write,
 readB00106ApprovalEvidence as read,
 readB00106OwnerOtpAttemptEvidence as readOtpAttempt} from './b00106-owner-approval-evidence.mjs';
process.env.NODE_ENV='test';
const [certPath,portStr]=process.argv.slice(2);
assert.match(portStr??'',/^\d{4,5}$/);
const ca=readFileSync(certPath,'utf8');
const roles={
 writer:'ai_task_b00106_owner_approval_writer_dev',
 reader:'ai_task_b00106_owner_approval_reader_dev'
};
const password={
 writer:'QA_ONLY_B00106_APPROVAL_WRITER_2026',
 reader:'QA_ONLY_B00106_APPROVAL_READER_2026'
};
async function connect(kind){
 const c=new pg.Client({host:'127.0.0.1',port:Number(portStr),database:'postgres',
 user:roles[kind],password:password[kind],ssl:{
  ca,rejectUnauthorized:true,servername:'localhost',minVersion:'TLSv1.2'
 },connectionTimeoutMillis:5000,statement_timeout:7000});
 await c.connect();
 // Only the endpoint pin is replaced for disposable loopback QA;
 // database role/RLS/TLS observations remain real in this same session.
 assert.equal(c.connection.stream.authorized,true);
 c.__b00106ApprovalSyntheticTls=true;
 return c;
}
const evidence={
 job_id:B006_RECLAIM_BRIDGE,event_id:randomUUID(),
 owner_id_sha256:'1'.repeat(64),owner_session_sha256:'2'.repeat(64),
 review_sha256:'3'.repeat(64),source_sha256:'4'.repeat(64),
 command_sha256:'5'.repeat(64),otp_attempt_sha256:'6'.repeat(64)
};
const writerA=await connect('writer'),writerB=await connect('writer');
const reader=await connect('reader');
try{
 const writes=await Promise.all([write({client:writerA,evidence}),
  write({client:writerB,evidence})]);
 assert.deepEqual(writes.map(x=>x.inserted).sort(),[false,true]);
 assert.equal(writes.every(x=>x.ownerApprovalRecorded===false&&
  x.grantsClaim===false),true);
 const back=await read({client:reader,evidence});
 assert.equal(back.exactEventStored,true);
 assert.equal(back.ownerApprovalRecorded,false);
 const attempt={job_id:B006_RECLAIM_BRIDGE,
  nonce_sha256:'a'.repeat(64),otp_subject_sha256:'b'.repeat(64),
  explicit_consent_sha256:'c'.repeat(64),ticket_jti_sha256:'d'.repeat(64)};
 const attemptBack=await readOtpAttempt({client:reader,record:attempt});
 assert.equal(attemptBack.exactPersistedAttemptMatched,true);
 assert.equal(attemptBack.otpCodeVerifiedByThisModule,false);
 assert.equal(attemptBack.grantsClaim,false);
 await assert.rejects(readOtpAttempt({client:reader,record:{
  ...attempt,otp_subject_sha256:'f'.repeat(64)
 }}));
 await assert.rejects(reader.query(
  'SELECT created_at FROM ai_task_bridge.v2_owner_nonce_intents'));
 await assert.rejects(writerA.query(
  'SELECT nonce_sha256 FROM ai_task_bridge.v2_owner_nonce_intents'));
 await assert.rejects(read({client:reader,evidence:{...evidence,review_sha256:'f'.repeat(64)}}));
 await assert.rejects(writerA.query('DELETE FROM ai_task_bridge.b00106_owner_approval_evidence'));
 await assert.rejects(writerA.query('SELECT * FROM ai_task_bridge.b00106_owner_approval_evidence'));
 await assert.rejects(reader.query('DELETE FROM ai_task_bridge.b00106_owner_approval_evidence'));
 await assert.rejects(reader.query('INSERT INTO ai_task_bridge.b00106_owner_approval_evidence DEFAULT VALUES'));
 const tls=await reader.query('SELECT ssl,version FROM pg_stat_ssl WHERE pid=pg_backend_pid()');
 assert.equal(tls.rows[0].ssl,true);
 console.log('B00106_APPROVAL_PG17_TLS_SCRAM_RLS=PASS');
 console.log('CONCURRENT_INSERT=1; DUPLICATE=1; INDEPENDENT_READBACK=PASS; WRITE_FOR_READER=DENY; READ_FOR_WRITER=DENY');
 console.log('OTP_ATTEMPT_INDEPENDENT_READBACK=PASS; OTP_CODE_AUTHENTICATED_BY_READER=FALSE');
 console.log('OWNER_APPROVAL_IN_CST_DEV=FALSE; CLAIM=FALSE; ACK=FALSE; DEV_PROD_UNCHANGED=TRUE');
}finally{await Promise.allSettled([writerA.end(),writerB.end(),reader.end()])}
