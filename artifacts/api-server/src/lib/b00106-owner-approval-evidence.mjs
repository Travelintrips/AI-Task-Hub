// CST-DEV B001-06: candidate append-only Owner approval evidence + readback.
// This is a SOURCE-ONLY port; it does NOT authenticate Google or OTP itself,
// grant a claim, alter old event lineage, or record active DEV approval.
import {TLSSocket} from 'node:tls';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const fail=x=>{throw Error('B00106_APPROVAL_EVIDENCE_'+x)};
const PROJECT='xssrfshdrtdfupgqwfdw';
const TABLE='ai_task_bridge.b00106_owner_approval_evidence';
const ROLES={
 writer:'ai_task_b00106_owner_approval_writer_dev',
 reader:'ai_task_b00106_owner_approval_reader_dev'
};
const fields=['job_id','event_id','owner_id_sha256','owner_session_sha256',
 'review_sha256','source_sha256','command_sha256','otp_attempt_sha256'];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
export const B00106_APPROVAL_INSERT_SQL='INSERT INTO '+TABLE+' ('+
 fields.join(',')+') VALUES($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING';
export const B00106_APPROVAL_READ_SQL='SELECT '+fields.join(',')+
 ' FROM '+TABLE+' WHERE job_id=$1::uuid AND event_id=$2::uuid';
