import {REPLACEMENT_ACTION} from './b00106-replacement-generation.mjs';
import {isB00106RecoveryLiveEnabled} from './b00106-recovery-runtime-gate.mjs';
import {SUCCESSOR_ACTION} from './b00106-successor-reservation.mjs';
import {isB00106SuccessorLiveEnabled} from './b00106-successor-runtime-gate.mjs';
import {requireCurrentReplacementOtpAuthorization} from './b00106-successor-checkpoint-client.mjs';
import {requireSuccessorDirectTls} from './b00106-successor-db-client.mjs';
const successorFixture=()=>process.env.NODE_TEST_CONTEXT==='child-v8'&&process.env.NODE_ENV==='test'&&
 process.env.APP_ENV==='development'&&process.env.B00106_SUCCESSOR_OTP_FIXTURE_ENABLED==='true';
// B001-06 exact-action V2 issue / consumption ledger adapter, SOURCE ONLY.
// No route or credential creation. No Google auth, email, signature or worker.
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const ACTION='APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT';
const RECOVERY_ACTION='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
const RECOVERY_ISSUE='ai_task_bridge.b00106_recovery_otp_issues';
const RECOVERY_CONSUME='ai_task_bridge.b00106_recovery_otp_attempts';
const RECOVERY_CONFIRM='ai_task_bridge.b00106_recovery_otp_confirmations';
const RECOVERY_CONFIRM_WRITER='ai_task_b00106_consent_writer_dev';
const ISSUER='ai_task_b00106_v2_owner_issuer_dev';
const ISSUE='ai_task_bridge.b00106_v2_action_otp_issues';
const CONSUME='ai_task_bridge.b00106_v2_action_otp_consumptions';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fail=x=>{throw Error('B00106_V2_ACTION_LEDGER_'+x)};
const exact=(value,fields)=>value&&typeof value==='object'&&
 !Array.isArray(value)&&Object.keys(value).sort().join('|')===fields.slice().sort().join('|');
export const B00106_V2_ACTION_ISSUE_FIELDS=Object.freeze([
 'jobId','action','custodianReceiptSha256','ownerSessionSha256',
 'ticketSha256','issueNonceSha256','issuedAt','expiresAt']);
export const B00106_V2_ACTION_CONSUME_FIELDS=Object.freeze([
 'jobId','action','issueNonceSha256','consentSha256',
 'otpAttemptSha256','custodianReceiptSha256']);
export const B00106_RECOVERY_ISSUE_FIELDS=Object.freeze([
 'jobId','action','historicalReceiptSha256','snapshotSha256','candidateSha',
 'reviewEvidenceSha256','ownerSessionSha256','ticketSha256','issueNonceSha256','issuedAt','expiresAt']);
export const B00106_RECOVERY_ATTEMPT_FIELDS=Object.freeze([
 'jobId','action','historicalReceiptSha256','snapshotSha256','candidateSha',
 'reviewEvidenceSha256','ticketSha256','issueNonceSha256','consentSha256','otpAttemptSha256']);
export const B00106_RECOVERY_ISSUE_INSERT=`INSERT INTO ${RECOVERY_ISSUE}
(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,
 review_evidence_sha256,owner_session_sha256,ticket_sha256,issue_nonce_sha256,issued_at,expires_at)
VALUES ($1::uuid,$2::text,$3::text,$4::text,$5::text,$6::text,$7::text,$8::text,$9::text,$10::timestamptz,$11::timestamptz)`;
export const B00106_RECOVERY_ATTEMPT_INSERT=`INSERT INTO ${RECOVERY_CONSUME}
(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,
 review_evidence_sha256,ticket_sha256,issue_nonce_sha256,consent_sha256,otp_attempt_sha256)
VALUES ($1::uuid,$2::text,$3::text,$4::text,$5::text,$6::text,$7::text,$8::text,$9::text,$10::text)`;
export const B00106_RECOVERY_CONFIRM_INSERT=B00106_RECOVERY_ATTEMPT_INSERT.replace(RECOVERY_CONSUME,RECOVERY_CONFIRM);
const recoveryTable=kind=>kind==='issue'?RECOVERY_ISSUE:kind==='confirm'?RECOVERY_CONFIRM:RECOVERY_CONSUME;
const identitySql=`SELECT current_user::text AS current_role,session_user::text AS login_role,
 current_database()::text AS db,current_setting('transaction_isolation')::text AS isolation,
 current_setting('transaction_read_only')::text AS readonly,
 coalesce((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls,
 r.rolcanlogin,r.rolconnlimit,r.rolsuper,r.rolbypassrls,r.rolinherit,
 current_setting('cst.b00106_successor_fixture',true) AS fixture,
 (inet_server_addr() IS NULL OR inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet) OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local_fixture
 FROM pg_catalog.pg_roles r WHERE r.rolname=current_user`;
