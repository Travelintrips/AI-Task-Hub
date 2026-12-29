// CST-DEV B001-06: one independent approval/OTP-attempt reader.
// Never use issuer, rate writer, admin or service-role credentials.
import pg from 'pg';
import {TLSSocket} from 'node:tls';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const fail=x=>{throw Error('B00106_APPROVAL_READER_TLS_'+x)};
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const ROLE='ai_task_b00106_owner_approval_reader_dev';
const KEYS=['host','port','database','user','password','caPem','tlsServerName','caSha256'];
// Keep the existing one-session role. FIFO admission is local to this
// server process; the DB remains the authority across processes.
let occupied=false;
const waiting=[];
function release(){
 const next=waiting.shift();
 if(next){clearTimeout(next.timer);next.resolve(release);}else occupied=false;
}
function acquire(){
 if(!occupied){occupied=true;return Promise.resolve(release);}
 if(waiting.length>=4)return Promise.reject(Error('B00106_APPROVAL_READER_TLS_BUSY'));
 return new Promise((resolve,reject)=>{
  const entry={resolve,timer:setTimeout(()=>{
   const i=waiting.indexOf(entry);if(i>=0)waiting.splice(i,1);
   reject(Error('B00106_APPROVAL_READER_TLS_BUSY'));
  },10000)};
  waiting.push(entry);
 });
}
export async function connectB00106ApprovalReader({settings,createClient}={}){
 if(!settings||typeof settings!=='object'||Array.isArray(settings)||
  Object.keys(settings).sort().join('|')!==KEYS.slice().sort().join('|'))
  fail('EXACT_SETTINGS_REQUIRED');
 const {host,port,database,user,password,caPem,tlsServerName,caSha256}=settings;
 if(host!==HOST||port!==5432||database!=='postgres'||user!==ROLE||
   tlsServerName!==host||typeof password!=='string'||password.length<16||
   password.length>4096||typeof caPem!=='string'||
   !caPem.includes('-----BEGIN CERTIFICATE-----')||
   !caPem.includes('-----END CERTIFICATE-----')||
   typeof caSha256!=='string'||!/^[a-f0-9]{64}$/.test(caSha256)||
   createHash('sha256').update(caPem).digest('hex')!==caSha256)
  fail('PINNED_DEV_READ_ONLY_ROLE_REQUIRED');
 if(createClient!==undefined&&process.env.NODE_ENV!=='test')
  fail('TEST_CLIENT_INJECTION_DENIED');
 const factory=createClient??(options=>new pg.Client(options));
 const unlock=await acquire();
 try{
  for(let attempt=0;attempt<3;attempt++){
   const client=factory({host,port,database,user,password,
    ssl:{ca:caPem,rejectUnauthorized:true,servername:host,minVersion:'TLSv1.2'},
    connectionTimeoutMillis:6000,statement_timeout:8000,
    application_name:'b00106-owner-approval-reader-dev'});
   if(!client||typeof client.connect!=='function'||
    typeof client.query!=='function'||typeof client.end!=='function')
    fail('READ_ONLY_CLIENT_REQUIRED');
   try{
    await client.connect();
    if(process.env.NODE_ENV!=='test'){
     const stream=client.connection?.stream;
     if(!(stream instanceof TLSSocket)||stream.encrypted!==true||
      stream.authorized!==true||stream.destroyed===true||
      !['TLSv1.2','TLSv1.3'].includes(stream.getProtocol())||
      !stream.getPeerCertificate()?.raw)fail('VERIFIED_TLS_SOCKET_REQUIRED');
    }
    const end=client.end.bind(client);let closing;
    client.end=()=>closing??=(async()=>{try{return await end()}finally{unlock()}})();
    return client;
   }catch(e){
    await client.end().catch(()=>{});
    // A denied connection has not executed a statement. No mutation retry.
    if(e?.code==='53300'&&attempt<2){await delay(150*(2**attempt));continue;}
    fail(e?.code==='53300'?'BUSY':'AUTHENTICATED_READER_CONNECT_REJECTED');
   }
  }
 }catch(e){unlock();throw e}
}
