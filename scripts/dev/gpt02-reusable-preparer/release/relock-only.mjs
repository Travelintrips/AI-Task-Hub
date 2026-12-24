// Source-only candidate for independent reusable preparation relock.
// Never calls the existing maintenance executor or legacy cleanup routines.
// The default-disabled unit and separate credential are subject to actual
// reviewed DEV deployment, exact role provisioning and independent readback.
import {constants,openSync,fstatSync,readFileSync,closeSync} from 'node:fs';
import {X509Certificate} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
export const REUSABLE_RELOCK_BODY_SHA256='7c32684219dd9c83397dd0298b4d65655557c09dd3324c130dffe3845ba9902b';
const ROLE='dev_gpt02_relock_catalog_auditor',HOST='db.xssrfshdrtdfupgqwfdw.supabase.co',PROJECT='xssrfshdrtdfupgqwfdw';
const CA_PIN='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa';
const DIR='/run/credentials/gpt02-reusable-preparer-relock.service';
const fail=code=>{throw new Error(code)};
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
const noAuthority={authorizationGranted:false,signingPermitted:false,dispatchPermitted:false,prepared:false,finalAckVerified:false};
const PREFLIGHT=`SELECT EXISTS (
 SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON p.prolang=l.oid
 JOIN pg_catalog.pg_roles r ON r.rolname=session_user
 WHERE current_database()='postgres' AND session_user='dev_gpt02_relock_catalog_auditor' AND current_user=session_user
 AND p.oid=pg_catalog.to_regprocedure('gpt02_guard.relock_task183_preparer()')
 AND l.lanname='plpgsql' AND p.prosecdef AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
 AND p.proconfig=ARRAY['search_path=pg_catalog']
 AND p.proacl::text='{postgres=X/postgres,dev_gpt02_relock_catalog_auditor=X/postgres}'
 AND pg_catalog.has_schema_privilege(session_user,'gpt02_guard','USAGE')
 AND pg_catalog.has_function_privilege(session_user,p.oid,'EXECUTE')
 AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')='${REUSABLE_RELOCK_BODY_SHA256}'
 AND r.rolcanlogin AND r.rolconnlimit=1 AND r.rolvaliduntil>clock_timestamp()
 AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolinherit)
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
 AND NOT pg_catalog.has_database_privilege(session_user,current_database(),'CREATE')
 AND NOT pg_catalog.has_schema_privilege(session_user,'gpt02_guard','CREATE')
 AND NOT pg_catalog.has_schema_privilege(session_user,'gpt02_relock_audit','CREATE')
 AND (SELECT count(*) FROM pg_catalog.pg_proc q JOIN pg_catalog.pg_namespace n ON n.oid=q.pronamespace
      WHERE n.nspname IN ('gpt02_guard','gpt02_relock_audit')
      AND pg_catalog.has_schema_privilege(r.oid,n.oid,'USAGE') AND pg_catalog.has_function_privilege(r.oid,q.oid,'EXECUTE')
      AND q.oid=p.oid)=1
 AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc q JOIN pg_catalog.pg_namespace n ON n.oid=q.pronamespace
      WHERE n.nspname IN ('gpt02_guard','gpt02_relock_audit')
      AND pg_catalog.has_schema_privilege(r.oid,n.oid,'USAGE') AND pg_catalog.has_function_privilege(r.oid,q.oid,'EXECUTE')
      AND q.oid<>p.oid
      AND q.oid IS DISTINCT FROM pg_catalog.to_regprocedure('gpt02_relock_audit.reader_consumption_persisted(name,text,text,uuid,uuid,uuid,uuid,text)')
      AND q.oid IS DISTINCT FROM pg_catalog.to_regprocedure('gpt02_relock_audit.scoped_reader_fully_locked(name)'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class t JOIN pg_catalog.pg_namespace ns ON ns.oid=t.relnamespace
      WHERE ((ns.nspname='public' AND t.relname IN ('ai_tasks','team_members','audit_logs','users','ai_execution_jobs'))
         OR (ns.nspname='gpt02_stage' AND t.relname IN ('core_preparations','preparation_grants'))
         OR (ns.nspname='ai_platform' AND t.relname IN ('ai_coding_tasks','ai_coding_runs','ai_coding_bridge_commands')))
      AND (pg_catalog.has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR pg_catalog.has_any_column_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 ) AS authorized`;
