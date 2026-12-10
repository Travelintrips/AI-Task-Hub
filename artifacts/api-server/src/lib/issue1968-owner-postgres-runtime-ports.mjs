// Issue #1968 — CST-DEV PostgreSQL 17 runtime-port candidate.
// Dedicated roles only. No connections are opened at module import or mount.
// This file is not wired to an HTTP route; no OTP, signing, or release is activated.
// The independent Auth/review evidence reader remains a separate AF_UNIX service.
import pg from 'pg';
import {createHash} from 'node:crypto';

const {Client}=pg;
const DB='postgres';
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const PORT=5432;
const OTP_TABLE='ai_platform.issue1968_owner_otp_reservations';
const DECISION_TABLE='ai_platform.issue1968_signed_owner_decisions';
const ISSUER='issue1968_owner_otp_issuer';
const DECISION_WRITER='issue1968_owner_decision_writer';
const DECISION_READER='issue1968_owner_decision_reader';
const BASELINE='bd179706aa2ee578f01d630145249db7e4c28549';
const CANDIDATE='823a17fcaa0edd047991dc327bfd39713ca8a649';
const ARCHIVE='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5';
const ROLLBACK='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2';
const OTP_SCOPE='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV';
const DECISION_SCOPE='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV';
const HEX32=/^[a-f0-9]{32}$/;
const HEX64=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fail=code=>{throw Error('ISSUE1968_POSTGRES_'+code);};
const sha=value=>createHash('sha256').update(String(value),'utf8').digest('hex');
const canonical=value=>{
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value!==null&&typeof value==='object')
    return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
  return JSON.stringify(value);
};
const attemptSha=record=>sha(canonical(record));

