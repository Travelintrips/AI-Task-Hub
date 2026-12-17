// B001-06 CST-DEV: independent append-only consent persistence and readback.
// SOURCE ONLY: no active runtime mount, no live role provisioning, no release authority.
import pg from 'pg';
import {TLSSocket} from 'node:tls';
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const deny=x=>{throw Error('B00106_CONSENT_DB_'+x)};
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const TABLE='ai_task_bridge.b00106_owner_confirmed_consents';
const AUDIT='ai_task_bridge.b00106_owner_approval_evidence';
const ROLES=Object.freeze({
 writer:'ai_task_b00106_consent_writer_dev',
 reader:'ai_task_b00106_consent_reader_dev'
});
const FIELDS=['job_id','consent_event_id','audit_event_id','owner_id_sha256',
 'owner_session_sha256','google_subject_sha256','review_sha256',
 'source_sha256','command_sha256','otp_attempt_sha256',
 'google_verified_at','confirmed_at'];
const HEX=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const keysEqual=(value,keys)=>value&&typeof value==='object'&&
 !Array.isArray(value)&&Object.keys(value).sort().join('|')===keys.slice().sort().join('|');
const sha=x=>createHash('sha256').update(x).digest('hex');
const scope="(job_id = '"+B006_RECLAIM_BRIDGE+"'::uuid)";
// SQL string literal for pg_get_expr() comparison, distinct from JS data.
const scopeSql="'"+scope.replaceAll("'","''")+"'";
// One role for INSERT only, one role for SELECT only. Never trust SET ROLE.
export const B00106_CONSENT_ROLE_SQL=[
 'SELECT current_user AS actor, session_user AS login,',
 'r.rolcanlogin AS can_login, r.rolinherit AS inherits_roles,',
 '(NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND',
 ' NOT r.rolcreatedb AND NOT r.rolreplication) AS unprivileged,',
 's.ssl AS tls_active, s.version AS tls_version,',
 'c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS force_rls,',
 "has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS can_create,",
 "has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,",
 "has_table_privilege(current_user,c.oid,'SELECT') AS can_select,",
 "has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,",
 "has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,",
 "has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,",
 "has_table_privilege(current_user,c.oid,'TRIGGER') AS can_trigger,",
 "has_table_privilege(current_user,c.oid,'REFERENCES') AS can_references,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND",
 " p.polcmd='a' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+ROLES.writer+"')]) AS writer_policy_count,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND",
 " p.polcmd='r' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+ROLES.reader+"')]) AS reader_policy_count,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND",
 " NOT ((p.polcmd='a' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+ROLES.writer+"')])",
 " OR (p.polcmd='r' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+ROLES.reader+"')]))) AS extra_policy_count,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND",
 " p.polcmd='a' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+ROLES.writer+"')]",
 " AND pg_get_expr(p.polwithcheck,p.polrelid)="+scopeSql+") AS writer_scoped_count,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND",
 " p.polcmd='r' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='"+ROLES.reader+"')]",
 " AND pg_get_expr(p.polqual,p.polrelid)="+scopeSql+") AS reader_scoped_count,",
 "(SELECT count(*)::int FROM pg_constraint k WHERE k.conrelid=c.oid",
 " AND k.contype='f' AND k.confrelid='"+AUDIT+"'::regclass",
 " AND k.confdeltype='r' AND k.convalidated=true AND k.condeferrable=false",
 " AND k.conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid=c.oid",
 " AND attname='audit_event_id')]::smallint[]",
 " AND k.confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE",
 " attrelid='"+AUDIT+"'::regclass AND attname='event_id')]::smallint[]) AS audit_fk_count",
 'FROM pg_roles r JOIN pg_class c ON c.oid=\''+TABLE+'\'::regclass',
 'LEFT JOIN pg_stat_ssl s ON s.pid=pg_backend_pid()',
 'WHERE r.rolname=current_user'
].join(' ');
export const B00106_CONSENT_INSERT_SQL='INSERT INTO '+TABLE+
 ' ('+FIELDS.join(',')+') VALUES('+
 FIELDS.map((_,i)=>'$'+(i+1)+(i<3?'::uuid':'')).join(',')+
 ') ON CONFLICT DO NOTHING';
