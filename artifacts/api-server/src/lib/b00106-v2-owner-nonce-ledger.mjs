// B001-06 CST-DEV — dormant, server-only nonce attempt reservation port.
// NOT registered in any route. The caller must first authenticate the fresh
// B001-06 custodian event, Google Owner, app session, action and OTP ticket.
// This function does NOT compare OTP, sign event14, approve, claim or ACK.
// Run only through an EXCLUSIVE direct-TLS connection logged in as the
// dedicated one-job Owner issuer. Never supply a Supabase service-role client.
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const ISSUER='ai_task_b00106_v2_owner_issuer_dev';
const HEX=/^[a-f0-9]{64}$/;
const KEYS=Object.freeze(['jobId','nonceSha256','otpSubjectSha256',
  'explicitConsentSha256','ticketJtiSha256']);
const refuse=code=>{throw Error('B00106_V2_NONCE_LEDGER_'+code)};
const exact=x=>x&&typeof x==='object'&&!Array.isArray(x)&&
  Object.keys(x).sort().join('|')===[...KEYS].sort().join('|');
const sqlSession=`SELECT current_user::text AS current_role,
  session_user::text AS login_role,
  current_database()::text AS database_name,
  current_setting('transaction_isolation')::text AS isolation_mode,
  current_setting('transaction_read_only')::text AS read_only,
  (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls_enabled`;
const sqlGuard=`SELECT r.rolcanlogin, r.rolconnlimit, r.rolsuper, r.rolbypassrls,
  c.relrowsecurity, c.relforcerowsecurity,
  has_column_privilege(current_user,
    'ai_task_bridge.v2_owner_nonce_intents','nonce_sha256','INSERT') AS can_nonce_insert,
  has_table_privilege(current_user,
    'ai_task_bridge.v2_owner_nonce_intents','SELECT') AS can_select,
  has_table_privilege(current_user,
    'ai_task_bridge.v2_owner_nonce_intents','UPDATE') AS can_update,
  has_table_privilege(current_user,
    'ai_task_bridge.v2_owner_nonce_intents','DELETE') AS can_delete
  FROM pg_roles r CROSS JOIN pg_class c
  WHERE r.rolname=$1::text
    AND c.oid='ai_task_bridge.v2_owner_nonce_intents'::regclass`;
const sqlInsert=`INSERT INTO ai_task_bridge.v2_owner_nonce_intents
 (job_id,nonce_sha256,otp_subject_sha256,explicit_consent_sha256,ticket_jti_sha256)
 VALUES ($1::uuid,$2::text,$3::text,$4::text,$5::text)`;

/** Source-only one-shot port for inspectB00106V2OwnerCommandOtpOnce.
 * No direct DB client creation, no credential access, no route or feature flag.
 * Both COMMIT uncertainty and duplicate attempt fail closed, never auto-retry.
 * A returned accepted:true is a DB-client report, NOT an Owner approval.
 */
export async function reserveB00106V2OwnerNonceOnce({client,record}={}){
 if(!exact(record)||record.jobId!==BRIDGE||
   KEYS.slice(1).some(key=>!HEX.test(record[key])))
   refuse('EXACT_DIGEST_RECORD_REQUIRED');
 if(!client||typeof client.query!=='function')refuse('DEDICATED_CLIENT_REQUIRED');
 let began=false,commitStarted=false,committed=false;
 try{
   await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE');
   began=true;
   const session=await client.query(sqlSession);
   const v=session?.rows?.[0];
   if(session?.rowCount!==1||v?.current_role!==ISSUER||
      v.login_role!==ISSUER||v.database_name!=='postgres'||
      v.isolation_mode!=='serializable'||v.read_only!=='off'||
      v.tls_enabled!==true)
      refuse('DIRECT_TLS_ISSUER_IDENTITY_REQUIRED');
   const metadata=await client.query(sqlGuard,[ISSUER]);
   const m=metadata?.rows?.[0];
   if(metadata?.rowCount!==1||m.rolcanlogin!==true||
      m.rolconnlimit!==1||m.rolsuper!==false||m.rolbypassrls!==false||
      m.relrowsecurity!==true||m.relforcerowsecurity!==true||
      m.can_nonce_insert!==true||m.can_select!==false||
      m.can_update!==false||m.can_delete!==false)
      refuse('NARROW_ISSUER_RLS_REQUIRED');
   const inserted=await client.query(sqlInsert,KEYS.map(k=>record[k]));
   if(inserted?.rowCount!==1)refuse('NONCE_NOT_INSERTED');
   commitStarted=true;
   await client.query('COMMIT');
   committed=true;
   return Object.freeze({accepted:true,rowCount:1,
     kind:'B00106_V2_OWNER_NONCE_SINGLE_ATTEMPT_RESERVED',
     externalCustodianAndOwnerAuthenticationsNotVerifiedHere:true,
     grantsApproval:false,grantsClaim:false,grantsResult:false,grantsAck:false});
 }catch(error){
   if(began&&!committed)await client.query('ROLLBACK').catch(()=>undefined);
   if(commitStarted)refuse('COMMIT_OUTCOME_UNCERTAIN_NO_RETRY');
   if(error?.code==='23505')return Object.freeze({
     accepted:false,rowCount:0,reason:'ONE_SHOT_ALREADY_CONSUMED',grantsApproval:false});
   if(String(error?.message??'').startsWith('B00106_V2_NONCE_LEDGER_'))
     throw error;
   refuse('DATABASE_OPERATION_UNAVAILABLE');
 }
}