export async function runDedicatedRelock(client){
 const check=await client.query({text:PREFLIGHT,query_timeout:2500});
 if(check.rows?.length!==1||check.rows[0]?.authorized!==true)fail('REUSABLE_RELOCK_SCOPE_NOT_VERIFIED');
 const reply=await client.query({text:'SELECT role_locked,sessions_terminated,sessions_remaining,canary_active,operational_active FROM gpt02_guard.relock_task183_preparer()',query_timeout:8000});
 const r=reply.rows?.[0];
 if(reply.rows?.length!==1||!r||typeof r.role_locked!=='boolean'||r.canary_active!==false||typeof r.operational_active!=='boolean'||
 !Number.isSafeInteger(r.sessions_terminated)||r.sessions_terminated<0||r.sessions_terminated>1000||
 !Number.isSafeInteger(r.sessions_remaining)||r.sessions_remaining<0||r.sessions_remaining>1||
 (r.role_locked&&(r.sessions_remaining!==0||r.operational_active))||
 (!r.role_locked&&(!r.operational_active||r.sessions_terminated!==0)))fail('REUSABLE_RELOCK_RESULT_INVALID');
 return Object.freeze({...noAuthority,roleLocked:r.role_locked,sessionsTerminated:r.sessions_terminated,
  sessionsRemaining:r.sessions_remaining,operationalActive:r.operational_active,canaryActive:false});
}
export function validateDedicatedCredential(c,ca){
 if(!exact(c,['database','host','password','port','projectRef','sslMode','user'])||c.database!=='postgres'||c.host!==HOST||
 c.projectRef!==PROJECT||c.port!==5432||c.user!==ROLE||c.sslMode!=='verify-full'||typeof c.password!=='string'||c.password.length<45||c.password.length>256)
  fail('REUSABLE_RELOCK_CREDENTIAL_SCOPE_INVALID');
 if(typeof ca!=='string'||(ca.match(/-----BEGIN CERTIFICATE-----/g)||[]).length!==1)fail('REUSABLE_RELOCK_CA_PIN_INVALID');
 let fingerprint;
 try{fingerprint=new X509Certificate(ca).fingerprint256.replaceAll(':','').toLowerCase()}catch{fail('REUSABLE_RELOCK_CA_PIN_INVALID')}
 if(fingerprint!==CA_PIN)fail('REUSABLE_RELOCK_CA_PIN_INVALID');
 return Object.freeze({host:HOST,port:5432,database:'postgres',user:ROLE,password:c.password,
  ssl:{ca,rejectUnauthorized:true,servername:HOST},connectionTimeoutMillis:4000,query_timeout:15000,statement_timeout:12000,
  application_name:'gpt02-reusable-preparer-relock-dev'});
}
function readCredential(path,max){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC);
 try{const st=fstatSync(fd);if(!st.isFile()||st.nlink!==1||(st.mode&0o022)!==0||st.size<1||st.size>max)fail('REUSABLE_RELOCK_CREDENTIAL_FILE_UNSAFE');return readFileSync(fd,'utf8')}
 finally{closeSync(fd)}
}
export async function main(env=process.env){
 let client;
 try{
  if(env.NODE_ENV!=='development'||env.APP_ENV!=='development'||env.GPT02_REUSABLE_RELOCK_ENABLED!=='true'||
     env.CREDENTIALS_DIRECTORY!==DIR||env.NODE_TLS_REJECT_UNAUTHORIZED==='0')fail('REUSABLE_RELOCK_NOT_ENABLED');
  const conf=validateDedicatedCredential(JSON.parse(readCredential(DIR+'/reusable-relock-dsn',4096)),readCredential(DIR+'/supabase-ca.pem',8192));
  // Reuse the established official driver installation, never the app pool.
  const {Client}=require('/opt/gpt02-reader-runtime/node_modules/pg');client=new Client(conf);await client.connect();
  const stream=client.connection?.stream;
  if(stream?.encrypted!==true||stream.authorized!==true)fail('REUSABLE_RELOCK_TLS_NOT_VERIFIED');
  const evidence=await runDedicatedRelock(client);console.log(JSON.stringify(evidence));return 0;
 }catch(e){const reason=typeof e?.message==='string'&&e.message.startsWith('REUSABLE_RELOCK_')?e.message:'REUSABLE_RELOCK_CUSTODY_OR_DATABASE_UNAVAILABLE';console.error(JSON.stringify({...noAuthority,reason}));return 3}
 finally{if(client)try{await client.end()}catch{/* fail closed */}}
}
if(process.argv[1]===fileURLToPath(import.meta.url))process.exitCode=await main();