export const B00106_CONSENT_READ_SQL='SELECT '+FIELDS.join(',')+
 ' FROM '+TABLE+' WHERE job_id=$1::uuid AND consent_event_id=$2::uuid';
function consentValues(consent){
 if(!keysEqual(consent,FIELDS)||consent.job_id!==B006_RECLAIM_BRIDGE||
   !UUID.test(consent.consent_event_id??'')||
   !UUID.test(consent.audit_event_id??'')||
   FIELDS.slice(3,10).some(k=>!HEX.test(consent[k]??'')))
  deny('EXACT_JOB_AND_DIGEST_FIELDS_REQUIRED');
 const gt=Date.parse(consent.google_verified_at),ct=Date.parse(consent.confirmed_at);
 if(!Number.isFinite(gt)||!Number.isFinite(ct)||gt>ct||
   ct-gt>600000||new Date(gt).toISOString()!==consent.google_verified_at||
   new Date(ct).toISOString()!==consent.confirmed_at)
  deny('GOOGLE_TIME_OR_CONSENT_TIME_INVALID');
 return FIELDS.map(k=>consent[k]);
}
function transport(client,kind){
 if(process.env.NODE_ENV==='test'&&client?.__b00106ConsentSyntheticTls===true)
  return true;
 const cfg=client?.connectionParameters,stream=client?.connection?.stream;
 if(cfg?.host!==HOST||cfg.port!==5432||cfg.database!=='postgres'||
    cfg.user!==ROLES[kind]||!(stream instanceof TLSSocket)||
    stream.authorized!==true||stream.encrypted!==true||
    stream.destroyed===true||
    !['TLSv1.2','TLSv1.3'].includes(stream.getProtocol())||
    !stream.getPeerCertificate()?.raw||
    cfg.ssl?.rejectUnauthorized!==true||!cfg.ssl.ca||
    cfg.ssl.servername!==HOST)
  deny('DIRECT_TLS_DEDICATED_ROLE_REQUIRED');
 return true;
}
const columns=['actor','login','can_login','inherits_roles','unprivileged',
 'tls_active','tls_version','rls_enabled','force_rls','can_create',
 'can_insert','can_select','can_update','can_delete','can_truncate',
 'can_trigger','can_references','writer_policy_count','reader_policy_count',
 'extra_policy_count','writer_scoped_count','reader_scoped_count',
 'audit_fk_count'];
