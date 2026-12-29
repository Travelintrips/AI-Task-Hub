// CST-DEV B001-06: read-only evidence of a distinct, restricted rate writer.
// A callback or SET ROLE is never proof of the authenticated database login.
import {TLSSocket} from 'node:tls';
const ROLE='ai_task_b00106_owner_rate_dev';
const PROJECT='xssrfshdrtdfupgqwfdw';
const fail=x=>{throw Error('B00106_RATE_READY_'+x)};
export const B00106_RATE_READINESS_SQL=[
 'SELECT current_user AS actor, session_user AS login,',
 'r.rolcanlogin AS can_login,',
 'NOT r.rolbypassrls AND NOT r.rolsuper AS unprivileged,',
 's.ssl AS tls_active,s.version AS tls_version,',
 'c.relrowsecurity AS rls_enabled,c.relforcerowsecurity AS force_rls,',
 "has_table_privilege(current_user,c.oid,'INSERT') AS broad_insert,",
 "has_table_privilege(current_user,c.oid,'SELECT') AS broad_select,",
 "has_table_privilege(current_user,c.oid,'UPDATE') AS broad_update,",
 "has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,",
 "has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,",
 "has_table_privilege(current_user,c.oid,'TRIGGER') AS can_trigger,",
 "has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS can_create,",
 "has_column_privilege(current_user,c.oid,'owner_sha256','INSERT') AS insert_owner,",
 "has_column_privilege(current_user,c.oid,'phase','INSERT') AS insert_phase,",
 "has_column_privilege(current_user,c.oid,'bucket_start','INSERT') AS insert_bucket,",
 "has_column_privilege(current_user,c.oid,'attempt_count','INSERT') AS insert_counter,",
 "has_column_privilege(current_user,c.oid,'attempt_count','SELECT') AS read_counter,",
 "has_column_privilege(current_user,c.oid,'attempt_count','UPDATE') AS update_counter,",
 "has_column_privilege(current_user,c.oid,'owner_sha256','UPDATE') AS update_owner,",
 "has_column_privilege(current_user,c.oid,'phase','UPDATE') AS update_phase,",
 "has_column_privilege(current_user,c.oid,'bucket_start','UPDATE') AS update_bucket,",
 "has_column_privilege(current_user,c.oid,'owner_sha256','SELECT') AS read_owner,",
 "has_column_privilege(current_user,c.oid,'phase','SELECT') AS read_phase,",
 "has_column_privilege(current_user,c.oid,'bucket_start','SELECT') AS read_bucket,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid",
 " AND p.polcmd='a' AND p.polroles=ARRAY[r.oid]) AS insert_policies,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid",
 " AND p.polcmd='r' AND p.polroles=ARRAY[r.oid]) AS select_policies,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid",
 " AND p.polcmd='w' AND p.polroles=ARRAY[r.oid]) AS update_policies,",
 "(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid",
 " AND (p.polcmd='*' OR p.polroles<>ARRAY[r.oid])) AS unexpected_policies",
 'FROM pg_roles r',
 "JOIN pg_class c ON c.oid='ai_task_bridge.b00106_owner_otp_http_rate'::regclass",
 'LEFT JOIN pg_stat_ssl s ON s.pid=pg_backend_pid()',
 'WHERE r.rolname=current_user'
].join(' ');
const keys=['actor','login','can_login','unprivileged','tls_active','tls_version',
 'rls_enabled','force_rls','broad_insert','broad_select','broad_update',
 'can_delete','can_truncate','can_trigger','can_create','insert_owner',
 'insert_phase','insert_bucket','insert_counter','read_counter',
 'update_counter','update_owner','update_phase','update_bucket',
 'read_owner','read_phase','read_bucket','insert_policies',
 'select_policies','update_policies','unexpected_policies'];
function authenticatedTransport(client){
 if(process.env.NODE_ENV==='test'&&client?.__b00106RateTestTlsProof){
  const proof=client.__b00106RateTestTlsProof;
  if(proof.clientTlsAuthenticated===true&&['DIRECT','SUPAVISOR_SESSION'].includes(proof.mode))
   return proof.mode;
  fail('INVALID_TEST_TLS_PROOF');
 }
 const cfg=client?.connectionParameters;
 const host=cfg?.host;const user=cfg?.user;const port=cfg?.port;
 const direct=host==='db.'+PROJECT+'.supabase.co'&&user===ROLE&&port===5432;
 const pooled=typeof host==='string'&&host.endsWith('.pooler.supabase.com')&&
  user===ROLE+'.'+PROJECT&&port===5432;
 if(!direct&&!pooled)fail('DEDICATED_DEV_ENDPOINT_REQUIRED');
 const stream=client?.connection?.stream;
 const ssl=cfg.ssl;
 if(!(stream instanceof TLSSocket)||stream.encrypted!==true||
  stream.authorized!==true||stream.destroyed===true||
  !['TLSv1.2','TLSv1.3'].includes(stream.getProtocol())||
  !stream.getPeerCertificate()?.raw||
  ssl?.rejectUnauthorized!==true||!ssl.ca||
  ssl.servername!==host)
  fail('PINNED_AUTHENTICATED_CLIENT_TLS_REQUIRED');
 return pooled?'SUPAVISOR_SESSION':'DIRECT';
}
export async function inspectB00106RateWriterConnection({client}={}){
 if(!client||typeof client.query!=='function')fail('DEDICATED_CLIENT_REQUIRED');
 const mode=authenticatedTransport(client);
 let result;
 try{result=await client.query(B00106_RATE_READINESS_SQL)}
 catch{fail('POSTGRES_READINESS_UNAVAILABLE')}
 if(result?.rowCount!==1||result.rows?.length!==1)fail('UNVERIFIED_DATABASE_ROLE');
 const r=result.rows[0];
 if(Object.keys(r).sort().join('|')!==keys.slice().sort().join('|'))
  fail('UNEXPECTED_DATABASE_PROOF');
 const tls=(r.tls_active===true&&['TLSv1.2','TLSv1.3'].includes(r.tls_version))||
  (mode==='SUPAVISOR_SESSION'&&r.tls_active===false&&r.tls_version===null);
 const eligible=r.actor===ROLE&&r.login===ROLE&&r.can_login===true&&
  r.unprivileged===true&&tls&&r.rls_enabled===true&&r.force_rls===true&&
  [r.broad_insert,r.broad_select,r.broad_update,r.can_delete,
   r.can_truncate,r.can_trigger,r.can_create,r.update_owner,r.update_phase,
   r.update_bucket].every(x=>x===false)&&
  [r.insert_owner,r.insert_phase,r.insert_bucket,r.insert_counter,
   r.read_counter,r.update_counter,r.read_owner,r.read_phase,r.read_bucket].every(x=>x===true)&&
  r.insert_policies===1&&r.select_policies===1&&r.update_policies===1&&
  r.unexpected_policies===0;
 return Object.freeze({kind:'B00106_RATE_WRITER_AUTHENTICATED_READINESS',
  eligibleForRateWrite:eligible,realLoginRoleVerified:r.login===ROLE&&r.actor===ROLE,
  clientTlsAuthenticated:true,backendTlsAccepted:tls,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO'});
}
