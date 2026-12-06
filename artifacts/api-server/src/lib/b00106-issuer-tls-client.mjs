// CST-DEV B001-06: dedicated direct PostgreSQL TLS issuer client.
// No env fallback, no Supabase service-role URL, no administrative login,
// no password in repo and no changes to live role permissions.
// Called only after protected runtime provisioning, not from browser.
import pg from 'pg';
import {createHash} from 'node:crypto';
import {inspectB00106IssuerDirectConnection} from './b00106-issuer-direct-readiness.mjs';
import {classifyB00106IssuerEndpoint} from './b00106-issuer-pooler-transport.mjs';
const deny=x=>{throw Error('B00106_ISSUER_TLS_CLIENT_'+x)};
const ROLE='ai_task_b00106_v2_owner_issuer_dev';
const keys=['host','port','database','user','password','caPem','tlsServerName','caSha256'];
const sha=x=>createHash('sha256').update(x).digest('hex');
export async function connectB00106DirectIssuer({
 settings,createClient
}={}){
 if(!settings||typeof settings!=='object'||Array.isArray(settings)||
  Object.keys(settings).sort().join('|')!==keys.slice().sort().join('|'))
  deny('EXACT_SERVER_SETTINGS_REQUIRED');
 const {host,port,database,user,password,caPem,tlsServerName,caSha256}=settings;
 if(typeof host!=='string'||host.length<3||host.length>253||
   /[^A-Za-z0-9.:-]/.test(host)||host.includes('://')||
   typeof tlsServerName!=='string'||tlsServerName.length<3||
   tlsServerName.length>253||/[^A-Za-z0-9.:-]/.test(tlsServerName)||
   !Number.isInteger(port)||port<1||port>65535||
   database!=='postgres'||
   typeof password!=='string'||password.length<16||
   password.length>4096||typeof caPem!=='string'||
   !caPem.includes('-----BEGIN CERTIFICATE-----')||
   !caPem.includes('-----END CERTIFICATE-----')||
   typeof caSha256!=='string'||!/^[a-f0-9]{64}$/.test(caSha256)||
   sha(caPem)!==caSha256)
  deny('DIRECT_TLS_PIN_OR_ISSUER_CONFIG_INVALID');
 let endpoint;
 try{endpoint=classifyB00106IssuerEndpoint({host,port,user})}
 catch{deny('ISSUER_ENDPOINT_NOT_ALLOWED')}
 if(host!=='127.0.0.1'&&host!=='localhost'&&tlsServerName!==host)
  deny('TLS_SERVER_NAME_MUST_MATCH_HOST')
 if(createClient!==undefined&&process.env.NODE_ENV!=='test')
  deny('TEST_CLIENT_INJECTION_NOT_ALLOWED');
 const factory=createClient??(o=>new pg.Client(o));
 const options={host,port,database,user,password,ssl:{
   ca:caPem,rejectUnauthorized:true,servername:tlsServerName,
   minVersion:'TLSv1.2'
  },connectionTimeoutMillis:6000,statement_timeout:8000,
  application_name:'b00106-owner-issuer-dev'};
 const client=factory(options);
 if(!client||typeof client.connect!=='function'||typeof client.query!=='function'||
   typeof client.end!=='function')
  deny('POSTGRES_CLIENT_UNAVAILABLE');
 try{
  await client.connect();
  const readiness=await inspectB00106IssuerDirectConnection({client});
  if(!readiness.eligibleForSeparateAuthenticatedWriter)
   deny('REAL_ISSUER_NOT_READY');
  return client; // Caller must end after query. This grants NO Owner consent.
 }catch{
  await client.end().catch(()=>{});
  deny('DIRECT_AUTHENTICATED_CONNECTION_REJECTED');
 }
}
