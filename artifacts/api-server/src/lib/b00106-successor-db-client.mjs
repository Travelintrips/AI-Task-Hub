// Successor-only fixed direct TLS writer using the EXISTING DEV app
// credential. No new credential, role or permission is provisioned. Do not
// use the general pool's permissive TLS configuration or any PROD locator.
// The current deployed DEV application role is postgres; its existing
// privilege is not increased. Every successor mutation is separately fenced.
import {createHash,X509Certificate} from 'node:crypto';
import {TLSSocket,checkServerIdentity} from 'node:tls';
import {isB00106SuccessorLifecycleEnabled,isB00106SuccessorLiveEnabled} from './b00106-successor-runtime-gate.mjs';
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co',POOLER='aws-1-ap-southeast-2.pooler.supabase.com';
const ROOT='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa';
const deny=x=>{throw Error('B00106_SUCCESSOR_DB_'+x)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const writers=new WeakSet();
export function inspectExistingSuccessorDevDsn(dsn){
 let u;try{u=new URL(dsn)}catch{deny('EXISTING_DEV_DSN_REQUIRED')}
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.port!=='5432'||u.pathname!=='/postgres'||u.hash||
  !((u.hostname===HOST&&decodeURIComponent(u.username)==='postgres')||
    (u.hostname===POOLER&&decodeURIComponent(u.username)==='postgres.xssrfshdrtdfupgqwfdw'))||
  !u.password||[...u.searchParams.keys()].some(k=>k!=='sslmode')||
  u.searchParams.getAll('sslmode').length>1||
  (u.searchParams.has('sslmode')&&!['require','verify-full'].includes(u.searchParams.get('sslmode'))))
  deny('EXACT_EXISTING_CST_DEV_ENDPOINT_REQUIRED');
 // Return no secret or connection string from inspection.
 return Object.freeze({host:HOST,port:5432,database:'postgres',user:'postgres'});
}
export function requirePinnedSuccessorCa(ca){
 let cert;try{cert=new X509Certificate(ca)}catch{deny('PINNED_CA_REQUIRED')}
 if(typeof ca!=='string'||(ca.match(/-----BEGIN CERTIFICATE-----/g)||[]).length!==1||
  (ca.match(/-----END CERTIFICATE-----/g)||[]).length!==1||sha(cert.raw)!==ROOT||
  !cert.ca||!cert.checkIssued(cert)||!cert.verify(cert.publicKey)||
  Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<=Date.now())deny('PINNED_CA_REQUIRED');
 return ca;
}
function pinnedPeer(peer){
 const seen=new Set();
 for(let depth=0;depth<6&&peer?.raw;depth++){
  const h=sha(peer.raw);if(seen.has(h))return false;
  if(h===ROOT)return depth>=1;
  seen.add(h);if(!peer.issuerCertificate||peer.issuerCertificate===peer)return false;
  peer=peer.issuerCertificate;
 }
 return false;
}
export function requireExactSuccessorTlsTransport(client,role){
 const c=client?.connectionParameters,s=client?.connection?.stream;
 if(!c||c.host!==HOST||c.port!==5432||c.database!=='postgres'||c.user!==role||
  c.ssl?.rejectUnauthorized!==true||c.ssl.servername!==HOST||
  !(s instanceof TLSSocket)||s.encrypted!==true||s.authorized!==true||s.destroyed||
  !['TLSv1.2','TLSv1.3'].includes(s.getProtocol())||!s.getPeerCertificate()?.raw||
  checkServerIdentity(HOST,s.getPeerCertificate())!==undefined||!pinnedPeer(s.getPeerCertificate(true)))
  deny('EXACT_AUTHENTICATED_DEV_TLS_REQUIRED');
 return true;
}
export function requireSuccessorDirectTls(client,role){
 if(!isB00106SuccessorLiveEnabled())deny('DEFAULT_OFF');
 return requireExactSuccessorTlsTransport(client,role);
}
export async function connectSuccessorRuntimeWriter(){
 if(!isB00106SuccessorLifecycleEnabled())deny('WRITER_DEFAULT_OFF');
 const dsn=process.env.SUPABASE_DATABASE_URL_DEV;
 const settings=inspectExistingSuccessorDevDsn(dsn);
 const ca=requirePinnedSuccessorCa(process.env.B00106_DB_CA_PEM);
 const password=decodeURIComponent(new URL(dsn).password);
 if(!password||password.length>4096)deny('EXISTING_CREDENTIAL_REQUIRED');
 const {default:pg}=await import('pg');
 const client=new pg.Client({...settings,password,ssl:{ca,rejectUnauthorized:true,servername:HOST,minVersion:'TLSv1.2'},
  connectionTimeoutMillis:6000,statement_timeout:12000,query_timeout:15000,
  application_name:'b00106-successor-fixed-dev-writer'});
 let idleError=false;client.on('error',()=>{idleError=true;writers.delete(client)});
 try{
  await client.connect();requireSuccessorDirectTls(client,'postgres');
  const q=await client.query("SELECT current_user AS actor,session_user AS login,current_database() AS db,current_setting('server_version_num')::int AS version,coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls");
  const p=q.rows?.[0];
  if(idleError||q.rowCount!==1||p.actor!=='postgres'||p.login!=='postgres'||p.db!=='postgres'||
   p.version<170000||p.version>=180000||p.tls!==true)deny('EXACT_EXISTING_RUNTIME_ROLE_REQUIRED');
  writers.add(client);return client;
 }catch{await client.end().catch(()=>{});deny('AUTHENTICATED_DEV_WRITER_UNAVAILABLE')}
}
export function requireSuccessorRuntimeWriter(client){
 if(!isB00106SuccessorLifecycleEnabled()||!writers.has(client))deny('AUTHENTICATED_RUNTIME_WRITER_REQUIRED');
 requireSuccessorDirectTls(client,'postgres');return true;
}
