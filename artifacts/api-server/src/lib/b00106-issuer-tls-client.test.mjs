import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {connectB00106DirectIssuer as connect} from './b00106-issuer-tls-client.mjs';
import {B00106_ISSUER_READINESS_SQL} from './b00106-issuer-direct-readiness.mjs';
process.env.NODE_ENV='test';
const caPem='-----BEGIN CERTIFICATE-----\nSYNTHETIC-CA-FOR-CONTRACT-TESTS\n-----END CERTIFICATE-----\n';
const settings=()=>({host:'127.0.0.1',port:55464,database:'postgres',
 user:'ai_task_b00106_v2_owner_issuer_dev',password:'synthetic-only-secret',
 tlsServerName:'localhost',caPem,caSha256:createHash('sha256').update(caPem).digest('hex')});
const ready=()=>({actor:'ai_task_b00106_v2_owner_issuer_dev',
 login:'ai_task_b00106_v2_owner_issuer_dev',can_login:true,
 unprivileged:true,tls_active:true,tls_version:'TLSv1.3',
 rls_enabled:true,force_rls:true,can_insert:true,can_select:false,
 can_update:false,can_delete:false,insert_policy_count:1});
const factory=(spy,overrides={})=>opts=>{
 spy.opts=opts;return {__b00106TestTlsProof:{mode:opts.host.endsWith('.pooler.supabase.com')?'SUPAVISOR_SESSION':'DIRECT',clientTlsAuthenticated:true},connect:async()=>{spy.connected=true},
  query:async(sql)=>{assert.equal(sql,B00106_ISSUER_READINESS_SQL);
    return {rowCount:1,rows:[{...ready(),...overrides}]}},
  end:async()=>{spy.closed=true}};
};
test('explicit CA pin and fixed direct issuer grant a session only after readiness',async()=>{
 const spy={};const client=await connect({settings:settings(),createClient:factory(spy)});
 assert.equal(spy.connected,true);assert.equal(spy.closed,undefined);
 assert.equal(spy.opts.ssl.rejectUnauthorized,true);
 assert.equal(spy.opts.ssl.servername,'localhost');
 assert.equal(spy.opts.ssl.minVersion,'TLSv1.2');
 assert.equal(spy.opts.user,'ai_task_b00106_v2_owner_issuer_dev');
 assert.equal(spy.opts.connectionTimeoutMillis,6000);
 await client.end();assert.equal(spy.closed,true);
});
test('reject missing CA pin, wrong issuer, broad DB, implicit defaults before connection',async()=>{
 for(const changed of [{caSha256:'0'.repeat(64)},{caPem:'wrong'},
  {user:'postgres'},{user:'engineering_owner_otp_dev_login'},
  {database:'template1'},{password:''},{host:'postgres://evil'},
  {tlsServerName:''},{port:0},{password:'x'.repeat(5000)}]){
   let called=false;
   await assert.rejects(connect({settings:{...settings(),...changed},
     createClient:()=>{called=true}}),/DIRECT_TLS_PIN_OR_ISSUER_CONFIG_INVALID|ISSUER_ENDPOINT_NOT_ALLOWED/);
   assert.equal(called,false);
 }
 await assert.rejects(connect({settings:{...settings(),ssl:{rejectUnauthorized:false}}}),
  /EXACT_SERVER_SETTINGS_REQUIRED/);
});
test('wrong role login, no TLS, bypass RLS and broad privilege close connection',async()=>{
 for(const changed of [{login:'postgres'},{can_login:false},{tls_active:false},
  {unprivileged:false},{can_select:true},{can_insert:false},
  {force_rls:false},{insert_policy_count:0}]){
  const spy={};await assert.rejects(connect({
    settings:settings(),createClient:factory(spy,changed)}),
   /DIRECT_AUTHENTICATED_CONNECTION_REJECTED/);
  assert.equal(spy.closed,true);
 }
});
test('connection failure closes client, no token or approval minted',async()=>{
 let closed=false;
 await assert.rejects(connect({settings:settings(),
  createClient:()=>({connect:async()=>{throw Error('TLS refused')},
  query:async()=>{},end:async()=>{closed=true}})}),
 /DIRECT_AUTHENTICATED_CONNECTION_REJECTED/);
 assert.equal(closed,true);
});
test('client substitution is never permitted outside tests',async()=>{
 const old=process.env.NODE_ENV;process.env.NODE_ENV='development';
 try{await assert.rejects(connect({settings:settings(),createClient:()=>{}}),
   /TEST_CLIENT_INJECTION_NOT_ALLOWED/)}
 finally{process.env.NODE_ENV=old}
});

test('session pooler login uses project suffix, validated hostname and backend SSL separation',async()=>{
 const host='aws-0-ap-southeast-1.pooler.supabase.com';
 const cfg={...settings(),host,port:5432,tlsServerName:host,
  user:'ai_task_b00106_v2_owner_issuer_dev.xssrfshdrtdfupgqwfdw'};
 const spy={};
 const client=await connect({settings:cfg,createClient:factory(spy,{
  tls_active:false,tls_version:null
 })});
 assert.equal(spy.opts.user,cfg.user);
 assert.equal(spy.opts.ssl.servername,host);
 assert.equal(spy.opts.ssl.rejectUnauthorized,true);
 assert.equal(spy.closed,undefined);
 await client.end();
 assert.equal(spy.closed,true);
});
test('pooler denies wrong project, transaction port or hostname substitution',async()=>{
 const host='aws-0-ap-southeast-1.pooler.supabase.com';
 const valid={...settings(),host,port:5432,tlsServerName:host,
  user:'ai_task_b00106_v2_owner_issuer_dev.xssrfshdrtdfupgqwfdw'};
 for(const update of [
  {port:6543},{user:'postgres.xssrfshdrtdfupgqwfdw'},
  {user:'ai_task_b00106_v2_owner_issuer_dev.attacker'},
  {tlsServerName:'other.pooler.supabase.com'}]){
  let used=false;
  await assert.rejects(connect({settings:{...valid,...update},
   createClient:()=>{used=true}}),
   /ISSUER_ENDPOINT_NOT_ALLOWED|TLS_SERVER_NAME_MUST_MATCH_HOST/);
  assert.equal(used,false);
 }
});
