// Issue #1968 — LOCAL PostgreSQL17 QA-only signed decision append/read port.
// This file is deliberately tied to disposable issue1968_qa on 127.0.0.1.
// NEVER import it into any active CST-DEV or PROD HTTP/runtime deployment.
const DB='issue1968_qa';
const TABLE='issue1968_qa.signed_owner_decisions';
const WRITER='issue1968_qa_decision_writer';
const READER='issue1968_qa_decision_reader';
const HEX64=/^[a-f0-9]{64}$/;
const fail=x=>{throw Error('ISSUE1968_DECISION_PG17_QA_'+x);};
function checkRecord(entry){
  if(!entry || typeof entry!=='object' || Array.isArray(entry) ||
     Object.keys(entry).sort().join('|')!==
       'kind|otpAttemptSha256|receipt|receiptSha256' ||
     entry.kind!=='ISSUE1968_APPEND_ONLY_DEV_DECISION_V1' ||
     !HEX64.test(entry.otpAttemptSha256 || '') ||
     !HEX64.test(entry.receiptSha256 || '') ||
     entry.receipt?.kind!=='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1' ||
     entry.receipt?.decision?.otpAttemptSha256!==entry.otpAttemptSha256 ||
     entry.receipt?.decision?.environment!=='CST-DEV')
    fail('RECORD_INVALID');
}
async function authenticatedRole(client,expectedRole){
  if(!client || typeof client.query!=='function')
    fail('REAL_DB_CLIENT_REQUIRED');
  // Every operation re-checks actual authenticated session and current grants.
  const result=await client.query(
    "SELECT current_user AS actor,session_user AS login,"+
    "current_database() AS db,host(inet_server_addr()) AS host,"+
    "current_setting('server_version_num')::int AS version,"+
    "c.relrowsecurity AS rls,c.relforcerowsecurity AS forced,"+
    "r.rolsuper AS superuser,r.rolbypassrls AS bypass,r.rolcanlogin AS canlogin,"+
    "has_schema_privilege(current_user,'issue1968_qa','CREATE') AS cancreate,"+
    "has_any_column_privilege(current_user,c.oid,'INSERT') AS caninsert,"+
    "has_any_column_privilege(current_user,c.oid,'SELECT') AS canselect,"+
    "has_table_privilege(current_user,c.oid,'UPDATE') AS canupdate,"+
    "has_table_privilege(current_user,c.oid,'DELETE') AS candelete,"+
    "has_table_privilege(current_user,c.oid,'TRUNCATE') AS cantruncate "+
    "FROM pg_class c JOIN pg_roles r ON r.rolname=current_user "+
    "WHERE c.oid='issue1968_qa.signed_owner_decisions'::regclass"
  );
  const r=result.rows?.[0];
  const good=result.rowCount===1 && result.rows?.length===1 &&
    r.actor===expectedRole && r.login===expectedRole &&
    r.db===DB && r.host==='127.0.0.1' &&
    r.version>=170000 && r.rls===true && r.forced===true &&
    r.superuser===false && r.bypass===false && r.canlogin===true &&
    r.cancreate===false && r.canupdate===false &&
    r.candelete===false && r.cantruncate===false &&
    r.caninsert===(expectedRole===WRITER) &&
    r.canselect===(expectedRole===READER);
  if(!good)fail('ROLE_PROOF_REQUIRED');
  return true;
}
export function createIssue1968LocalDecisionPg17QaPorts({
  writer,reader
}={}) {
  if(!writer || !reader || writer===reader ||
     typeof writer.query!=='function' || typeof reader.query!=='function')
    fail('DISTINCT_AUTHENTICATED_CLIENTS_REQUIRED');
  return Object.freeze({
    insertDecisionOnce:async entry=>{
      checkRecord(entry);
      await authenticatedRole(writer,WRITER);
      const q=await writer.query(
        "INSERT INTO "+TABLE+"(otp_attempt_sha256,receipt_sha256,receipt_json) "+
        "VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING",
        [entry.otpAttemptSha256,entry.receiptSha256,JSON.stringify(entry.receipt)]
      );
      return Object.freeze({
        accepted:q?.rowCount===1,rowCount:q?.rowCount,
        persistedInScopedDevDatabase:q?.rowCount===1
      });
    },
    readDecisionOnce:async request=>{
      if(request?.kind!=='ISSUE1968_INDEPENDENT_DECISION_READ_REQUEST_V1' ||
         !HEX64.test(request.receiptSha256||'') ||
         !HEX64.test(request.otpAttemptSha256||''))
        fail('READ_REQUEST_INVALID');
      await authenticatedRole(reader,READER);
      const q=await reader.query(
        "SELECT receipt_sha256,receipt_json,scope FROM "+TABLE+
        " WHERE otp_attempt_sha256=$1 AND receipt_sha256=$2",
        [request.otpAttemptSha256,request.receiptSha256]
      );
      const row=q.rows?.[0];
      const matched=q.rowCount===1 && q.rows?.length===1 &&
        row?.scope==='ISSUE1968_SIGNED_DEV_DECISION' &&
        row?.receipt_sha256===request.receiptSha256;
      return Object.freeze({
        kind:'ISSUE1968_INDEPENDENT_SIGNED_DECISION_READBACK_V1',
        rowCount:matched?1:0,
        verifiedDistinctReader:true,
        persistedInScopedDevDatabase:matched,
        receiptSha256:matched?row.receipt_sha256:null,
        receipt:matched?row.receipt_json:null
      });
    }
  });
}