// Only the existing explicitly gated successor test adapters may use the
// marked disposable registry database. Even there TLS remains mandatory.
const replacementFixture=()=>successorFixture()&&process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED==='true'&&process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY==='true';
const allowedDb=(a,successor,replacement=false,liveReplacement=false)=>((!replacement||liveReplacement)&&a?.db==='postgres'&&(!liveReplacement||a.fixture==null))||!liveReplacement&&successor&&successorFixture()&&
 process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY==='true'&&a?.db==='b00106_successor_registry_qa'&&
 a.fixture==='DISPOSABLE_REGISTRY_ONLY'&&a.local_fixture===true;
export const B00106_V2_ACTION_ISSUE_INSERT=`INSERT INTO ${ISSUE}
(job_id,action,custodian_receipt_sha256,owner_session_sha256,
 ticket_sha256,issue_nonce_sha256,issued_at,expires_at)
VALUES ($1::uuid,$2::text,$3::text,$4::text,$5::text,$6::text,$7::timestamptz,$8::timestamptz)`;
export const B00106_V2_ACTION_CONSUME_INSERT=`INSERT INTO ${CONSUME}
(job_id,action,issue_nonce_sha256,consent_sha256,
 otp_attempt_sha256,custodian_receipt_sha256)
VALUES ($1::uuid,$2::text,$3::text,$4::text,$5::text,$6::text)`;
const grantsSql=`SELECT c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,
 has_any_column_privilege(current_user,c.oid,'INSERT') AS can_insert,
 has_any_column_privilege(current_user,c.oid,'SELECT') AS can_select,
 has_any_column_privilege(current_user,c.oid,'UPDATE') AS can_update,
 has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,
 has_table_privilege(current_user,c.oid,'TRIGGER') AS can_trigger,
 has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,
 has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS can_create
 FROM pg_catalog.pg_class c WHERE c.oid=$1::regclass`;
