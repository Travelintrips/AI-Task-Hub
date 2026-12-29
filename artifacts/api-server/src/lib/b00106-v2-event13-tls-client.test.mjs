import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,X509Certificate} from 'node:crypto';
import {rootCertificates} from 'node:tls';
import {readFileSync} from 'node:fs';
import {connectB00106V2Event13Writer as connect,
 hasB00106PinnedDevPeerChain as checkPeerChain} from './b00106-v2-event13-tls-client.mjs';
import {B00106_EVENT13_WRITER_PRINCIPAL_SQL as PRINCIPAL_SQL,
 B00106_EVENT13_RLS_POLICY_SHA256 as POLICY_SHA}
 from './b00106-v2-event13-writer-principal.mjs';
process.env.NODE_ENV='test';
process.env.APP_ENV='development';
const ca=readFileSync(new URL('./b00106-v2-event13-ca.fixture.pem',import.meta.url),'utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const canonical="((job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (event_id = 'b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (kind = 'B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED'::text) AND (sender = 'cst-dev-independent-source-verifier'::text) AND (jsonb_typeof(payload) = 'object'::text) AND ((payload ->> 'scope'::text) = 'CST-DEV-B00106-POSTNATIVE-V2'::text) AND (jsonb_typeof((payload -> 'authProof'::text)) = 'object'::text) AND ((payload #>> '{authProof,version}'::text[]) = '1'::text) AND (COALESCE((payload #>> '{authProof,signature}'::text[]), ''::text) ~ '^[A-Za-z0-9_-]{86}$'::text))";
if(sha(canonical)!==POLICY_SHA)throw Error('TEST_CANONICAL_PG17_POLICY_DRIFT');
const rogueCa=rootCertificates.find(pem=>{
 try{return new X509Certificate(pem).ca &&
  createHash('sha256').update(new X509Certificate(pem).raw).digest('hex')!==
  '807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa'}
 catch{return false}
});
if(!rogueCa)throw Error('ROGUE_VALID_CA_FIXTURE_MISSING');
const settings=()=>({
 host:'db.xssrfshdrtdfupgqwfdw.supabase.co',port:5432,database:'postgres',
 user:'ai_task_b00106_v2_custodian_event_writer_dev',
 password:'only_synthetic_password_not_provisioned_123456',
 caPem:ca,caSha256:sha(ca),tlsServerName:'db.xssrfshdrtdfupgqwfdw.supabase.co'
});
const row=()=>({
 current_role:settings().user,login_role:settings().user,transaction_read_only:'off',
 ssl_active:true,rolcanlogin:true,events_rls_enabled:true,events_force_rls:true,
 schema_bridge_usage:true,
 event13_actual_with_check:canonical,applicable_insert_policy_count:1,
 password_not_expired:true,rolconnlimit:1,rolsuper:false,rolbypassrls:false,
 rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolinherit:false,
 has_role_membership:false,schema_bridge_create:false,schema_public_create:false,
 role_owns_event_table:false,events_table_select:false,events_table_insert:false,
 events_table_update:false,events_table_delete:false,events_table_truncate:false,
 events_table_references:false,events_table_trigger:false,
 events_any_column_select:false,events_any_column_update:false,
 events_any_column_references:false,
 actual_insert_columns:['event_id','job_id','kind','payload','sender']
});
const mock=(opts={})=>{
 const state={connected:0,ended:0,queries:[],options:null};
 const factory=options=>{
  state.options=options;
  return {
   connect:async()=>{state.connected++;if(opts.failConnect)throw Error('SYNTHETIC_CONNECT_FAIL')},
   query:async q=>{
    state.queries.push(q);if(opts.failQuery)throw Error('SYNTHETIC_QUERY_FAIL');
    return {rowCount:1,rows:[opts.row||row()]};
   },
   end:async()=>{state.ended++}
  };
 };
 return {factory,state};
};
test('exact synthetic direct-TLS client and principal check, without event13 DML',async()=>{
 const x=mock();
 const conn=await connect({settings:settings(),createClient:x.factory});
 assert.ok(conn);assert.equal(x.state.connected,1);assert.equal(x.state.ended,0);
 assert.deepEqual(x.state.queries,[PRINCIPAL_SQL]);
 assert.equal(x.state.options.ssl.rejectUnauthorized,true);
 assert.equal(x.state.options.ssl.servername,settings().host);
 assert.equal(x.state.options.ssl.minVersion,'TLSv1.2');
 assert.equal(x.state.options.application_name,'b00106-v2-custodian-event13-writer-dev');
 await conn.end();assert.equal(x.state.ended,1);
});
test('wrong NOLOGIN, TLS, RLS, policy, membership, impersonation fail closed and cleanup',async()=>{
 for(const change of [
  {rolcanlogin:false},{password_not_expired:false},{ssl_active:false},
  {events_force_rls:false},{events_force_rls:null},{events_force_rls:undefined},
  {event13_actual_with_check:'true'},{applicable_insert_policy_count:2},
  {login_role:'postgres'},{role_owns_event_table:true},{has_role_membership:true}
 ]){
  const x=mock({row:{...row(),...change}});
  await assert.rejects(connect({settings:settings(),createClient:x.factory}),
   /AUTHENTICATED_V2_EVENT13_WRITER_NOT_READY/);
  assert.equal(x.state.ended,1);
  assert.deepEqual(x.state.queries,[PRINCIPAL_SQL]);
 }
});
test('wrong project, role, TLS server name, CA and settings rejected before connect',async()=>{
 for(const change of [
  {host:'db.different.supabase.co'},{port:6543},{database:'template1'},
  {user:'postgres'},{user:'ai_task_b00106_observer_dev'},
  {password:'short'},{tlsServerName:'wrong.example.com'},{caPem:'invalid'},
  {caSha256:'0'.repeat(64)}
 ]){
  const x=mock();
  await assert.rejects(connect({settings:{...settings(),...change},createClient:x.factory}),
   /EXACT_DEV_WRITER_TLS_PIN_REQUIRED/);
  assert.equal(x.state.connected,0);
 }
 for(const v of [null,{},[],{...settings(),unauthorized:'yes'}]){
  await assert.rejects(connect({settings:v,createClient:mock().factory}),
   /EXACT_CREDENTIAL_SETTINGS_REQUIRED/);
 }
});
test('valid arbitrary alternate root CA with matching caller hash is refused before connect',async()=>{
 const x=mock();
 await assert.rejects(connect({settings:{...settings(),caPem:rogueCa,caSha256:sha(rogueCa)},createClient:x.factory}),
  /INDEPENDENT_SUPABASE_ROOT_CA_PIN_REQUIRED/);
 assert.equal(x.state.connected,0);
});
test('root-pinned peer chain helper rejects truncated, cyclic, unrelated and leaf-only chains',()=>{
 // This helper pins the peer root. Real cryptographic chain/hostname validation
 // is separately mandatory via TLS rejectUnauthorized and socket.authorized.
 const root={raw:new X509Certificate(ca).raw};root.issuerCertificate=root;
 const mid={raw:Buffer.from('synthetic-intermediate'),issuerCertificate:root};
 const leaf={raw:Buffer.from('synthetic-leaf'),issuerCertificate:mid};
 assert.equal(checkPeerChain(leaf),true);
 assert.equal(checkPeerChain(root),false);
 assert.equal(checkPeerChain({raw:Buffer.from('synthetic-leaf')}),false);
 assert.equal(checkPeerChain({raw:Buffer.from('synthetic-leaf'),issuerCertificate:{raw:Buffer.from('rogue-root')}}),false);
 const cycle={raw:Buffer.from('synthetic-cycle')};cycle.issuerCertificate=cycle;
 assert.equal(checkPeerChain(cycle),false);
 const source=readFileSync(new URL('./b00106-v2-event13-tls-client.mjs',import.meta.url),'utf8');
 assert.match(source,/socket\.authorized!==true/);
 assert.match(source,/hasB00106PinnedDevPeerChain\(socket\.getPeerCertificate\(true\)\)/);
});
test('client connect and principal SQL errors safely close connection',async()=>{
 for(const opts of [{failConnect:true},{failQuery:true}]){
  const x=mock(opts);
  await assert.rejects(connect({settings:settings(),createClient:x.factory}),
   /AUTHENTICATED_V2_EVENT13_WRITER_NOT_READY/);
  assert.equal(x.state.ended,1);
 }
});
test('default OFF/PROD rejects transport and forbids injected clients',async()=>{
 const prev={NODE_ENV:process.env.NODE_ENV,APP_ENV:process.env.APP_ENV,
   flag:process.env.B00106_EVENT13_WRITER_CONNECT_ENABLED};
 try{
  process.env.NODE_ENV='production';process.env.APP_ENV='development';
  delete process.env.B00106_EVENT13_WRITER_CONNECT_ENABLED;
  await assert.rejects(connect({settings:settings(),createClient:mock().factory}),
   /INERT_DEFAULT_OFF/);
  process.env.B00106_EVENT13_WRITER_CONNECT_ENABLED='true';
  await assert.rejects(connect({settings:settings(),createClient:mock().factory}),
   /SYNTHETIC_CLIENT_INJECTION_DENIED/);
  process.env.APP_ENV='production';
  await assert.rejects(connect({settings:settings(),createClient:mock().factory}),
   /INERT_DEFAULT_OFF/);
 }finally{
  for(const [key,value] of [
   ['NODE_ENV',prev.NODE_ENV],['APP_ENV',prev.APP_ENV],
   ['B00106_EVENT13_WRITER_CONNECT_ENABLED',prev.flag]]){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 }
});
