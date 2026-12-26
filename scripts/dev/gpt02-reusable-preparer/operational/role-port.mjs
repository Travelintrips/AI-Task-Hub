// Default-off dedicated CST-DEV transport. No generic query API exported.
import {constants,openSync,fstatSync,readFileSync,closeSync} from 'node:fs';
import {X509Certificate} from 'node:crypto';
import {createRequire} from 'node:module';
import {buildRuntimeCredentials} from './runtime-credentials.mjs';
import {verifySystemdCredentialAcl} from './protected-credential-acl.mjs';
const require=createRequire(import.meta.url);
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co',PROJECT='xssrfshdrtdfupgqwfdw';
const CA_PIN='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa';
const deny=code=>{throw Error('PREP_OPERATIONAL_'+code)};
const defs={
 writer:['dev_gpt02_decision_writer','task200-gpt02-prepare-writer',['record']],
 owner:['dev_gpt02_decision_owner_reader','task200-gpt02-prepare-owner',['read']],
 issuer:['dev_gpt02_decision_issuer_reader','task200-gpt02-prepare-issuer',['read']],
 grant:['dev_gpt02_prepare_issuer','task200-gpt02-prepare-grant',['facts','issue']],
};
const fn={
 record:['record_prepare_owner_decision(text,text,uuid,bigint,text)','gpt02_decision_function_owner','d2b15986175955dbff59b24d3fb5decdde009f0862c40b726479305a0c67e37e','SELECT gpt02_stage.record_prepare_owner_decision($1,$2,$3,$4,$5) AS id'],
 read:['read_prepare_owner_decision(integer,text,uuid,uuid,text)','gpt02_decision_function_owner','225d20973965c823457a5d8c569cbd5699c74806549c7ed6dfd169cff366d928','SELECT gpt02_stage.read_prepare_owner_decision($1,$2,$3,$4,$5) AS snapshot'],
 facts:['prepare_issuer_facts(integer,text)','gpt02_prepare_issuer_owner','507d4716c8ab93608ff154aeab69bf08a1491c96e2ac162c6962e6b878cff733','SELECT gpt02_stage.prepare_issuer_facts($1,$2) AS facts'],
 issue:['issue_prepare_evidence(jsonb)','gpt02_prepare_issuer_owner','9d2cdc37a937480fa07af914f2b560fa790d0cae1f69889b829058a8740e9f5e','SELECT gpt02_stage.issue_prepare_evidence($1::jsonb) AS grant_id'],
};
export function credentialDirectory(kind){if(!Object.hasOwn(defs,kind))deny('ROLE');return '/run/credentials/'+defs[kind][1]+'.service'}
export function requireOperationalGate(kind,env){
 if(env.NODE_ENV!=='development'||env.APP_ENV!=='development'||env.GPT02_PREPARE_OPERATIONAL_ENABLED!=='true'||env.NODE_TLS_REJECT_UNAUTHORIZED==='0'||env.CREDENTIALS_DIRECTORY!==credentialDirectory(kind))deny('DISABLED');
}
export function readProtectedCredential(kind,name,max){
 if(!['dsn.json','supabase-ca.pem','signing-key.pem','signer-pins.json','kms-custody.json','wif-client.pem','wif-client-key.pem'].includes(name))deny('CREDENTIAL_NAME');
 const fd=openSync(credentialDirectory(kind)+'/'+name,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC);
 try{const s=fstatSync(fd);if(!s.isFile()||s.nlink!==1||s.size<1||s.size>max)deny('CREDENTIAL_FILE');
  if((s.mode&0o077)!==0){
   const dirfd=openSync(credentialDirectory(kind),constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW|constants.O_CLOEXEC);
   try{if(!verifySystemdCredentialAcl(dirfd,fd))deny('CREDENTIAL_FILE')}finally{closeSync(dirfd)}
  }
  return readFileSync(fd,'utf8')}finally{closeSync(fd)}
}
export function validateCredential(kind,c,ca){
 if(!Object.hasOwn(defs,kind)||!c||Object.keys(c).sort().join(',')!=='database,host,password,port,projectRef,sslMode,user'||c.database!=='postgres'||c.host!==HOST||c.projectRef!==PROJECT||c.port!==5432||c.user!==defs[kind][0]||c.sslMode!=='verify-full'||typeof c.password!=='string'||c.password.length<45||c.password.length>256)deny('CREDENTIAL_SCOPE');
 if(typeof ca!=='string'||(ca.match(/-----BEGIN CERTIFICATE-----/g)||[]).length!==1||new X509Certificate(ca).fingerprint256.replaceAll(':','').toLowerCase()!==CA_PIN)deny('CA_PIN');
 return {host:HOST,port:5432,database:'postgres',user:c.user,password:c.password,ssl:{ca,rejectUnauthorized:true,servername:HOST},connectionTimeoutMillis:4000,query_timeout:6000,statement_timeout:5000,application_name:defs[kind][1]};
}
const catalog=`SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname=$1
 AND current_database()='postgres' AND session_user=r.rolname AND current_user=session_user
 AND current_setting('transaction_isolation')='serializable'
 AND r.rolcanlogin AND r.rolconnlimit=1 AND r.rolvaliduntil>clock_timestamp()
 AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolinherit)
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
 AND NOT pg_catalog.has_database_privilege(r.oid,current_database(),'CREATE')
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND pg_catalog.has_schema_privilege(r.oid,n.oid,'CREATE'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class t JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
 CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(t.relacl,pg_catalog.acldefault('r',t.relowner))) acl
 WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND t.relkind IN ('r','p','v','m','f')
 AND acl.grantee=r.oid AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class t ON t.oid=a.attrelid
 JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
 CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) acl
 WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND t.relkind IN ('r','p','v','m','f')
 AND a.attnum>0 AND NOT a.attisdropped AND acl.grantee=r.oid
 AND acl.privilege_type IN ('SELECT','INSERT','UPDATE','REFERENCES'))
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON p.pronamespace=n.oid
 WHERE n.nspname IN ('gpt02_stage','gpt02_guard','ai_platform','gpt02_relock_audit') AND pg_catalog.has_schema_privilege(r.oid,n.oid,'USAGE') AND pg_catalog.has_function_privilege(r.oid,p.oid,'EXECUTE') AND NOT(p.oid=ANY($2::oid[])))
 ) AS authorized`;