function valid(record,kind,recovery,successor=false,replacement=false){
 const fields=recovery?(kind==='issue'?B00106_RECOVERY_ISSUE_FIELDS:B00106_RECOVERY_ATTEMPT_FIELDS):
  (kind==='issue'?B00106_V2_ACTION_ISSUE_FIELDS:B00106_V2_ACTION_CONSUME_FIELDS);
 if(!exact(record,fields)||record.jobId!==BRIDGE||record.action!==(replacement?REPLACEMENT_ACTION:successor?SUCCESSOR_ACTION:recovery?RECOVERY_ACTION:ACTION))
  fail('EXACT_ACTION_AND_FIELDS_REQUIRED');
 const hashes=kind==='issue'?fields.slice(2,-2):fields.slice(2);
 if(hashes.some(k=>k==='candidateSha'?typeof record[k]!=='string'||!/^[a-f0-9]{40}$/.test(record[k]):!hex(record[k])))fail('HASH_SHAPE_REQUIRED');
 if(kind==='issue'){
  const issued=Date.parse(record.issuedAt),expires=Date.parse(record.expiresAt);
  if(!Number.isFinite(issued)||!Number.isFinite(expires)||
    new Date(issued).toISOString()!==record.issuedAt||
    new Date(expires).toISOString()!==record.expiresAt||
    expires<=issued||expires-issued>300000)
   fail('BOUNDED_TICKET_TIME_REQUIRED');
 }
 return fields.map(k=>record[k]);
}
function requireReplacementRecord(authority,record){
 const current=requireCurrentReplacementOtpAuthorization({checkpoint:authority?.checkpoint,reviewEvidence:authority?.reviewEvidence});
 const m=current.manifest;
 if(record?.action!==REPLACEMENT_ACTION||record.snapshotSha256!==current.manifestSha256||
  record.historicalReceiptSha256!==m.archivedReceiptSha256||record.candidateSha!==m.candidateSha||
  record.reviewEvidenceSha256!==m.reviewEvidenceSha256)fail('REPLACEMENT_AUTHENTICATED_MANIFEST_MISMATCH');
}
async function writeOnce({client,record,kind,recovery=false,authority}={},successor=false,replacement=false,liveReplacement=false){
 if(liveReplacement)requireReplacementRecord(authority,record);
 if(replacement&&!liveReplacement&&!replacementFixture())fail('REPLACEMENT_RUNTIME_UNMOUNTED');
 if(successor&&!successorFixture()&&!isB00106SuccessorLiveEnabled())fail('SUCCESSOR_RUNTIME_UNMOUNTED');
 // Recovery and successor have separate reviewed-image gates.
 if(recovery&&!(successor?isB00106SuccessorLiveEnabled():isB00106RecoveryLiveEnabled())&&!(process.env.NODE_TEST_CONTEXT==='child-v8'&&process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'))
  fail('RECOVERY_RUNTIME_NOT_ENABLED');
 const fields=valid(record,kind,recovery,successor,replacement);
 if(!client||typeof client.query!=='function')fail('DEDICATED_CLIENT_REQUIRED');
 let started=false,commitStarted=false,committed=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE');
  started=true;
  const auth=await client.query(identitySql),a=auth?.rows?.[0];
  const expectedRole=recovery&&kind==='confirm'?RECOVERY_CONFIRM_WRITER:ISSUER;
  if(successor&&!successorFixture())requireSuccessorDirectTls(client,expectedRole);
  if(auth?.rowCount!==1||a?.current_role!==expectedRole||a.login_role!==expectedRole||
     !allowedDb(a,successor,replacement,liveReplacement)||a.isolation!=='serializable'||a.readonly!=='off'||
     a.tls!==true||a.rolcanlogin!==true||a.rolconnlimit!==(recovery&&kind==='confirm'?2:1)||
     a.rolsuper!==false||a.rolbypassrls!==false||a.rolinherit!==false)
   fail('EXACT_DIRECT_TLS_ISSUER_REQUIRED');
  const table=recovery?recoveryTable(kind):(kind==='issue'?ISSUE:CONSUME);
  const grants=await client.query(grantsSql,[table]),g=grants?.rows?.[0];
  if(grants?.rowCount!==1||g?.rls!==true||g.force_rls!==true||
    g.can_insert!==true||g.can_select!==false||g.can_update!==false||
    g.can_delete!==false||g.can_trigger!==false||g.can_truncate!==false||
    g.can_create!==false)fail('INSERT_ONLY_FORCE_RLS_REQUIRED');
  const sql=recovery?(kind==='issue'?B00106_RECOVERY_ISSUE_INSERT:kind==='confirm'?B00106_RECOVERY_CONFIRM_INSERT:B00106_RECOVERY_ATTEMPT_INSERT):
   (kind==='issue'?B00106_V2_ACTION_ISSUE_INSERT:B00106_V2_ACTION_CONSUME_INSERT);
  const saved=await client.query(sql,fields);
  if(saved?.rowCount!==1)fail('EXACT_ONE_INSERT_REQUIRED');
  commitStarted=true;
  await client.query('COMMIT');committed=true;
  return Object.freeze({kind:recovery?(kind==='issue'?'B00106_RECOVERY_ISSUE_RECORDED':kind==='confirm'?'B00106_RECOVERY_CONFIRMATION_RECORDED_SOURCE_ONLY':'B00106_RECOVERY_ATTEMPT_CONSUMED'):
   (kind==='issue'?'B00106_V2_ACTION_ISSUE_RECORDED':'B00106_V2_ACTION_ATTEMPT_CONSUMED'),accepted:true,rowCount:1,
   authenticatedByDbPort:true,ownerAuthenticated:false,otpValidated:false,
   issuerSigned:false,grantsOwnerApproval:false,grantsClaim:false,
   grantsExecution:false,grantsAck:false});
 }catch(e){
  if(started&&!committed)await client.query('ROLLBACK').catch(()=>{});
  if(commitStarted)fail('COMMIT_OUTCOME_UNCERTAIN_NO_RETRY');
  if(e?.code==='23505')return Object.freeze({accepted:false,rowCount:0,
   reason:'ACTION_ALREADY_USED',grantsClaim:false,grantsOwnerApproval:false});
  if(String(e?.message).startsWith('B00106_V2_ACTION_LEDGER_'))throw e;
  fail('DATABASE_REJECTED_NO_RETRY');
 }
}
export const reserveB00106V2ActionIssueOnce=input=>writeOnce({...input,kind:'issue',recovery:false});
export const consumeB00106V2ActionOtpOnce=input=>writeOnce({...input,kind:'consume',recovery:false});

export const reserveB00106RecoveryIssueOnce=input=>writeOnce({...input,kind:'issue',recovery:true});
export const consumeB00106RecoveryAttemptOnce=input=>writeOnce({...input,kind:'consume',recovery:true});

// Separate reader verifies the exact committed reservation/attempt. A row
// proves persistence, NOT that an OTP was correct or Owner approved.
const RECOVERY_READER='ai_task_b00106_owner_approval_reader_dev';
const snake=k=>k.replace(/[A-Z]/g,c=>'_'+c.toLowerCase());
async function readRecoveryRecord({client,record,kind,authority}={},successor=false,replacement=false,liveReplacement=false){
 if(liveReplacement)requireReplacementRecord(authority,record);
 if(replacement&&!liveReplacement&&!replacementFixture())fail('REPLACEMENT_RUNTIME_UNMOUNTED');
 if(successor&&!successorFixture()&&!isB00106SuccessorLiveEnabled())fail('SUCCESSOR_RUNTIME_UNMOUNTED');
 if(!(successor?isB00106SuccessorLiveEnabled():isB00106RecoveryLiveEnabled())&&!(process.env.NODE_TEST_CONTEXT==='child-v8'&&process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'))
  fail('RECOVERY_RUNTIME_NOT_ENABLED');
 const values=valid(record,kind,true,successor,replacement);
 const fields=kind==='issue'?B00106_RECOVERY_ISSUE_FIELDS:B00106_RECOVERY_ATTEMPT_FIELDS;
 const table=recoveryTable(kind);
 if(!client||typeof client.query!=='function')fail('DEDICATED_READER_REQUIRED');
 let started=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');started=true;
  const auth=await client.query(identitySql),a=auth?.rows?.[0];
  if(successor&&!successorFixture())requireSuccessorDirectTls(client,RECOVERY_READER);
  if(auth?.rowCount!==1||a?.current_role!==RECOVERY_READER||a.login_role!==RECOVERY_READER||
    !allowedDb(a,successor,replacement,liveReplacement)||a.isolation!=='repeatable read'||a.readonly!=='on'||
    a.tls!==true||a.rolcanlogin!==true||a.rolconnlimit!==1||
    a.rolsuper!==false||a.rolbypassrls!==false||a.rolinherit!==false)
   fail('EXACT_DIRECT_TLS_READER_REQUIRED');
  const grants=await client.query(grantsSql,[table]),g=grants?.rows?.[0];
  if(grants?.rowCount!==1||g?.rls!==true||g.force_rls!==true||
    g.can_insert!==false||g.can_select!==true||g.can_update!==false||
    g.can_delete!==false||g.can_trigger!==false||g.can_truncate!==false||g.can_create!==false)
   fail('READ_ONLY_FORCE_RLS_REQUIRED');
  const query='SELECT '+fields.map(snake).join(',')+' FROM '+table+
    ' WHERE job_id=$1::uuid AND action=$2::text'+(successor?' AND issue_nonce_sha256=$3::text':'')+' LIMIT 2';
  const found=await client.query(query,[BRIDGE,replacement?REPLACEMENT_ACTION:successor?SUCCESSOR_ACTION:RECOVERY_ACTION,...(successor?[record.issueNonceSha256]:[])]),r=found?.rows?.[0];
  if(found?.rowCount!==1||found.rows.length!==1||!exact(r,fields.map(snake)))
   fail('EXACT_RECOVERY_READBACK_REQUIRED');
  for(let i=0;i<fields.length;i++){
   const k=fields[i],value=r[snake(k)];
   const observed=(k==='issuedAt'||k==='expiresAt')&&value instanceof Date?value.toISOString():value;
   if(observed!==values[i])fail('RECOVERY_READBACK_BINDING_MISMATCH');
  }
  await client.query('ROLLBACK');started=false;
  return Object.freeze({kind:'B00106_RECOVERY_LEDGER_READBACK_SOURCE_ONLY',
   recordKind:kind,exactMatch:true,readerRoleChecked:true,
   otpValidated:false,ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false});
 }catch(e){
  if(started)await client.query('ROLLBACK').catch(()=>{});
  if(String(e?.message).startsWith('B00106_V2_ACTION_LEDGER_'))throw e;
  fail('RECOVERY_READBACK_UNAVAILABLE');
 }
}
export const readB00106RecoveryIssue=input=>readRecoveryRecord({...input,kind:'issue'});
export const readB00106RecoveryAttempt=input=>readRecoveryRecord({...input,kind:'consume'});

export const recordB00106RecoveryConfirmation=input=>writeOnce({...input,kind:'confirm',recovery:true});
export const readB00106RecoveryConfirmation=input=>readRecoveryRecord({...input,kind:'confirm'});

// Same exact three ledger tables and same principals, separately pinned
// action. No successor writer or reader is reachable from a live endpoint.
export const reserveB00106SuccessorIssueOnce=input=>writeOnce({...input,kind:'issue',recovery:true},true);
export const consumeB00106SuccessorAttemptOnce=input=>writeOnce({...input,kind:'consume',recovery:true},true);
export const recordB00106SuccessorConfirmation=input=>writeOnce({...input,kind:'confirm',recovery:true},true);
export const readB00106SuccessorIssue=input=>readRecoveryRecord({...input,kind:'issue'},true);
export const readB00106SuccessorAttempt=input=>readRecoveryRecord({...input,kind:'consume'},true);
export const readB00106SuccessorConfirmation=input=>readRecoveryRecord({...input,kind:'confirm'},true);
const fixtureAdapter=fn=>async input=>{if(!successorFixture())fail('SUCCESSOR_RUNTIME_UNMOUNTED');return fn(input)};
export const reserveB00106SuccessorIssueFixture=fixtureAdapter(reserveB00106SuccessorIssueOnce);
export const consumeB00106SuccessorAttemptFixture=fixtureAdapter(consumeB00106SuccessorAttemptOnce);
export const recordB00106SuccessorConfirmationFixture=fixtureAdapter(recordB00106SuccessorConfirmation);
export const readB00106SuccessorIssueFixture=fixtureAdapter(readB00106SuccessorIssue);
export const readB00106SuccessorAttemptFixture=fixtureAdapter(readB00106SuccessorAttempt);
export const readB00106SuccessorConfirmationFixture=fixtureAdapter(readB00106SuccessorConfirmation);

// Replacement adapters cannot reach postgres, even when test flags are set.
export const reserveB00106ReplacementIssueFixture=input=>writeOnce({...input,kind:'issue',recovery:true},true,true);
export const consumeB00106ReplacementAttemptFixture=input=>writeOnce({...input,kind:'consume',recovery:true},true,true);
export const recordB00106ReplacementConfirmationFixture=input=>writeOnce({...input,kind:'confirm',recovery:true},true,true);
export const readB00106ReplacementIssueFixture=input=>readRecoveryRecord({...input,kind:'issue'},true,true);
export const readB00106ReplacementAttemptFixture=input=>readRecoveryRecord({...input,kind:'consume'},true,true);
export const readB00106ReplacementConfirmationFixture=input=>readRecoveryRecord({...input,kind:'confirm'},true,true);

// Operational replacement ledger adapters reuse the three existing roles and
// serializable INSERT/read-only exact-readback transactions. They cannot be
// admitted by fixture flags or a caller-authored authority shape.
export const reserveB00106ReplacementIssueOnce=input=>writeOnce({...input,kind:'issue',recovery:true},true,true,true);
export const consumeB00106ReplacementAttemptOnce=input=>writeOnce({...input,kind:'consume',recovery:true},true,true,true);
export const recordB00106ReplacementConfirmation=input=>writeOnce({...input,kind:'confirm',recovery:true},true,true,true);
export const readB00106ReplacementIssue=input=>readRecoveryRecord({...input,kind:'issue'},true,true,true);
export const readB00106ReplacementAttempt=input=>readRecoveryRecord({...input,kind:'consume'},true,true,true);
export const readB00106ReplacementConfirmation=input=>readRecoveryRecord({...input,kind:'confirm'},true,true,true);
