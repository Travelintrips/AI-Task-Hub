import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {connectB00106ApprovalWriter as connect} from './b00106-owner-approval-writer-tls-client.mjs';
process.env.NODE_ENV='test';
const caPem='-----BEGIN CERTIFICATE-----\nZmFrZS1sb2NhbC13cml0ZXItY2E=\n-----END CERTIFICATE-----';
const settings=()=>({host:'db.xssrfshdrtdfupgqwfdw.supabase.co',port:5432,
 database:'postgres',user:'ai_task_b00106_owner_approval_writer_dev',
 password:'disposable-only-writer-secret',
 tlsServerName:'db.xssrfshdrtdfupgqwfdw.supabase.co',caPem,
 caSha256:createHash('sha256').update(caPem).digest('hex')});
test('writer strictly rejects PROD, issuer, reader, broken CA and host mismatches',async()=>{
 for(const change of [{host:'db.other.supabase.co'},{user:'postgres'},
  {user:'ai_task_b00106_owner_approval_reader_dev'},
  {user:'ai_task_b00106_v2_owner_issuer_dev'},
  {tlsServerName:'other.supabase.co'}, {password:'weak'}, {port:6543},
  {caSha256:'0'.repeat(64)}]){
  await assert.rejects(connect({settings:{...settings(),...change},
    createClient:()=>{throw Error('must not connect')}}),
   /PINNED_DEV_APPEND_ONLY_ROLE_REQUIRED/);
 }
});
test('correct scoped writer opens TLS pinned and caller closes',async()=>{
 let connected=0,closed=0,opts;
 const client=await connect({settings:settings(),createClient:x=>{
  opts=x;return {connect:async()=>{connected++},
   query:async()=>{},end:async()=>{closed++}};
 }});
 assert.equal(connected,1);assert.equal(opts.user,settings().user);
 assert.equal(opts.ssl.rejectUnauthorized,true);
 assert.equal(opts.ssl.servername,settings().host);
 await client.end();assert.equal(closed,1);
});
test('failed writer connect closes before any write',async()=>{
 let closed=0;
 await assert.rejects(connect({settings:settings(),createClient:()=>({
  connect:async()=>{throw Error('network denied')},query:async()=>{},
  end:async()=>{closed++}
 })}),/AUTHENTICATED_WRITER_CONNECT_REJECTED/);
 assert.equal(closed,1);
});