const pin=`SELECT p.oid::text AS oid FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid=p.prolang
 WHERE p.oid=pg_catalog.to_regprocedure($1) AND p.prosecdef AND l.lanname='plpgsql' AND pg_catalog.pg_get_userbyid(p.proowner)=$2 AND p.proconfig=ARRAY['search_path=pg_catalog'] AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')=$3 AND pg_catalog.has_function_privilege(session_user,p.oid,'EXECUTE')`;
const gate=`SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_proc p ON t.tgfoid=p.oid
 WHERE t.tgrelid=pg_catalog.to_regclass('gpt02_stage.preparation_grants') AND t.tgname='prep_decision_active_gate' AND t.tgenabled IN ('O','A') AND t.tgtype=7 AND p.oid=pg_catalog.to_regprocedure('gpt02_stage.require_active_prepare_decision()')
 AND p.prosecdef AND pg_catalog.pg_get_userbyid(p.proowner)='gpt02_decision_function_owner' AND p.proconfig=ARRAY['search_path=pg_catalog']
 AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')='9e7ef87c3c8c4a184826311394a66c985424ac42cdc4d08ba8409f57fcebd683'
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc h WHERE h.oid=pg_catalog.to_regprocedure('gpt02_stage.prepare_decision_facts(integer,text)') AND h.prosecdef AND pg_catalog.pg_get_userbyid(h.proowner)='gpt02_decision_function_owner' AND h.proconfig=ARRAY['search_path=pg_catalog'] AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(h.prosrc,'UTF8')),'hex')='803c1f18abe12828e79a36147af23a9239f879caff3ed058733d3187989ea375')
 ) AS authorized`;
function one(r){if(r?.rows?.length!==1)deny('READBACK');return r.rows[0]}
export async function runScopedTransaction(client,kind,op){
 if(!Object.hasOwn(defs,kind))deny('ROLE');
 let begun=false,committing=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');begun=true;
  const allowed=defs[kind][2],oids=[];
  for(const k of allowed){const [name,owner,hash]=fn[k];oids.push(one(await client.query(pin,['gpt02_stage.'+name,owner,hash])).oid)}
  if(one(await client.query(catalog,[defs[kind][0],oids])).authorized!==true||one(await client.query(gate)).authorized!==true)deny('CATALOG');
  const call=async(k,args)=>{if(!allowed.includes(k))deny('FUNCTION_SCOPE');return one(await client.query(fn[k][3],args));};
  const result=await op(call);committing=true;
  if((await client.query('COMMIT'))?.command!=='COMMIT')deny('COMMIT_UNKNOWN_NO_RETRY');
  return result;
 }catch(e){if(committing)deny('COMMIT_UNKNOWN_NO_RETRY');if(begun)try{await client.query('ROLLBACK')}catch{deny('ROLLBACK_UNKNOWN_NO_RETRY')}throw e;}
}
// No alternative credentials/host/driver or environment passed from HTTP.
const trustedCredentials=new WeakMap();
export function createOperationalCredentials(kind){
 requireOperationalGate(kind,process.env);
 const credentials=buildRuntimeCredentials({kind,mode:process.env.GPT02_PREPARE_CREDENTIAL_MODE,readLocal:(name,max)=>{requireOperationalGate(kind,process.env);return readProtectedCredential(kind,name,max)}});
 trustedCredentials.set(credentials,kind);
 return credentials;
}
export function createOperationalPort(kind,credentials=createOperationalCredentials(kind)){
 requireOperationalGate(kind,process.env);
 if(trustedCredentials.get(credentials)!==kind)deny('CREDENTIAL_SOURCE');
 return async op=>{
  requireOperationalGate(kind,process.env);
  const cfg=validateCredential(kind,await credentials.dsn(),readProtectedCredential(kind,'supabase-ca.pem',8192));
  const {Client}=require('/opt/gpt02-reader-runtime/node_modules/pg');const client=new Client(cfg);
  try{await client.connect();const s=client.connection?.stream;if(s?.encrypted!==true||s.authorized!==true)deny('TLS');return await runScopedTransaction(client,kind,op)}
  finally{await client.end()}
 };
}