export async function inspectB00106ConsentRole({client,kind}={}){
 if(!['reader','writer'].includes(kind)||!client||typeof client.query!=='function')
  deny('RESTRICTED_CLIENT_REQUIRED');
 transport(client,kind);
 let result;
 try{result=await client.query(B00106_CONSENT_ROLE_SQL)}
 catch{deny('ROLE_PREFLIGHT_UNAVAILABLE')}
 if(result?.rowCount!==1||result.rows?.length!==1||
   !keysEqual(result.rows[0],columns))
  deny('EXACT_ROLE_PROOF_REQUIRED');
 const x=result.rows[0];
 const same=x.actor===ROLES[kind]&&x.login===ROLES[kind]&&
   x.can_login===true&&x.inherits_roles===false&&x.unprivileged===true&&
   x.tls_active===true&&['TLSv1.2','TLSv1.3'].includes(x.tls_version)&&
   x.rls_enabled===true&&x.force_rls===true&&
   [x.can_create,x.can_update,x.can_delete,x.can_truncate,x.can_trigger,
     x.can_references].every(v=>v===false)&&
   x.writer_policy_count===1&&x.reader_policy_count===1&&
   x.extra_policy_count===0&&x.writer_scoped_count===1&&
   x.reader_scoped_count===1&&x.audit_fk_count===1&&
   (kind==='writer'?(x.can_insert===true&&x.can_select===false):
    (x.can_insert===false&&x.can_select===true));
 if(!same)deny('ROLE_RLS_GRANT_OR_AUDIT_FK_DRIFT');
 return Object.freeze({authenticatedRole:kind,eligible:true,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false});
}
const rowNormalized=x=>{
 if(!x||!keysEqual(x,FIELDS))deny('UNEXPECTED_CONSENT_READBACK_SHAPE');
 return Object.fromEntries(FIELDS.map(k=>[k,
  (k==='google_verified_at'||k==='confirmed_at')&&x[k] instanceof Date
   ?x[k].toISOString():x[k]]));
};
export async function recordB00106ConfirmedConsentOnce({
 writerClient,readerClient,consent
}={}){
 const values=consentValues(consent);
 if(!writerClient||!readerClient||writerClient===readerClient)
  deny('DISTINCT_CLIENT_SESSIONS_REQUIRED');
 // Preflight both sessions BEFORE attempting any durable write.
 await inspectB00106ConsentRole({client:writerClient,kind:'writer'});
 await inspectB00106ConsentRole({client:readerClient,kind:'reader'});
 let result;
 try{result=await writerClient.query(B00106_CONSENT_INSERT_SQL,values)}
 catch{deny('APPEND_ONLY_INSERT_UNAVAILABLE')}
 if(result?.command!=='INSERT'||result.rowCount!==1)
  deny('DUPLICATE_OR_NONATOMIC_CONSENT');
 let read;
 try{read=await readerClient.query(B00106_CONSENT_READ_SQL,
  [consent.job_id,consent.consent_event_id])}
 catch{deny('INDEPENDENT_READBACK_UNAVAILABLE')}
 if(read?.command!=='SELECT'||read.rowCount!==1||read.rows?.length!==1)
  deny('EXACT_SINGLE_READBACK_REQUIRED');
 const actual=rowNormalized(read.rows[0]);
 if(FIELDS.some(k=>actual[k]!==consent[k]))
  deny('CONSENT_ROW_OR_GOOGLE_AUDIT_DIGEST_MISMATCH');
 return Object.freeze({
  kind:'B00106_CONFIRMED_OWNER_CONSENT_INDEPENDENT_DB_READBACK',
  consentSha256:sha(canonicalJson(consent)),
  consentEventId:consent.consent_event_id,auditEventId:consent.audit_event_id,
  inserted:true,independentReadback:true,
  writerAuthenticated:true,readerAuthenticated:true,
  grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'
 });
}
// Read-only historical consent inventory. Never renew, rebind, or grant authority.
export function makeB00106ExistingConsentReader({withReader}={}){
 if(typeof withReader!=='function')deny('EXISTING_CONSENT_READER_REQUIRED');
 return async({ownerId,googleSubjectId}={})=>{
  if(typeof ownerId!=='string'||!ownerId.trim()||ownerId.length>128||
     typeof googleSubjectId!=='string'||!UUID.test(googleSubjectId.toLowerCase()))
   deny('EXISTING_CONSENT_OWNER_REQUIRED');
  let client;
  try{
   client=await withReader();
   await inspectB00106ConsentRole({client,kind:'reader'});
   const result=await client.query('SELECT '+FIELDS.join(',')+
    ' FROM '+TABLE+' WHERE job_id=$1::uuid',[B006_RECLAIM_BRIDGE]);
   if(result?.command!=='SELECT'||![0,1].includes(result.rowCount)||
      result.rows?.length!==result.rowCount)deny('EXISTING_CONSENT_READBACK_INVALID');
   if(result.rowCount===0)return null;
   const row=rowNormalized(result.rows[0]);consentValues(row);
   if(row.owner_id_sha256!==sha(ownerId)||
      row.google_subject_sha256!==sha(googleSubjectId.toLowerCase()))
    deny('EXISTING_CONSENT_OWNER_MISMATCH');
   return Object.freeze({sourceSha256:row.source_sha256,
    reviewSha256:row.review_sha256,confirmedAt:row.confirmed_at});
  }finally{
   if(client&&typeof client.end==='function')await client.end().catch(()=>{});
  }
 };
}
export function makeB00106ConfirmedConsentPort({withWriter,withReader}={}){
 if(typeof withWriter!=='function'||typeof withReader!=='function')
  deny('TWO_DEDICATED_PORTS_REQUIRED');
 return async consent=>{
  let writerClient,readerClient;
  try{
   writerClient=await withWriter();
   readerClient=await withReader();
   return await recordB00106ConfirmedConsentOnce({writerClient,readerClient,consent});
  }finally{
   for(const client of [readerClient,writerClient])
    if(client&&typeof client.end==='function')await client.end().catch(()=>{});
  }
 };
}
// A separate read-only admission check BEFORE single-use OTP issuance.
// Both exact dedicated roles must really connect and pass TLS/FORCE RLS/ACL
// before the only issuance reservation or outbound SMTP can occur.
export function makeB00106ConsentPreflightPort({withWriter,withReader}={}){
 if(typeof withWriter!=='function'||typeof withReader!=='function')
  deny('PREFLIGHT_TWO_DEDICATED_PORTS_REQUIRED');
 return async()=>{
  let writerClient,readerClient;
  try{
   writerClient=await withWriter();
   readerClient=await withReader();
   if(!writerClient||!readerClient||writerClient===readerClient)
    deny('PREFLIGHT_DISTINCT_SESSIONS_REQUIRED');
   const writer=await inspectB00106ConsentRole({client:writerClient,kind:'writer'});
   const reader=await inspectB00106ConsentRole({client:readerClient,kind:'reader'});
   if(writer?.eligible!==true||reader?.eligible!==true||
      writer.authenticatedRole!=='writer'||reader.authenticatedRole!=='reader'||
      writer.grantsClaim!==false||reader.grantsClaim!==false)
    deny('PREFLIGHT_ROLE_READINESS_UNPROVEN');
   return Object.freeze({
    kind:'B00106_CONSENT_TWO_ROLES_PREFLIGHT',ready:true,
    writerAuthenticated:true,readerAuthenticated:true,
    ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
    releaseDecision:'NO_GO'
   });
  }finally{
   for(const client of [readerClient,writerClient])
    if(client&&typeof client.end==='function')await client.end().catch(()=>{});
  }
 };
}

