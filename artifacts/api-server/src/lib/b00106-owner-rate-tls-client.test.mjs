import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {connectB00106RateWriter as connect} from './b00106-owner-rate-tls-client.mjs';
import {B00106_RATE_READINESS_SQL} from './b00106-owner-otp-rate-readiness.mjs';
process.env.NODE_ENV='test';
const caPem='-----BEGIN CERTIFICATE-----\nZmFrZS10ZXN0LWNh\n-----END CERTIFICATE-----';
const settings={host:'db.xssrfshdrtdfupgqwfdw.supabase.co',port:5432,
 database:'postgres',user:'ai_task_b00106_owner_rate_dev',
 password:'synthetic-isolated-password',tlsServerName:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 caPem,caSha256:createHash('sha256').update(caPem).digest('hex')};
const proof=()=>({
 actor:settings.user,login:settings.user,can_login:true,unprivileged:true,
 tls_active:true,tls_version:'TLSv1.3',rls_enabled:true,force_rls:true,
 broad_insert:false,broad_select:false,broad_update:false,
 can_delete:false,can_truncate:false,can_trigger:false,can_create:false,
 insert_owner:true,insert_phase:true,insert_bucket:true,insert_counter:true,
 read_counter:true,update_counter:true,update_owner:false,update_phase:false,
 update_bucket:false,read_owner:true,read_phase:true,read_bucket:true,
 insert_policies:1,select_policies:1,update_policies:1,unexpected_policies:0
});
test('pinned isolated rate client opens only after verified role TLS/RLS',async()=>{
 let ended=0,connected=0,config;
 const client=await connect({settings,createClient:o=>{
  config=o;return {
   __b00106RateTestTlsProof:{mode:'DIRECT',clientTlsAuthenticated:true},
   connect:async()=>{connected++},
   query:async sql=>{assert.equal(sql,B00106_RATE_READINESS_SQL);
    return {rowCount:1,rows:[proof()]}},
   end:async()=>{ended++}
  }}});
 assert.equal(connected,1);assert.equal(ended,0);
 assert.equal(config.ssl.rejectUnauthorized,true);
 assert.equal(config.ssl.ca,caPem);
 assert.equal(config.user,settings.user);
 await client.end();assert.equal(ended,1);
});
test('wrong role, Supabase PROD, missing CA and NOLOGIN always fail',async()=>{
 for(const patch of [{user:'postgres'},{host:'db.other.supabase.co'},
   {tlsServerName:'evil.invalid'},{caSha256:'a'.repeat(64)}]){
  await assert.rejects(connect({settings:{...settings,...patch},createClient:()=>{throw Error('must not execute')}}));
 }
 let closed=0;
 await assert.rejects(connect({settings,createClient:()=>({
  __b00106RateTestTlsProof:{mode:'DIRECT',clientTlsAuthenticated:true},
  connect:async()=>{},query:async()=>({rowCount:1,rows:[{...proof(),can_login:false}]}),
  end:async()=>{closed++}
 })}),/RATE_WRITER_CONNECT_REJECTED/);
 assert.equal(closed,1);
});
