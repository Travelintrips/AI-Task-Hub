import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {connectB00106ApprovalReader as connect} from './b00106-owner-approval-reader-tls-client.mjs';
process.env.NODE_ENV='test';
const caPem='-----BEGIN CERTIFICATE-----\nZmFrZS1sb2NhbC1jYQ==\n-----END CERTIFICATE-----';
const config=()=>({host:'db.xssrfshdrtdfupgqwfdw.supabase.co',port:5432,database:'postgres',
 user:'ai_task_b00106_owner_approval_reader_dev',
 password:'local-fixture-reader-pass',tlsServerName:'db.xssrfshdrtdfupgqwfdw.supabase.co',
 caPem,caSha256:createHash('sha256').update(caPem).digest('hex')});
test('dedicated reader settings require DEV TLS CA, exact login and no fallback',async()=>{
 for(const patch of [{user:'postgres'},{host:'db.other.supabase.co'},
  {user:'ai_task_b00106_v2_owner_issuer_dev'},{database:'template1'},
  {tlsServerName:'bad.example.org'},{port:6543},{caSha256:'f'.repeat(64)},
  {password:'short'}]){
  await assert.rejects(connect({settings:{...config(),...patch},
   createClient:()=>{throw Error('MUST_NOT_CONNECT')}}),/PINNED_DEV_READ_ONLY_ROLE_REQUIRED/);
 }
});
test('separate reader opens with verified TLS options and closes at caller',async()=>{
 let calls=0,closes=0,opts;
 const client=await connect({settings:config(),createClient:o=>{
  opts=o;return {connect:async()=>{calls++},query:async()=>{},
   end:async()=>{closes++}};
 }});
 assert.equal(calls,1);assert.equal(closes,0);
 assert.equal(opts.ssl.rejectUnauthorized,true);
 assert.equal(opts.ssl.servername,config().host);
 assert.equal(opts.user,config().user);
 await client.end();assert.equal(closes,1);
});
test('connection error closes client and refuses a reader',async()=>{
 let closed=0;
 await assert.rejects(connect({settings:config(),createClient:()=>({
  connect:async()=>{throw Error('offline')},query:async()=>{},
  end:async()=>{closed++}
 })}),/AUTHENTICATED_READER_CONNECT_REJECTED/);
 assert.equal(closed,1);
});

test('parallel callers have exactly one reader; release admits the next FIFO',async()=>{
 let current=0,peak=0;
 const factory=()=>({connect:async()=>{current++;peak=Math.max(peak,current)},query:async()=>{},end:async()=>{current--}});
 const a=await connect({settings:config(),createClient:factory});
 const b=connect({settings:config(),createClient:factory});
 const c=connect({settings:config(),createClient:factory});
 await a.end();await a.end();
 const second=await b;assert.equal(current,1);await second.end();
 const third=await c;await third.end();assert.equal(peak,1);assert.equal(current,0);
});
test('53300 retries only connection, bounded; other authentication error is not retried',async()=>{
 let opens=0,ends=0;
 const c=await connect({settings:config(),createClient:()=>({connect:async()=>{if(++opens<3)throw Object.assign(Error('busy'),{code:'53300'})},query:async()=>{},end:async()=>{ends++}})});
 assert.equal(opens,3);await c.end();assert.equal(ends,3);
 opens=0;
 await assert.rejects(connect({settings:config(),createClient:()=>({connect:async()=>{opens++;throw Object.assign(Error('auth'),{code:'28P01'})},query:async()=>{},end:async()=>{}})}),/CONNECT_REJECTED/);
 assert.equal(opens,1);
});
