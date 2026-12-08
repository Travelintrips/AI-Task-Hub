// CST-DEV B001-06: atomic Supabase PostgreSQL nonce consumption for ONE
// OpenClaw technical reviewer. Default OFF; no new pg SDK or live connector.
// The injected writer must use its own reviewed TLS LOGIN role, RLS & scope.
// No remote database mutations occur when this module is loaded.
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {TLSSocket} from 'node:tls';

const deny=x=>{throw Error('B00106_SINGLE_REVIEW_NONCE_'+x)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const TABLE='ai_task_bridge.b00106_openclaw_review_consumptions';
const ROLE='ai_task_b00106_openclaw_review_writer_dev';
const LOGIN='ai_task_b00106_openclaw_review_login_dev';
export const B00106_SINGLE_REVIEW_NONCE_BEGIN_SQL='BEGIN';
export const B00106_SINGLE_REVIEW_NONCE_SET_ROLE_SQL='SET LOCAL ROLE ai_task_b00106_openclaw_review_writer_dev';
export const B00106_SINGLE_REVIEW_NONCE_COMMIT_SQL='COMMIT';
export const B00106_SINGLE_REVIEW_NONCE_ROLLBACK_SQL='ROLLBACK';
export const B00106_SINGLE_REVIEW_NONCE_INSERT_SQL=
 'INSERT INTO '+TABLE+
 ' (job_id,nonce_sha256,source_sha256,review_run_id,issued_at,expires_at)'+
 ' VALUES($1::uuid,$2,$3,$4::uuid,to_timestamp($5::double precision/1000),'+
 ' to_timestamp($6::double precision/1000)) ON CONFLICT DO NOTHING';
export const B00106_SINGLE_REVIEW_NONCE_ROLE_SQL=[
 'SELECT current_user AS actor,session_user AS login,r.rolcanlogin AS can_login,',
 'login_role.rolcanlogin AS login_can_login,login_role.rolsuper AS login_superuser,',
 'login_role.rolbypassrls AS login_bypassrls,',
 'r.rolsuper AS superuser,r.rolbypassrls AS bypassrls,',
 's.ssl AS tls_active,s.version AS tls_version,',
 'c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,',
 "has_any_column_privilege(current_user,c.oid,'INSERT') AS can_insert,",
 "has_table_privilege(current_user,c.oid,'INSERT') AS broad_insert,",
 ...['job_id','nonce_sha256','source_sha256','review_run_id',
   'issued_at','expires_at'].map(col=>
   "has_column_privilege(current_user,c.oid,'"+col+"','INSERT') AS insert_"+col+","),
 "has_column_privilege(current_user,c.oid,'consumed_at','INSERT') AS insert_consumed_at,",
 "has_table_privilege(current_user,c.oid,'SELECT') AS can_select,",
 "has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,",
 "has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,",
 "has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,",
 "has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS can_create,",
 '(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid',
 ' AND p.polcmd=\'a\' AND p.polroles=ARRAY[r.oid]) AS insert_policy_count,',
 '(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid',
 ' AND p.polcmd<>\'a\') AS other_policy_count',
 'FROM pg_roles r JOIN pg_roles login_role ON login_role.rolname=session_user',
 'JOIN pg_class c ON c.oid=\''+TABLE+'\'::regclass',
 'LEFT JOIN pg_stat_ssl s ON s.pid=pg_backend_pid()',
 'WHERE r.rolname=current_user'
].join(' ');
function input(v){
 const fields=['jobId','nonceSha256','sourceSha256','reviewRunId',
  'issuedAtMs','expiresAtMs'];
 if(!v||typeof v!=='object'||Array.isArray(v)||
  Object.keys(v).sort().join('|')!==fields.sort().join('|')||
  v.jobId!==B006_RECLAIM_BRIDGE||!hex(v.nonceSha256)||
  !hex(v.sourceSha256)||!uuid(v.reviewRunId)||
  !Number.isSafeInteger(v.issuedAtMs)||!Number.isSafeInteger(v.expiresAtMs)||
  v.issuedAtMs<=0||v.expiresAtMs-v.issuedAtMs!==90_000)
  deny('EXACT_REVIEW_NONCE_REQUIRED');
 return [v.jobId,v.nonceSha256,v.sourceSha256,v.reviewRunId,
  v.issuedAtMs,v.expiresAtMs];
}
function role(record){
 const keys=['actor','login','can_login','login_can_login',
  'login_superuser','login_bypassrls','superuser','bypassrls',
  'tls_active','tls_version','rls','force_rls','can_insert','broad_insert',
  'insert_job_id','insert_nonce_sha256','insert_source_sha256',
  'insert_review_run_id','insert_issued_at','insert_expires_at',
  'insert_consumed_at','can_select','can_update','can_delete',
  'can_truncate','can_create','insert_policy_count','other_policy_count'];
 if(!record||Object.keys(record).sort().join('|')!==keys.sort().join('|')||
    record.actor!==ROLE||record.login!==LOGIN||
    record.can_login!==false||record.login_can_login!==true||
    record.login_superuser!==false||record.login_bypassrls!==false||
    record.superuser!==false||
    record.bypassrls!==false||record.tls_active!==true||
    !['TLSv1.2','TLSv1.3'].includes(record.tls_version)||
    record.rls!==true||record.force_rls!==true||
    record.can_insert!==true||record.broad_insert!==false||
    ['job_id','nonce_sha256','source_sha256','review_run_id',
     'issued_at','expires_at'].some(k=>record['insert_'+k]!==true)||
    record.insert_consumed_at!==false||
    record.can_select!==false||
    record.can_update!==false||record.can_delete!==false||
    record.can_truncate!==false||record.can_create!==false||
    record.insert_policy_count!==1||record.other_policy_count!==0)
  deny('DEDICATED_TLS_ROLE_RLS_REQUIRED');
}
// This is only an interface contract. A real connector MUST separately pin
// CST-DEV host/CA, TLS peer identity, role and current_user=session_user.
export function createB00106SingleReviewNoncePort({
 withWriter,env=process.env
}={}){
 if(typeof withWriter!=='function')deny('SCOPED_WRITER_REQUIRED');
 return async data=>{
  if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
    env?.B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true')
   deny('DEV_NONCE_WRITER_DISABLED');
  const values=input(data);
  let client;
  try{
   client=await withWriter();
   if(!client||typeof client.query!=='function'||typeof client.end!=='function'||
      client.connectionParameters?.host!=='db.xssrfshdrtdfupgqwfdw.supabase.co'||
      client.connectionParameters?.port!==5432||
      client.connectionParameters?.user!==LOGIN||
      client.connectionParameters?.database!=='postgres')
    deny('PINNED_CST_DEV_DB_CLIENT_REQUIRED');
   if(!(process.env.NODE_ENV==='test'&&
        client.__b00106SingleReviewSyntheticTls===true)){
    const connection=client.connection,settings=client.connectionParameters,
      stream=connection?.stream;
    if(!(stream instanceof TLSSocket)||stream.authorized!==true||
       stream.encrypted!==true||stream.destroyed===true||
       !['TLSv1.2','TLSv1.3'].includes(stream.getProtocol())||
       !stream.getPeerCertificate()?.raw||
       settings?.ssl?.rejectUnauthorized!==true||!settings.ssl.ca||
       settings.ssl.servername!==settings.host)
      deny('AUTHENTICATED_CST_DEV_TLS_REQUIRED');
   }
   // One transaction: dedicated LOGIN authenticates TLS; SET LOCAL ROLE
   // limits the INSERT to the pre-existing NOLOGIN/RLS writer.
   await client.query(B00106_SINGLE_REVIEW_NONCE_BEGIN_SQL);
   try{
    await client.query(B00106_SINGLE_REVIEW_NONCE_SET_ROLE_SQL);
    const checked=await client.query(B00106_SINGLE_REVIEW_NONCE_ROLE_SQL);
    if(checked?.rowCount!==1||checked.rows?.length!==1)
     deny('AUTHENTICATED_DB_ROLE_UNAVAILABLE');
    role(checked.rows[0]);
    const result=await client.query(B00106_SINGLE_REVIEW_NONCE_INSERT_SQL,values);
    if(result?.command!=='INSERT'||![0,1].includes(result.rowCount))
     deny('UNTRUSTED_ATOMIC_RESULT');
    await client.query(B00106_SINGLE_REVIEW_NONCE_COMMIT_SQL);
    return result.rowCount===1;
   }catch(error){
    await client.query(B00106_SINGLE_REVIEW_NONCE_ROLLBACK_SQL).catch(()=>{});
    throw error;
   }
  }catch(error){
   if(String(error?.message??'').startsWith('B00106_SINGLE_REVIEW_NONCE_'))
    throw error;
   deny('ATOMIC_SUPABASE_WRITE_UNAVAILABLE');
  }finally{
   if(client&&typeof client.end==='function')
    await client.end().catch(()=>{});
  }
 };
}