export async function connectB00106ConsentClient({kind,settings,createClient}={}){
 if(!['reader','writer'].includes(kind)||!keysEqual(settings,
   ['host','port','database','user','password','caPem','tlsServerName','caSha256']))
  deny('EXACT_CLIENT_SETTINGS_REQUIRED');
 const {host,port,database,user,password,caPem,tlsServerName,caSha256}=settings;
 if(host!==HOST||port!==5432||database!=='postgres'||user!==ROLES[kind]||
   tlsServerName!==HOST||typeof password!=='string'||password.length<16||
   password.length>4096||typeof caPem!=='string'||
   !caPem.includes('-----BEGIN CERTIFICATE-----')||
   !caPem.includes('-----END CERTIFICATE-----')||
   !HEX.test(caSha256)||sha(caPem)!==caSha256)
  deny('PINNED_DEV_ENDPOINT_AND_ROLE_REQUIRED');
 if(createClient!==undefined&&process.env.NODE_ENV!=='test')
  deny('TEST_CLIENT_INJECTION_DENIED');
 const factory=createClient??(options=>new pg.Client(options));
 const client=factory({host,port,database,user,password,
  ssl:{ca:caPem,rejectUnauthorized:true,servername:HOST,minVersion:'TLSv1.2'},
  connectionTimeoutMillis:6000,statement_timeout:8000,
  application_name:'b00106-consent-'+kind+'-dev'});
 if(!client||typeof client.connect!=='function'||typeof client.query!=='function'||
    typeof client.end!=='function')deny('TRUSTED_PG_CLIENT_REQUIRED');
 try{
  await client.connect();transport(client,kind);return client;
 }catch{
  await client.end().catch(()=>{});
  deny('PINNED_CLIENT_CONNECTION_REJECTED');
 }
}
