import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyB00106IssuerEndpoint as classify,
 inspectB00106IssuerTransport as inspect,DEV_PROJECT,ISSUER_ROLE} from './b00106-issuer-pooler-transport.mjs';
process.env.NODE_ENV='test';
const host='aws-0-ap-southeast-1.pooler.supabase.com';
test('Supavisor SESSION requires exact project-suffixed issuer and port 5432',()=>{
 assert.equal(classify({host,port:5432,user:ISSUER_ROLE+'.'+DEV_PROJECT}),'SUPAVISOR_SESSION');
 for(const params of [{host,port:6543,user:ISSUER_ROLE+'.'+DEV_PROJECT},
  {host,port:5432,user:'postgres.'+DEV_PROJECT},
  {host,port:5432,user:ISSUER_ROLE+'.another-project'},
  {host:'evil.pooler.supabase.com.evil.invalid',port:5432,user:ISSUER_ROLE+'.'+DEV_PROJECT}])
 assert.throws(()=>classify(params),/B00106_ISSUER_TRANSPORT_/);
});
test('direct SQL role cannot be a different tenant or arbitrary server',()=>{
 assert.equal(classify({host:'127.0.0.1',port:55464,user:ISSUER_ROLE}),'DIRECT');
 assert.equal(classify({host:'db.'+DEV_PROJECT+'.supabase.co',port:5432,user:ISSUER_ROLE}),'DIRECT');
 assert.throws(()=>classify({host:'db.attacker.supabase.co',port:5432,user:ISSUER_ROLE}),
  /DIRECT_ENDPOINT_NOT_ALLOWED/);
});
test('source-only model cannot inject transport proof outside NODE_ENV test',()=>{
 const old=process.env.NODE_ENV;process.env.NODE_ENV='development';
 try{assert.throws(()=>inspect({},{
  syntheticProof:{mode:'SUPAVISOR_SESSION',clientTlsAuthenticated:true}
 }),/SYNTHETIC_TRANSPORT_DENIED/)}
 finally{process.env.NODE_ENV=old}
});
test('no TLSSocket is never trusted even with fabricated pg_stat_ssl fields',()=>{
 const client={connectionParameters:{host,port:5432,user:ISSUER_ROLE+'.'+DEV_PROJECT,
  ssl:{ca:'some ca',rejectUnauthorized:true,servername:host}},
  connection:{stream:{encrypted:true,authorized:true,getProtocol:()=> 'TLSv1.3',
   getPeerCertificate:()=>({raw:Buffer.from('fake')})}}};
 assert.throws(()=>inspect(client),/AUTHENTICATED_CLIENT_TLS_REQUIRED/);
});
