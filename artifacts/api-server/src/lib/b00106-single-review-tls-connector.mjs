// CST-DEV B001-06: source-only, default-OFF direct TLS nonce connector.
// No runtime route, password provisioning, Owner consent or dispatch.
// Separate owner decision required for this new scoped pg connector.
import {createHash,X509Certificate} from 'node:crypto';
import {TLSSocket} from 'node:tls';
import {B00106_DEV_SUPABASE_ROOT_CA_DER_SHA256,
 hasB00106PinnedDevPeerChain} from './b00106-v2-event13-tls-client.mjs';
import pg from 'pg';
import {createB00106SingleReviewNoncePort} from './b00106-single-openclaw-review-nonce.mjs';
const deny=code=>{throw Error('B00106_SINGLE_REVIEW_TLS_'+code)};
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const USER='ai_task_b00106_openclaw_review_login_dev';
const fields=['host','port','database','user','password','caPem','caSha256','tlsServerName'];
const exact=o=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===fields.slice().sort().join('|');
export function createB00106SingleReviewTlsNonceConsumer({
 settings,env=process.env,createClient
}={}){
 // Validate the stage before constructing ANY client or reading secrets.
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
    env?.B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true')
  deny('DEV_ONLY_DISABLED');
 if(!exact(settings))deny('EXACT_SETTINGS_REQUIRED');
 const {host,port,database,user,password,caPem,caSha256,tlsServerName}=settings;
 if(host!==HOST||port!==5432||database!=='postgres'||user!==USER||
    tlsServerName!==HOST||typeof password!=='string'||password.length<32||
    password.length>4096||typeof caPem!=='string'||
    !caPem.includes('-----BEGIN CERTIFICATE-----')||
    !caPem.includes('-----END CERTIFICATE-----')||
    !/^[0-9a-f]{64}$/.test(caSha256)||
    createHash('sha256').update(caPem).digest('hex')!==caSha256)
  deny('PINNED_CST_DEV_TLS_SETTINGS_REQUIRED');
 // Hashing caller CA with caller digest is not a trusted pin.
 // Verify against the independent, reviewed Supabase Root 2021 CA fingerprint.
 let cert;
 try{
  if((caPem.match(/-----BEGIN CERTIFICATE-----/g)||[]).length!==1||
     (caPem.match(/-----END CERTIFICATE-----/g)||[]).length!==1)
   deny('SINGLE_TRUSTED_CA_REQUIRED');
  cert=new X509Certificate(caPem);
 }catch{deny('SINGLE_TRUSTED_CA_REQUIRED')}
 if(createHash('sha256').update(cert.raw).digest('hex')!==
       B00106_DEV_SUPABASE_ROOT_CA_DER_SHA256||
    cert.ca!==true||!cert.checkIssued(cert)||!cert.verify(cert.publicKey)||
    !Number.isFinite(Date.parse(cert.validFrom))||
    Date.parse(cert.validFrom)>Date.now()||
    !Number.isFinite(Date.parse(cert.validTo))||Date.parse(cert.validTo)<=Date.now())
  deny('INDEPENDENT_SUPABASE_CA_PIN_REQUIRED');
 if(createClient!==undefined&&process.env.NODE_ENV!=='test')
  deny('TEST_CLIENT_INJECTION_NOT_ALLOWED');
 const factory=createClient??(o=>new pg.Client(o));
 const options={host,port,database,user,password,
  ssl:{ca:caPem,rejectUnauthorized:true,servername:HOST,minVersion:'TLSv1.2'},
  connectionTimeoutMillis:6000,query_timeout:8000,
  application_name:'b00106-single-openclaw-review-dev'};
 const withWriter=async()=>{
  const client=factory(options);
  if(!client||typeof client.connect!=='function'||
     typeof client.query!=='function'||typeof client.end!=='function')
   deny('PG_CLIENT_UNAVAILABLE');
  try{
   await client.connect();
   if(process.env.NODE_ENV!=='test'){
    const stream=client.connection?.stream;
    if(!(stream instanceof TLSSocket)||stream.authorized!==true||
       stream.encrypted!==true||stream.destroyed===true||
       !['TLSv1.2','TLSv1.3'].includes(stream.getProtocol())||
       !hasB00106PinnedDevPeerChain(stream.getPeerCertificate(true)))
     deny('PINNED_CST_DEV_PEER_REQUIRED');
   }
   return client;
  }catch{await client.end().catch(()=>{});deny('AUTHENTICATED_CST_DEV_CONNECT_FAILED')}
 };
 // The inner port validates TLS socket, actual current_user/session_user,
 // FORCE RLS, exact column privileges, and atomic duplicate denial.
 return createB00106SingleReviewNoncePort({withWriter,env});
}