/** ONE-SHOT issuance reservation, using the EXISTING scoped issue table.
 * The Owner ticket is minted before this insert; email delivery occurs ONLY
 * after a successful committed issue reservation. No live route is registered.
 */
const ISSUE_KEYS=Object.freeze(['jobId','ownerIdSha256','ownerSessionSha256',
 'reviewSha256','ticketIdSha256','nonceSha256','expiresAt']);
const issueInsert=`INSERT INTO ai_task_bridge.b00106_owner_otp_issue_reservations
 (job_id,owner_id_sha256,owner_session_sha256,review_sha256,
  ticket_id_sha256,nonce_sha256,expires_at)
 VALUES ($1::uuid,$2::text,$3::text,$4::text,$5::text,$6::text,$7::timestamptz)`;
const issueGuard=`SELECT r.rolcanlogin, r.rolconnlimit,r.rolsuper,r.rolbypassrls,
 c.relrowsecurity,c.relforcerowsecurity,
 has_column_privilege(current_user,
   'ai_task_bridge.b00106_owner_otp_issue_reservations','ticket_id_sha256','INSERT') AS can_ticket_insert,
 has_table_privilege(current_user,
   'ai_task_bridge.b00106_owner_otp_issue_reservations','SELECT') AS can_select,
 has_table_privilege(current_user,
   'ai_task_bridge.b00106_owner_otp_issue_reservations','UPDATE') AS can_update,
 has_table_privilege(current_user,
   'ai_task_bridge.b00106_owner_otp_issue_reservations','DELETE') AS can_delete
 FROM pg_roles r CROSS JOIN pg_class c
 WHERE r.rolname=$1::text
 AND c.oid='ai_task_bridge.b00106_owner_otp_issue_reservations'::regclass`;
export async function reserveB00106V2OwnerOtpIssueOnce({client,record}={}){
 if(!record||typeof record!=='object'||Array.isArray(record)||
   Object.keys(record).sort().join('|')!==[...ISSUE_KEYS].sort().join('|')||
   record.jobId!==BRIDGE||ISSUE_KEYS.slice(1,-1).some(k=>!HEX.test(record[k]))||
   typeof record.expiresAt!=='string'||
   !Number.isFinite(Date.parse(record.expiresAt))||
   new Date(record.expiresAt).toISOString()!==record.expiresAt)
   refuse('EXACT_ISSUE_RESERVATION_REQUIRED');
 if(!client||typeof client.query!=='function')refuse('DEDICATED_CLIENT_REQUIRED');
 let began=false,commitStarted=false,committed=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE');
  began=true;
  const session=await client.query(sqlSession),s=session?.rows?.[0];
  if(session?.rowCount!==1||s?.current_role!==ISSUER||
     s.login_role!==ISSUER||s.database_name!=='postgres'||
     s.isolation_mode!=='serializable'||s.read_only!=='off'||s.tls_enabled!==true)
   refuse('DIRECT_TLS_ISSUER_IDENTITY_REQUIRED');
  const guard=await client.query(issueGuard,[ISSUER]),m=guard?.rows?.[0];
  if(guard?.rowCount!==1||m.rolcanlogin!==true||m.rolconnlimit!==1||
     m.rolsuper!==false||m.rolbypassrls!==false||
     m.relrowsecurity!==true||m.relforcerowsecurity!==true||
     m.can_ticket_insert!==true||
     m.can_select!==false||m.can_update!==false||m.can_delete!==false)
   refuse('NARROW_ISSUE_RLS_REQUIRED');
  const inserted=await client.query(issueInsert,ISSUE_KEYS.map(k=>record[k]));
  if(inserted?.rowCount!==1)refuse('ISSUE_NOT_INSERTED');
  commitStarted=true;
  await client.query('COMMIT');
  committed=true;
  return Object.freeze({accepted:true,rowCount:1,
   kind:'B00106_V2_OWNER_OTP_SINGLE_ISSUE_RESERVED',
   authenticatedIssuerDbPortOnly:true,independentCustodianNotAuthenticatedHere:true,
   ownerConsentRecorded:false,grantsApproval:false,grantsClaim:false,grantsAck:false});
 }catch(err){
  if(began&&!committed)await client.query('ROLLBACK').catch(()=>undefined);
  if(commitStarted)refuse('COMMIT_OUTCOME_UNCERTAIN_NO_REISSUE');
  if(err?.code==='23505')return Object.freeze({
   accepted:false,rowCount:0,reason:'OTP_ALREADY_ISSUED',grantsApproval:false});
  if(String(err?.message??'').startsWith('B00106_V2_NONCE_LEDGER_'))throw err;
  refuse('ISSUE_DB_OPERATION_UNAVAILABLE');
 }
}