function settingsFor(env,prefix,role){
  const host=env[prefix+'_DB_HOST'];
  const port=Number(env[prefix+'_DB_PORT']);
  const user=env[prefix+'_DB_USER'];
  const password=env[prefix+'_DB_PASSWORD'];
  const caPem=env.CST_DEV_ISSUE1968_DB_CA_PEM;
  const caSha=env.CST_DEV_ISSUE1968_DB_CA_SHA256;
  if(host!==HOST||port!==PORT||user!==role||
     typeof password!=='string'||password.length<16||
     typeof caPem!=='string'||!caPem.includes('BEGIN CERTIFICATE')||
     !HEX64.test(caSha||'')||sha(caPem)!==caSha)
    fail('DEDICATED_TLS_ROLE_CONFIGURATION_REQUIRED');
  return Object.freeze({host,port,user,password,caPem,caSha});
}
function connect(settings){
  const client=new Client({
    host:settings.host,port:settings.port,database:DB,
    user:settings.user,password:settings.password,
    ssl:{rejectUnauthorized:true,ca:settings.caPem,servername:settings.host},
    connectionTimeoutMillis:5000,statement_timeout:5000,
    application_name:'cst-issue1968-owner-approval-dev'
  });
  return client;
}
async function withClient(settings,expectedRole,table,fn){
  const client=connect(settings);
  try{
    await client.connect();
    await verifyRole(client,expectedRole,table);
    return await fn(client);
  }finally{
    await client.end().catch(()=>{});
  }
}
async function verifyRole(client,expectedRole,table){
  const q=await client.query(
    "SELECT current_user AS actor,session_user AS login,current_database() AS db,"+
    "current_setting('server_version_num')::int AS version,"+
    "(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS ssl,"+
    "c.relrowsecurity AS rls,c.relforcerowsecurity AS forced,"+
    "r.rolcanlogin AS canlogin,r.rolbypassrls AS bypass,r.rolsuper AS superuser,"+
    "has_schema_privilege(current_user,'ai_platform','CREATE') AS cancreate,"+
    "has_any_column_privilege(current_user,c.oid,'INSERT') AS caninsert,"+
    "has_any_column_privilege(current_user,c.oid,'SELECT') AS canselect,"+
    "has_any_column_privilege(current_user,c.oid,'UPDATE') AS canupdate,"+
    "has_table_privilege(current_user,c.oid,'DELETE') AS candelete,"+
    "has_table_privilege(current_user,c.oid,'TRUNCATE') AS cantruncate "+
    "FROM pg_class c JOIN pg_roles r ON r.rolname=current_user WHERE c.oid=$1::regclass",
    [table]
  );
  const row=q.rows?.[0];
  const expected={
    [ISSUER]:{insert:true,select:true,update:true},
    [DECISION_WRITER]:{insert:true,select:false,update:false},
    [DECISION_READER]:{insert:false,select:true,update:false}
  }[expectedRole];
  if(!expected||q.rowCount!==1||!row||
    row.actor!==expectedRole||row.login!==expectedRole||row.db!==DB||
    typeof row.version!=='number'||row.version<170000||row.ssl!==true||
    row.rls!==true||row.forced!==true||row.canlogin!==true||
    row.bypass!==false||row.superuser!==false||row.cancreate!==false||
    row.caninsert!==expected.insert||row.canselect!==expected.select||
    row.canupdate!==expected.update||row.candelete!==false||row.cantruncate!==false)
    fail('AUTHENTICATED_ROLE_TLS_RLS_LEAST_PRIVILEGE_REQUIRED');
}
function checkOtpIssue(record){
  if(!record||typeof record!=='object'||Array.isArray(record)||
    record.kind!=='ISSUE1968_ATOMIC_ISSUE_RESERVATION_V1'||
    !HEX32.test(record.ticketId||'')||!HEX64.test(record.nonceSha256||'')||
    !UUID.test(record.ownerGoogleUid||'')||!UUID.test(record.ownerAuthSessionId||'')||
    !Number.isSafeInteger(record.ownerInternalUserId)||record.ownerInternalUserId<1||
    !HEX64.test(record.ownerEmailSha256||'')||!HEX64.test(record.ownerSessionSha256||'')||
    !HEX64.test(record.reviewReceiptSha256||'')||
    record.baselineSha!==BASELINE||record.candidateSha!==CANDIDATE||
    record.archiveSha256!==ARCHIVE||record.rollbackPlanSha256!==ROLLBACK||
    !Number.isSafeInteger(record.expiresAt))
    fail('OTP_ISSUE_RECORD_SCOPE_INVALID');
}
function checkOtpAttempt(record){
  if(!record||typeof record!=='object'||Array.isArray(record)||
    record.kind!=='ISSUE1968_ONE_SHOT_ATTEMPT_V1'||
    !HEX32.test(record.ticketId||'')||!HEX64.test(record.nonceSha256||'')||
    !UUID.test(record.ownerGoogleUid||'')||!UUID.test(record.ownerAuthSessionId||'')||
    !Number.isSafeInteger(record.ownerInternalUserId)||record.ownerInternalUserId<1||
    !HEX64.test(record.ownerEmailSha256||'')||!HEX64.test(record.ownerSessionSha256||'')||
    !HEX64.test(record.reviewReceiptSha256||'')||
    record.baselineSha!==BASELINE||record.candidateSha!==CANDIDATE||
    record.archiveSha256!==ARCHIVE||record.rollbackPlanSha256!==ROLLBACK)
    fail('OTP_ATTEMPT_RECORD_SCOPE_INVALID');
}
function checkDecisionEntry(entry){
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||
    Object.keys(entry).sort().join('|')!=='kind|otpAttemptSha256|receipt|receiptSha256'||
    entry.kind!=='ISSUE1968_APPEND_ONLY_DEV_DECISION_V1'||
    !HEX64.test(entry.otpAttemptSha256||'')||!HEX64.test(entry.receiptSha256||'')||
    entry.receipt?.kind!=='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'||
    entry.receipt?.decision?.otpAttemptSha256!==entry.otpAttemptSha256||
    entry.receipt?.decision?.environment!=='CST-DEV'||
    entry.receipt?.decision?.baselineSha!==BASELINE||
    entry.receipt?.decision?.candidateSha!==CANDIDATE||
    entry.receipt?.decision?.archiveSha256!==ARCHIVE||
    entry.receipt?.decision?.rollbackPlanSha256!==ROLLBACK)
    fail('SIGNED_DECISION_RECORD_SCOPE_INVALID');
}

