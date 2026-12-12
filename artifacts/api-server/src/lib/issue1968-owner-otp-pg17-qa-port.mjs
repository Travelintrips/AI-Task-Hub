import {createHash} from 'node:crypto';
// Issue #1968: QA-ONLY PostgreSQL17 bridge to the source-only OTP core.
// Hard-pinned to a synthetic localhost DB and dedicated QA roles.
// NOT a CST-DEV/PROD runtime binding; no network, SMTP or deploy setup.
const DB = "issue1968_qa";
const TABLE = "issue1968_qa.otp_reservations";
const ISSUER = "issue1968_qa_issuer";
const READER = "issue1968_qa_reader";
const BASELINE = "bd179706aa2ee578f01d630145249db7e4c28549";
const CANDIDATE = "823a17fcaa0edd047991dc327bfd39713ca8a649";
const ARCHIVE = "9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5";
const ROLLBACK_PLAN = "c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2";
const HEX32=/^[a-f0-9]{32}$/;
const HEX64=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const canonical=x=>JSON.stringify(Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])));
const attemptSha=x=>createHash('sha256').update(canonical(x)).digest('hex');
const scalarSha=x=>createHash('sha256').update(String(x),'utf8').digest('hex');
const fail=x=>{throw Error("ISSUE1968_PG17_QA_"+x)};
function requireRecord(record,kind){
 if(!record||typeof record!=="object"||Array.isArray(record)||
    record.kind!==kind||!HEX32.test(record.ticketId)||
    !HEX64.test(record.nonceSha256)||
    !UUID.test(record.ownerGoogleUid)||!UUID.test(record.ownerAuthSessionId)||
    !Number.isSafeInteger(record.ownerInternalUserId)||record.ownerInternalUserId<1||
    !HEX64.test(record.ownerEmailSha256)||!HEX64.test(record.ownerSessionSha256)||
    !HEX64.test(record.reviewReceiptSha256)||
    record.baselineSha!==BASELINE||record.candidateSha!==CANDIDATE||
    record.archiveSha256!==ARCHIVE||record.rollbackPlanSha256!==ROLLBACK_PLAN)fail("RECORD_SCOPE_MISMATCH");
 if(kind==="ISSUE1968_ATOMIC_ISSUE_RESERVATION_V1"){
   if(!HEX64.test(record.rollbackPlanSha256)||
      !Number.isSafeInteger(record.expiresAt))fail("ISSUE_METADATA_REQUIRED");
 } else if(!HEX64.test(record.rollbackPlanSha256))fail("ATTEMPT_ROLLBACK_BINDING_REQUIRED");
}
async function roleCheck(client,expectedRole){
 if(!client||typeof client.query!=="function")fail("NO_AUTHENTICATED_CLIENT");
 // Re-check on EVERY DB operation, including after possible connection pool
 // replacement. Role identifiers here cannot be controlled by an HTTP request.
 const {rows,rowCount}=await client.query(
   "SELECT current_user AS role, session_user AS login, current_database() AS db,"+
   "host(inet_server_addr()) AS addr, current_setting('server_version_num')::int AS version,"+
   "c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,"+
   "r.rolcanlogin AS can_login,r.rolbypassrls AS bypass_rls,r.rolsuper AS superuser,"+
   "has_schema_privilege(current_user,'issue1968_qa','CREATE') AS create_in_schema,"+
   "has_table_privilege(current_user,'issue1968_qa.otp_reservations','DELETE') AS can_delete,"+
   "has_table_privilege(current_user,'issue1968_qa.otp_reservations','TRUNCATE') AS can_truncate,"+
   "has_any_column_privilege(current_user,'issue1968_qa.otp_reservations','INSERT') AS can_insert,"+
   "has_any_column_privilege(current_user,'issue1968_qa.otp_reservations','UPDATE') AS can_update "+
   "FROM pg_class c JOIN pg_roles r ON r.rolname=current_user "+
   "WHERE c.oid='issue1968_qa.otp_reservations'::regclass");
 const row=rows?.[0];
 if(rowCount!==1||!row)fail('ROLE_INSPECTION_EMPTY');
 const facts={
  login_role:row.role===expectedRole,
  session_role:row.login===expectedRole,
  qa_database:row.db===DB,
  localhost:row.addr==='127.0.0.1',
  postgres17:typeof row.version==='number'&&row.version>=170000,
  rls_enabled:row.rls===true,
  force_rls:row.force_rls===true,
  can_login:row.can_login===true,
  no_bypassrls:row.bypass_rls===false,
  not_superuser:row.superuser===false,
  no_schema_create:row.create_in_schema===false,
  no_delete:row.can_delete===false,
  no_truncate:row.can_truncate===false,
  role_insert:row.can_insert===(expectedRole===ISSUER),
  role_update:row.can_update===(expectedRole===ISSUER),
 };
 for(const [key,ok] of Object.entries(facts))if(!ok)fail('ROLE_PROOF_'+key.toUpperCase());
}
export function createIssue1968LocalPg17QaPorts({issuer,reader}={}){
 if(!issuer||!reader||issuer===reader)fail("DISTINCT_CLIENTS_REQUIRED");
 if(typeof issuer.query!=="function"||typeof reader.query!=="function")
   fail("REAL_CLIENTS_REQUIRED");
 return Object.freeze({
  reserveIssueOnce:async record=>{
   requireRecord(record,"ISSUE1968_ATOMIC_ISSUE_RESERVATION_V1");
   await roleCheck(issuer,ISSUER);
   const result=await issuer.query(
     "INSERT INTO "+TABLE+" "+
     "(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,"+
     "owner_email_sha256,owner_session_sha256,review_receipt_sha256,rollback_plan_sha256,"+
     "baseline_sha,candidate_sha,archive_sha256,expires_at) "+
     "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,to_timestamp($15::double precision/1000.0)) "+
     "ON CONFLICT DO NOTHING RETURNING ticket_id",
     [record.ticketId,scalarSha(record.ticketId),record.nonceSha256,
      record.ownerGoogleUid,scalarSha(record.ownerGoogleUid),record.ownerAuthSessionId,
      record.ownerInternalUserId,record.ownerEmailSha256,
      record.ownerSessionSha256,record.reviewReceiptSha256,
      record.rollbackPlanSha256,record.baselineSha,record.candidateSha,
      record.archiveSha256,record.expiresAt]);
   return {accepted:result.rowCount===1,rowCount:result.rowCount,
      persistedInScopedDevDatabase:result.rowCount===1};
  },
  reserveAttemptOnce:async record=>{
   requireRecord(record,"ISSUE1968_ONE_SHOT_ATTEMPT_V1");
   await roleCheck(issuer,ISSUER);
   const result=await issuer.query(
     "UPDATE "+TABLE+" SET attempt_used_at=clock_timestamp(),attempt_sha256=$13 "+
     "WHERE ticket_id=$1 AND nonce_sha256=$2 AND owner_google_uid=$3 "+
     "AND owner_auth_session_id=$4 AND owner_internal_user_id=$5 AND owner_email_sha256=$6 "+
     "AND owner_session_sha256=$7 AND review_receipt_sha256=$8 "+
     "AND rollback_plan_sha256=$9 AND baseline_sha=$10 AND candidate_sha=$11 AND archive_sha256=$12 "+
     "AND attempt_used_at IS NULL AND attempt_sha256 IS NULL AND expires_at>clock_timestamp() RETURNING ticket_id",
     [record.ticketId,record.nonceSha256,record.ownerGoogleUid,
      record.ownerAuthSessionId,record.ownerInternalUserId,record.ownerEmailSha256,
      record.ownerSessionSha256,record.reviewReceiptSha256,
      record.rollbackPlanSha256,record.baselineSha,record.candidateSha,
      record.archiveSha256,attemptSha(record)]);
   return {accepted:result.rowCount===1,rowCount:result.rowCount,
     persistedInScopedDevDatabase:result.rowCount===1};
  },
  readAttemptOnce:async record=>{
   requireRecord(record,"ISSUE1968_ONE_SHOT_ATTEMPT_V1");
   await roleCheck(reader,READER);
   const result=await reader.query(
     "SELECT nonce_sha256,attempt_used_at,attempt_sha256,scope,baseline_sha,candidate_sha,"+
     "archive_sha256,rollback_plan_sha256 FROM "+TABLE+
     " WHERE ticket_id=$1 AND nonce_sha256=$2",
     [record.ticketId,record.nonceSha256]);
   const row=result.rows?.[0];
   return {
     kind:"ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V1",
     matched:result.rowCount===1&&row?.attempt_used_at instanceof Date&&
       row?.attempt_sha256===attemptSha(record)&&
       row?.scope==="ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV"&&
       row?.baseline_sha===BASELINE&&row?.candidate_sha===CANDIDATE&&
       row?.archive_sha256===ARCHIVE&&row?.rollback_plan_sha256===ROLLBACK_PLAN,
     verifiedDistinctReader:true,
     persistedNonceSha256:result.rowCount===1?row?.nonce_sha256:null,
     otpAttemptSha256:result.rowCount===1?row?.attempt_sha256:null,
   };
  }
 });
}