export const B00106_APPROVAL_ROLE_SQL=[
 'SELECT current_user AS actor,session_user AS login,',
 'r.rolcanlogin AS can_login,(NOT r.rolsuper AND NOT r.rolbypassrls) AS unprivileged,',
 's.ssl AS tls_active,s.version AS tls_version,',
 'c.relrowsecurity AS rls_enabled,c.relforcerowsecurity AS force_rls,',
 "has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,",
 "has_table_privilege(current_user,c.oid,'SELECT') AS can_select,",
 "has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,",
 "has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,",
 "has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,",
 "has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS can_create,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND p.polcmd='a'",
 " AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='ai_task_b00106_owner_approval_writer_dev')]) AS insert_policy_count,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND p.polcmd='r'",
 " AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='ai_task_b00106_owner_approval_reader_dev')]) AS select_policy_count,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND NOT (",
 " (p.polcmd='a' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='ai_task_b00106_owner_approval_writer_dev')])",
 " OR (p.polcmd='r' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='ai_task_b00106_owner_approval_reader_dev')])",
 " )) AS other_policy_count",
 'FROM pg_roles r JOIN pg_class c ON c.oid=\''+TABLE+'\'::regclass',
 'LEFT JOIN pg_stat_ssl s ON s.pid=pg_backend_pid() WHERE r.rolname=current_user'
].join(' ');
function values(e){
 if(!e||typeof e!=='object'||Array.isArray(e)||
  Object.keys(e).sort().join('|')!==fields.slice().sort().join('|')||
  e.job_id!==B006_RECLAIM_BRIDGE||!uuid(e.event_id)||
  fields.slice(2).some(k=>!hex(e[k])))
  fail('EXACT_SINGLE_JOB_DIGEST_RECORD_REQUIRED');
 return fields.map(k=>e[k]);
}
function transport(client,kind){
 if(process.env.NODE_ENV==='test'&&client?.__b00106ApprovalSyntheticTls===true)
  return true;
 const cfg=client?.connectionParameters,stream=client?.connection?.stream;
 if(cfg?.host!=='db.'+PROJECT+'.supabase.co'||cfg.port!==5432||
  cfg.user!==ROLES[kind]||!(stream instanceof TLSSocket)||
  stream.authorized!==true||stream.encrypted!==true||
  stream.destroyed===true||
  !['TLSv1.2','TLSv1.3'].includes(stream.getProtocol())||
  !stream.getPeerCertificate()?.raw||
  cfg.ssl?.rejectUnauthorized!==true||!cfg.ssl.ca||
  cfg.ssl.servername!==cfg.host)
  fail('DIRECT_DEDICATED_TLS_ROLE_REQUIRED');
 return true;
}
async function verify(client,kind){
 if(!client||typeof client.query!=='function')
  fail('CLIENT_REQUIRED');
 transport(client,kind);
 let result;
 try{result=await client.query(B00106_APPROVAL_ROLE_SQL)}
 catch{fail('AUTHENTICATED_ROLE_CHECK_FAILED')}
 if(result?.rowCount!==1||result.rows?.length!==1)
  fail('UNEXPECTED_ROLE_READBACK');
 const r=result.rows[0];
 const expected=['actor','login','can_login','unprivileged','tls_active','tls_version',
  'rls_enabled','force_rls','can_insert','can_select','can_update','can_delete',
  'can_truncate','can_create','insert_policy_count','select_policy_count','other_policy_count'];
 if(Object.keys(r).sort().join('|')!==expected.sort().join('|'))
  fail('UNEXPECTED_ROLE_SHAPE');
 const expectedRole=ROLES[kind];
 const allowed=r.actor===expectedRole&&r.login===expectedRole&&
  r.can_login===true&&r.unprivileged===true&&
  r.tls_active===true&&['TLSv1.2','TLSv1.3'].includes(r.tls_version)&&
  r.rls_enabled===true&&r.force_rls===true&&r.can_update===false&&
  r.can_delete===false&&r.can_truncate===false&&r.can_create===false&&
  r.other_policy_count===0&&
  (kind==='writer'?
   (r.can_insert===true&&r.can_select===false&&
    r.insert_policy_count===1&&r.select_policy_count===1):
   (r.can_insert===false&&r.can_select===true&&
    r.insert_policy_count===1&&r.select_policy_count===1));
 if(!allowed)fail('WRITER_READER_IDENTITY_OR_GRANTS_NOT_PROVEN');
}
export async function insertB00106ApprovalEvidenceOnce({client,evidence}={}){
 const v=values(evidence);await verify(client,'writer');
 let result;
 try{result=await client.query(B00106_APPROVAL_INSERT_SQL,v)}
 catch{fail('APPEND_ONLY_INSERT_FAILED')}
 if(result?.command!=='INSERT'||![0,1].includes(result.rowCount))
  fail('UNTRUSTED_INSERT_COUNT');
 return Object.freeze({inserted:result.rowCount===1,
  duplicate:result.rowCount===0,
  ownerApprovalRecorded:false,independentReadback:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'});
}
export async function readB00106ApprovalEvidence({client,evidence}={}){
 const v=values(evidence);await verify(client,'reader');
 let result;
 try{result=await client.query(B00106_APPROVAL_READ_SQL,v.slice(0,2))}
 catch{fail('INDEPENDENT_READBACK_UNAVAILABLE')}
 if(result?.rowCount!==1||result.rows?.length!==1||
  !result.rows[0]||fields.some(k=>result.rows[0][k]!==evidence[k]))
  fail('EVENT_MISSING_OR_CONTENT_MISMATCH');
 return Object.freeze({
  exactEventStored:true,sourceDigestMatched:true,
  authenticatedIndependentDbReadback:true,
  ownerGoogleAuthenticatedByThisModule:false,
  ownerOtpValidatedByThisModule:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO_OWNER_AND_RELEASE_PROOFS_NOT_BOUND'
 });
}

// Independent readback of the *attempt* is needed before an approval event.
// Reuse the existing approval evidence reader LOGIN; do not create a third role.
// Important: a stored OTP attempt also exists after a WRONG code; this function
// never validates the OTP value or authorizes an approval.
import {verifyB00106AttemptRecord} from './b00106-single-owner-db-attempt.mjs';
const ATTEMPT='ai_task_bridge.v2_owner_nonce_intents';
const ATTEMPT_FIELDS=['job_id','nonce_sha256','otp_subject_sha256',
 'explicit_consent_sha256','ticket_jti_sha256'];
const READER=ROLES.reader,ISSUER='ai_task_b00106_v2_owner_issuer_dev';
export const B00106_ATTEMPT_READ_SQL='SELECT '+ATTEMPT_FIELDS.join(',')+
 ' FROM '+ATTEMPT+' WHERE job_id=$1::uuid AND nonce_sha256=$2 AND ticket_jti_sha256=$3';
export const B00106_ATTEMPT_READINESS_SQL=[
 'SELECT c.relrowsecurity AS rls_enabled,c.relforcerowsecurity AS force_rls,',
 "has_table_privilege(current_user,c.oid,'SELECT') AS broad_select,",
 "has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,",
 "has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,",
 "has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,",
 "has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,",
 "has_table_privilege(current_user,c.oid,'TRIGGER') AS can_trigger,",
 "has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS can_create,",
 ...ATTEMPT_FIELDS.map(x=>"has_column_privilege(current_user,c.oid,'"+x+"','SELECT') AS read_"+x+","),
 "has_column_privilege(current_user,c.oid,'created_at','SELECT') AS read_created_at,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND p.polcmd='r'",
 " AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+READER+"')]) AS reader_policy_count,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND p.polcmd='a'",
 " AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+ISSUER+"')]) AS issuer_policy_count,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND NOT (",
 " (p.polcmd='r' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+READER+"')])",
 " OR (p.polcmd='a' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+ISSUER+"')])",
 " )) AS other_policy_count,",
 "(SELECT pg_get_expr(p.polqual,p.polrelid) FROM pg_policy p",
 " WHERE p.polrelid=c.oid AND p.polcmd='r' AND",
 " p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+READER+"')]",
 " LIMIT 1) AS reader_scope",
 "FROM pg_class c WHERE c.oid='"+ATTEMPT+"'::regclass"
].join(' ');
const EXPECTED_ATTEMPT_SCOPE="(job_id = '"+B006_RECLAIM_BRIDGE+"'::uuid)";
const ATTEMPT_EXPECTED_KEYS=[
 'rls_enabled','force_rls','broad_select','can_insert','can_update',
 'can_delete','can_truncate','can_trigger','can_create',
 ...ATTEMPT_FIELDS.map(x=>'read_'+x),'read_created_at',
 'reader_policy_count','issuer_policy_count','other_policy_count','reader_scope'
];
export async function inspectB00106OtpAttemptReaderReady({client}={}){
 // Existing independent approval-reader verifier checks actual TLS peer,
 // session_user=current_user, RLS and read-only permissions on approval table.
 await verify(client,'reader');
 let check;
 try{check=await client.query(B00106_ATTEMPT_READINESS_SQL)}
 catch{fail('OTP_ATTEMPT_READER_PREFLIGHT_UNAVAILABLE')}
 if(check?.rowCount!==1||check.rows?.length!==1)
  fail('OTP_ATTEMPT_READER_PREFLIGHT_MISSING');
 const r=check.rows[0];
 if(Object.keys(r).sort().join('|')!==ATTEMPT_EXPECTED_KEYS.slice().sort().join('|')||
  r.rls_enabled!==true||r.force_rls!==true||
  [r.broad_select,r.can_insert,r.can_update,r.can_delete,
   r.can_truncate,r.can_trigger,r.can_create,r.read_created_at].some(x=>x!==false)||
  ATTEMPT_FIELDS.some(x=>r['read_'+x]!==true)||
  r.reader_policy_count!==1||r.issuer_policy_count!==1||
  r.other_policy_count!==0||r.reader_scope!==EXPECTED_ATTEMPT_SCOPE)
  fail('OTP_ATTEMPT_READER_SCOPE_OR_GRANTS_MISMATCH');
 return Object.freeze({ready:true,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO_OWNER_APPROVAL_NOT_BOUND'});
}
export async function readB00106OwnerOtpAttemptEvidence({client,record}={}){
 const value=verifyB00106AttemptRecord(record);
 await inspectB00106OtpAttemptReaderReady({client});
 let result;
 try{result=await client.query(B00106_ATTEMPT_READ_SQL,[value[0],value[1],value[4]])}
 catch{fail('OTP_ATTEMPT_INDEPENDENT_READBACK_UNAVAILABLE')}
 if(result?.rowCount!==1||result.rows?.length!==1||!result.rows[0]||
  Object.keys(result.rows[0]).sort().join('|')!==ATTEMPT_FIELDS.slice().sort().join('|')||
  ATTEMPT_FIELDS.some((k,i)=>result.rows[0][k]!==value[i]))
  fail('OTP_ATTEMPT_MISSING_OR_DIGEST_MISMATCH');
 return Object.freeze({
  kind:'B00106_OTP_ATTEMPT_INDEPENDENT_READBACK_SOURCE_ONLY',
  exactPersistedAttemptMatched:true,
  authenticatedReaderReportedByClient:true,
  // The OTP may have been wrong and the attempt burned: NEVER an approval.
  otpCodeVerifiedByThisModule:false,
  realOwnerAuthenticatedByThisModule:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO_OTP_VALUE_AND_OWNER_APPROVAL_NOT_BOUND'
 });
}

export async function inspectB00106ApprovalEvidenceWriterReady({client}={}){
 await verify(client,'writer');
 return Object.freeze({ready:true,ownerApprovalRecorded:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'});
}
export async function appendB00106ApprovalEvidenceWithReadbackOnce({
 writerClient,readerClient,evidence
}={}){
 const written=await insertB00106ApprovalEvidenceOnce({client:writerClient,evidence});
 if(written.inserted!==true||written.duplicate!==false||
  written.ownerApprovalRecorded!==false||written.grantsClaim!==false)
  fail('APPROVAL_EVIDENCE_NOT_ATOMICALLY_INSERTED');
 const checked=await readB00106ApprovalEvidence({client:readerClient,evidence});
 if(checked.exactEventStored!==true||
  checked.authenticatedIndependentDbReadback!==true||
  checked.ownerApprovalRecorded!==false||checked.grantsClaim!==false||
  checked.grantsAck!==false)
  fail('APPROVAL_EVIDENCE_READBACK_NOT_INDEPENDENTLY_VERIFIED');
 return Object.freeze({
  kind:'B00106_APPROVAL_AUDIT_INDEPENDENTLY_READBACK',
  inserted:true,exactEventStored:true,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
