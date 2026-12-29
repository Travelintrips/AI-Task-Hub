import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveB00106HttpAttemptOnce as reserve,
 B00106_HTTP_RATE_SQL,makeB00106HttpRateReservationPort as makePort} from './b00106-owner-otp-http-rate-db.mjs';
process.env.NODE_ENV='test';
const base={ownerId:'owner-7',sessionToken:'s'.repeat(64),
 nowMs:1800000000000,admit:async()=>true};
function mock(){
 const counts=new Map();const calls=[];
 const client={query:async(sql,values)=>{
  assert.equal(sql,B00106_HTTP_RATE_SQL);calls.push(values);
  const key=values.slice(0,3).join(':');
  const n=counts.get(key)||0;
  if(n>=values[3])return {command:'INSERT',rowCount:0,rows:[]};
  counts.set(key,n+1);
  return {command:'INSERT',rowCount:1,rows:[{attempt_count:n+1}]};
 }};
 return {client,calls};
}
test('issue budget is 3 per fifteen minutes, separate confirmation budget is 5',async()=>{
 const {client,calls}=mock();
 for(let i=0;i<3;i++)assert.equal(await reserve({...base,client,phase:'issue'}),true);
 assert.equal(await reserve({...base,client,phase:'issue'}),false);
 for(let i=0;i<5;i++)assert.equal(await reserve({...base,client,phase:'confirm'}),true);
 assert.equal(await reserve({...base,client,phase:'confirm'}),false);
 assert.equal(calls.length,10);
 assert.equal(calls[0][0].length,64);
 assert.equal(calls[0][3],3);assert.equal(calls[4][3],5);
});
test('session renewal cannot evade owner quota, next bucket starts fresh',async()=>{
 const {client}=mock();
 for(let i=0;i<3;i++)assert.equal(await reserve({...base,client,phase:'issue',sessionToken:String(i).repeat(64)}),true);
 assert.equal(await reserve({...base,client,phase:'issue'}),false);
 assert.equal(await reserve({...base,client,phase:'issue',nowMs:base.nowMs+900000}),true);
});
test('missing trusted admission, invalid request, failed DB and unexpected counts never pass',async()=>{
 const {client}=mock();
 await assert.rejects(reserve({...base,client,phase:'issue',admit:async()=>false}));
 await assert.rejects(reserve({...base,client,phase:'issue',sessionToken:'short'}));
 await assert.rejects(reserve({...base,client,phase:'wrong'}));
 await assert.rejects(reserve({...base,client,phase:'issue',admit:async()=>{throw Error('down')}}));
 await assert.rejects(reserve({...base,client:{query:async()=>{throw Error('down')}},phase:'issue'}));
 await assert.rejects(reserve({...base,client:{query:async()=>({command:'INSERT',rowCount:1,rows:[{attempt_count:999}]})},phase:'issue'}));
});

test('server port opens and closes dedicated rate writer after allow and budget denial',async()=>{
 const {client}=mock();let opened=0,closed=0;
 const port=makePort({withRateWriter:async()=>{opened++;return {
  query:client.query,end:async()=>{closed++}
 }},admit:async()=>true});
 for(let i=0;i<3;i++)assert.equal(await port({...base,phase:'issue'}),true);
 assert.equal(await port({...base,phase:'issue'}),false);
 assert.equal(opened,4);assert.equal(closed,4);
});
test('server port fails closed on missing writer, rejected admission, DB errors',async()=>{
 assert.throws(()=>makePort({}));
 let closed=0,sqlCalls=0;
 const port=makePort({withRateWriter:async()=>({query:async()=>{sqlCalls++},
  end:async()=>{closed++}}),admit:async()=>false});
 await assert.rejects(port({...base,phase:'issue'}));
 assert.equal(sqlCalls,0);assert.equal(closed,1);
 const broken=makePort({withRateWriter:async()=>({query:async()=>{throw Error('down')},
  end:async()=>{closed++}}),admit:async()=>true});
 await assert.rejects(broken({...base,phase:'issue'}));
 assert.equal(closed,2);
});

test('development runtime cannot substitute an always-true admission callback',()=>{
 const original=process.env.NODE_ENV;
 try{
  process.env.NODE_ENV='development';
  assert.throws(()=>makePort({withRateWriter:async()=>({}),admit:async()=>true}),
   /B00106_HTTP_RATE_TRUSTED_RATE_WRITER_PORT_REQUIRED/);
 }finally{process.env.NODE_ENV=original}
});
