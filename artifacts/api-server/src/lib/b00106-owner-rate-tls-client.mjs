// CST-DEV B001-06: dedicated, TLS-pinned rate writer connector.
// No role fallback, no SET ROLE, no administrative connection.
import pg from 'pg';
import {createHash} from 'node:crypto';
import {inspectB00106RateWriterConnection} from './b00106-owner-otp-rate-readiness.mjs';
const deny=x=>{throw Error('B00106_RATE_TLS_'+x)};
const role='ai_task_b00106_owner_rate_dev';
const project='xssrfshdrtdfupgqwfdw';
const keys=['host','port','database','user','password','caPem','tlsServerName','caSha256'];
export async function connectB00106RateWriter({settings,createClient}={}){
 if(!settings||typeof settings!=='object'||Array.isArray(settings)||
  Object.keys(settings).sort().join('|')!==keys.slice().sort().join('|'))
  deny('EXACT_SETTINGS_REQUIRED');
 const {host,port,database,user,password,caPem,tlsServerName,caSha256}=settings;
 const direct=host==='db.'+project+'.supabase.co'&&port===5432&&user===role;
 const pool=typeof host==='string'&&host.endsWith('.pooler.supabase.com')&&
  port===5432&&user===role+'.'+project;
 if((!direct&&!pool)||database!=='postgres'||tlsServerName!==host||
  typeof password!=='string'||password.length<16||password.length>4096||
  typeof caPem!=='string'||!caPem.includes('-----BEGIN CERTIFICATE-----')||
  !caPem.includes('-----END CERTIFICATE-----')||
  !/^[a-f0-9]{64}$/.test(caSha256)||
  createHash('sha256').update(caPem).digest('hex')!==caSha256)
  deny('PINNED_DEV_TLS_AND_RATE_ROLE_REQUIRED');
 if(createClient!==undefined&&process.env.NODE_ENV!=='test')
  deny('TEST_CLIENT_INJECTION_FORBIDDEN');
 const factory=createClient??(options=>new pg.Client(options));
 const client=factory({host,port,database,user,password,ssl:{
  ca:caPem,rejectUnauthorized:true,servername:tlsServerName,minVersion:'TLSv1.2'
 },connectionTimeoutMillis:6000,statement_timeout:8000,
 application_name:'b00106-owner-rate-dev'});
 if(!client||typeof client.connect!=='function'||
  typeof client.query!=='function'||typeof client.end!=='function')
  deny('DEDICATED_CLIENT_REQUIRED');
 try{
  await client.connect();
  const proof=await inspectB00106RateWriterConnection({client});
  if(proof.eligibleForRateWrite!==true)
   deny('AUTHENTICATED_RATE_WRITER_NOT_READY');
  return client;
 }catch{
  await client.end().catch(()=>{});
  deny('RATE_WRITER_CONNECT_REJECTED');
 }
}
