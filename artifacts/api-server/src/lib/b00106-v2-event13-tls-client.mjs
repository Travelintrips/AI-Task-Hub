// CST-DEV B001-06: default-OFF transport for an independently authenticated,
// short-lived, direct-TLS event13 writer. No signing, event writes, Owner consent,
// Worker, lease, ACK, env fallback, or PROD URL. Do not import into live routes
// until separately reviewed Windows-signature + DB readback gates are connected.
import pg from 'pg';
import {TLSSocket} from 'node:tls';
import {createHash,X509Certificate} from 'node:crypto';
import {
 B00106_EVENT13_WRITER_ROLE,requireB00106Event13DedicatedWriterPrincipal
} from './b00106-v2-event13-writer-principal.mjs';

const deny=code=>{throw Error('B00106_EVENT13_TLS_CLIENT_'+code)};
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
// Independently pinned Supabase Root 2021 CA, verified against the real
// CST-DEV direct PostgreSQL TLS chain. A caller-provided matching CA hash
// alone is self-consistent, NOT a trust anchor.
export const B00106_DEV_SUPABASE_ROOT_CA_DER_SHA256=
 '807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa';
const KEYS=['host','port','database','user','password','caPem','caSha256','tlsServerName'];
const sha256=x=>createHash('sha256').update(x,'utf8').digest('hex');

// TLS already authenticates every certificate signature and checks the exact
// server name. As a second, independently pinned check, the real peer's
// chain must terminate at Supabase Root 2021 CA (not just an arbitrary CA
// supplied together with a self-consistent caller SHA256).
export function hasB00106PinnedDevPeerChain(peer){
 const visited=new Set();
 for(let depth=0;depth<6&&peer?.raw;depth++){
  const digest=sha256(peer.raw);
  if(visited.has(digest))return false;
  visited.add(digest);
  if(digest===B00106_DEV_SUPABASE_ROOT_CA_DER_SHA256)return depth>=1;
  if(!peer.issuerCertificate||peer.issuerCertificate===peer)return false;
  peer=peer.issuerCertificate;
 }
 return false;
}

/** Returns a ready client only. Caller must independently verify genuine
 * custodian signing bytes and authenticated OS principal and must close it.
 * This module deliberately executes NO event13 insert or transaction commit.
 */
export async function connectB00106V2Event13Writer({settings,createClient}={}){
 const inTest=process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 if(!inTest&&(
   process.env.APP_ENV!=='development'||
   process.env.B00106_EVENT13_WRITER_CONNECT_ENABLED!=='true'))
   deny('INERT_DEFAULT_OFF');
 if(!settings||typeof settings!=='object'||Array.isArray(settings)||
   Object.keys(settings).sort().join('|')!==KEYS.slice().sort().join('|'))
   deny('EXACT_CREDENTIAL_SETTINGS_REQUIRED');
 const {host,port,database,user,password,caPem,caSha256,tlsServerName}=settings;
 if(host!==HOST||port!==5432||database!=='postgres'||
   user!==B00106_EVENT13_WRITER_ROLE||tlsServerName!==HOST||
   typeof password!=='string'||password.length<24||password.length>4096||
   typeof caPem!=='string'||!caPem.startsWith('-----BEGIN CERTIFICATE-----')||
   !caPem.includes('-----END CERTIFICATE-----')||
   typeof caSha256!=='string'||!/^[a-f0-9]{64}$/.test(caSha256)||
   sha256(caPem)!==caSha256)
   deny('EXACT_DEV_WRITER_TLS_PIN_REQUIRED');
 let cert;
 try{
  if((caPem.match(/-----BEGIN CERTIFICATE-----/g)||[]).length!==1||
     (caPem.match(/-----END CERTIFICATE-----/g)||[]).length!==1)
     deny('SINGLE_PINNED_SUPABASE_ROOT_CA_REQUIRED');
  cert=new X509Certificate(caPem);
 }catch{deny('SINGLE_PINNED_SUPABASE_ROOT_CA_REQUIRED')}
 if(sha256(cert.raw)!==B00106_DEV_SUPABASE_ROOT_CA_DER_SHA256||
    cert.ca!==true||!cert.checkIssued(cert)||!cert.verify(cert.publicKey)||
    !Number.isFinite(Date.parse(cert.validFrom))||
    Date.parse(cert.validFrom)>Date.now()||
    !Number.isFinite(Date.parse(cert.validTo))||Date.parse(cert.validTo)<=Date.now())
   deny('INDEPENDENT_SUPABASE_ROOT_CA_PIN_REQUIRED');
 if(createClient!==undefined&&!inTest)deny('SYNTHETIC_CLIENT_INJECTION_DENIED');
 const factory=createClient??(options=>new pg.Client(options));
 const client=factory({
   host,port,database,user,password,
   ssl:{ca:caPem,rejectUnauthorized:true,servername:HOST,minVersion:'TLSv1.2'},
   connectionTimeoutMillis:5000,statement_timeout:6000,
   query_timeout:6000,
   application_name:'b00106-v2-custodian-event13-writer-dev'
 });
 if(!client||typeof client.connect!=='function'||
   typeof client.query!=='function'||typeof client.end!=='function')
   deny('PG_CLIENT_INTERFACE_REQUIRED');
 try{
  await client.connect();
  if(!inTest){
   const socket=client.connection?.stream;
   if(!(socket instanceof TLSSocket)||socket.encrypted!==true||
     socket.authorized!==true||socket.destroyed===true||
     !['TLSv1.2','TLSv1.3'].includes(socket.getProtocol())||
     !socket.getPeerCertificate()?.raw||
     !hasB00106PinnedDevPeerChain(socket.getPeerCertificate(true)))
     deny('VERIFIED_TLS_SOCKET_REQUIRED');
  }
  const principal=await requireB00106Event13DedicatedWriterPrincipal(client);
  if(principal.releaseDecision!=='NO_GO_LIVE_CUSTODY_AND_POSTCOMMIT_READBACK_REQUIRED'||
    principal.grantsClaim!==false||principal.event13Inserted!==false)
    deny('DB_PRINCIPAL_GUARD_UNEXPECTED');
  return client;
 }catch{
  await client.end().catch(()=>{});
  deny('AUTHENTICATED_V2_EVENT13_WRITER_NOT_READY');
 }
}