export function createIssue1968OwnerPostgresRuntimePorts({env=process.env}={}){
  if(env.NODE_ENV!=='development'||env.APP_ENV!=='development'||
    env.CST_DEV_ISSUE1968_OWNER_OTP_ENABLED!=='true'||
    env.CST_DEV_ISSUE1968_OWNER_DECISION_STAGE_ENABLED!=='true')
    return Object.freeze({});
  const issuerSettings=settingsFor(env,'CST_DEV_ISSUE1968_OTP_ISSUER',ISSUER);
  const decisionWriterSettings=settingsFor(env,'CST_DEV_ISSUE1968_DECISION_WRITER',DECISION_WRITER);
  const decisionReaderSettings=settingsFor(env,'CST_DEV_ISSUE1968_DECISION_READER',DECISION_READER);
  return Object.freeze({
    preflight:async()=>{
      await withClient(issuerSettings,ISSUER,OTP_TABLE,async()=>true);
      await withClient(decisionWriterSettings,DECISION_WRITER,DECISION_TABLE,async()=>true);
      await withClient(decisionReaderSettings,DECISION_READER,DECISION_TABLE,async()=>true);
      return Object.freeze({
        kind:'ISSUE1968_POSTGRES_ROLE_PREFLIGHT_V1',
        otpIssuer:true,decisionWriter:true,decisionReader:true,
        tlsVerified:true,postgres17:true,forceRls:true,
        production:false
      });
    },
    reserveIssueOnce:async record=>{
      checkOtpIssue(record);
      return withClient(issuerSettings,ISSUER,OTP_TABLE,async client=>{
        const q=await client.query(
          'INSERT INTO '+OTP_TABLE+' '+
          '(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,owner_google_uid_sha256,'+
          'owner_auth_session_id,owner_internal_user_id,owner_email_sha256,owner_session_sha256,'+
          'review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at) '+
          'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,to_timestamp($15::double precision/1000.0)) '+
          'ON CONFLICT DO NOTHING RETURNING ticket_id',
          [record.ticketId,sha(record.ticketId),record.nonceSha256,
           record.ownerGoogleUid,sha(record.ownerGoogleUid),record.ownerAuthSessionId,
           record.ownerInternalUserId,record.ownerEmailSha256,record.ownerSessionSha256,
           record.reviewReceiptSha256,record.rollbackPlanSha256,record.baselineSha,
           record.candidateSha,record.archiveSha256,record.expiresAt]
        );
        return Object.freeze({
          accepted:q.rowCount===1,rowCount:q.rowCount,
          persistedInScopedDevDatabase:q.rowCount===1
        });
      });
    },
    reserveAttemptOnce:async record=>{
      checkOtpAttempt(record);
      return withClient(issuerSettings,ISSUER,OTP_TABLE,async client=>{
        const q=await client.query(
          'UPDATE '+OTP_TABLE+' SET attempt_used_at=clock_timestamp(),attempt_sha256=$13 '+
          'WHERE ticket_id=$1 AND ticket_id_sha256=$2 AND nonce_sha256=$3 '+
          'AND owner_google_uid=$4 AND owner_google_uid_sha256=$5 '+
          'AND owner_auth_session_id=$6 AND owner_internal_user_id=$7 '+
          'AND owner_email_sha256=$8 AND owner_session_sha256=$9 '+
          'AND review_receipt_sha256=$10 AND rollback_plan_sha256=$11 '+
          'AND baseline_sha=$12 AND candidate_sha=$14 AND archive_sha256=$15 '+
          'AND attempt_used_at IS NULL AND attempt_sha256 IS NULL '+
          'AND expires_at>clock_timestamp() RETURNING ticket_id',
          [record.ticketId,sha(record.ticketId),record.nonceSha256,
           record.ownerGoogleUid,sha(record.ownerGoogleUid),record.ownerAuthSessionId,
           record.ownerInternalUserId,record.ownerEmailSha256,record.ownerSessionSha256,
           record.reviewReceiptSha256,record.rollbackPlanSha256,record.baselineSha,
           attemptSha(record),record.candidateSha,record.archiveSha256]
        );
        return Object.freeze({
          accepted:q.rowCount===1,rowCount:q.rowCount,
          persistedInScopedDevDatabase:q.rowCount===1
        });
      });
    },
    insertDecisionOnce:async entry=>{
      checkDecisionEntry(entry);
      return withClient(decisionWriterSettings,DECISION_WRITER,DECISION_TABLE,async client=>{
        const q=await client.query(
          'INSERT INTO '+DECISION_TABLE+
          '(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json) '+
          'VALUES($1,$2,1968,\'CST-DEV\',$3,$4::jsonb) ON CONFLICT DO NOTHING RETURNING otp_attempt_sha256',
          [entry.otpAttemptSha256,entry.receiptSha256,DECISION_SCOPE,JSON.stringify(entry.receipt)]
        );
        return Object.freeze({
          accepted:q.rowCount===1,rowCount:q.rowCount,
          persistedInScopedDevDatabase:q.rowCount===1
        });
      });
    },
    readDecisionOnce:async request=>{
      if(!request||request.kind!=='ISSUE1968_INDEPENDENT_DECISION_READ_REQUEST_V1'||
        !HEX64.test(request.receiptSha256||'')||!HEX64.test(request.otpAttemptSha256||''))
        fail('DECISION_READ_REQUEST_INVALID');
      return withClient(decisionReaderSettings,DECISION_READER,DECISION_TABLE,async client=>{
        const q=await client.query(
          'SELECT otp_attempt_sha256,receipt_sha256,receipt_json,scope FROM '+DECISION_TABLE+
          ' WHERE otp_attempt_sha256=$1 AND receipt_sha256=$2',
          [request.otpAttemptSha256,request.receiptSha256]
        );
        const row=q.rows?.[0];
        const matched=q.rowCount===1&&q.rows?.length===1&&
          row?.otp_attempt_sha256===request.otpAttemptSha256&&
          row?.receipt_sha256===request.receiptSha256&&row?.scope===DECISION_SCOPE;
        return Object.freeze({
          kind:'ISSUE1968_INDEPENDENT_SIGNED_DECISION_READBACK_V1',
          rowCount:matched?1:0,verifiedDistinctReader:true,
          persistedInScopedDevDatabase:matched,
          receiptSha256:matched?row.receipt_sha256:null,
          receipt:matched?row.receipt_json:null
        });
      });
    }
  });
}
