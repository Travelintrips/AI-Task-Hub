// Fixed CST-DEV TLS client for the separate G3 lane. Merely opening the
// connection is not permission to write: the reservation and lifecycle ports
// must check authenticated root state, consent and transaction locks.
import {isGeneration3RuntimeEnabled} from './b00106-generation3-runtime-gate.mjs';
import {inspectExistingSuccessorDevDsn,requirePinnedSuccessorCa,requireExactSuccessorTlsTransport} from './b00106-successor-db-client.mjs';
const writers=new WeakSet(),deny=x=>{throw Error('B00106_GENERATION3_RUNTIME_DB_'+x)};
export async function connectGeneration3RuntimeWriter(){
 if(arguments.length!==0||!isGeneration3RuntimeEnabled())deny('DEFAULT_OFF');
 const dsn=process.env.SUPABASE_DATABASE_URL_DEV,settings=inspectExistingSuccessorDevDsn(dsn);
 const ca=requirePinnedSuccessorCa(process.env.B00106_DB_CA_PEM);
 const password=decodeURIComponent(new URL(dsn).password);
 if(!password||password.length>4096)deny('CREDENTIAL');
 const {default:pg}=await import('pg');
 const c=new pg.Client({...settings,password,ssl:{ca,rejectUnauthorized:true,servername:settings.host,minVersion:'TLSv1.2'},
  connectionTimeoutMillis:6000,statement_timeout:12000,query_timeout:15000,application_name:'b00106-generation3-fixed-dev-writer'});
 let failed=false;c.on('error',()=>{failed=true;writers.delete(c)});
 try{
  await c.connect();requireExactSuccessorTlsTransport(c,'postgres');
  const q=await c.query("SELECT current_user AS actor,session_user AS login,current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT system_identifier::text FROM pg_control_system()) AS cluster,coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls");
  const p=q.rows?.[0];
  if(failed||!isGeneration3RuntimeEnabled()||q.rowCount!==1||p.actor!=='postgres'||p.login!=='postgres'||p.db!=='postgres'||
   p.version<170000||p.version>=180000||p.cluster!=='7637214177080662943'||p.tls!==true)deny('EXACT_DEV_CLUSTER');
  writers.add(c);return c;
 }catch{await c.end().catch(()=>{});deny('AUTHENTICATED_DEV_WRITER_UNAVAILABLE')}
}
export function requireGeneration3RuntimeWriter(c){
 if(!isGeneration3RuntimeEnabled()||!writers.has(c))deny('AUTHENTICATED_WRITER_REQUIRED');
 requireExactSuccessorTlsTransport(c,'postgres');return true;
}
