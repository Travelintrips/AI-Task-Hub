import test from 'node:test';
import assert from 'node:assert/strict';
import {createB00106OwnerMailPort as make,B00106_OWNER_MAIL_SUBJECT as subject} from './b00106-owner-smtp-mail.mjs';
process.env.NODE_ENV='test';process.env.APP_ENV='development';
const owner='owner@example.invalid';
const env=()=>({NODE_ENV:'development',APP_ENV:'development',
 SMTP_HOST:'smtp.hostinger.com',SMTP_PORT:'465',SMTP_USER:'sender@example.invalid',
 SMTP_FROM:'sender@example.invalid',SMTP_PASS:'synthetic-only'});
const message=()=>({to:owner,subject,text:'Kode B001-06: 01234567'});
const run=async({update={},portEnv=env(),ownerEmail=owner}={})=>{
 let sends=0,options,sentMessage;
 const result=await make({env:portEnv,verifiedOwnerEmail:ownerEmail,
  createTransport:o=>{options=o;return {sendMail:async m=>{
   sends++;sentMessage=m;
   return {accepted:[owner],rejected:[],messageId:'synthetic'};
  }}}});
 return {deliver:result,read:()=>({sends,options,sentMessage})};
};
test('dedicated SMTP delivery is TLS 465 only and scoped to verified Owner',async()=>{
 const {deliver,read}=await run();
 assert.equal((await deliver(message())).ok,true);
 assert.equal(read().sends,1);
 assert.deepEqual(read().sentMessage,{...message(),from:'sender@example.invalid'});
 assert.equal(read().options.host,'smtp.hostinger.com');
 assert.equal(read().options.port,465);
 assert.equal(read().options.secure,true);
 assert.equal(read().options.tls.rejectUnauthorized,true);
 assert.equal(read().options.tls.minVersion,'TLSv1.2');
 assert.equal(read().options.pool,false);
});
test('sender can never redirect to another recipient, add html or change purpose',async()=>{
 const {deliver,read}=await run();
 for(const change of [{to:'attacker@example.invalid'},{to:owner.toUpperCase()},
  {subject:'Generic OTP'},{text:'Kode B001-06: 012345678'},
  {text:'Reset password: 01234567'},{html:'<b>test</b>'}]){
  assert.equal((await deliver({...message(),...change})).ok,false);
 }
 assert.equal(read().sends,0);
});
test('missing and cross-environment SMTP configuration fails before any transport',async()=>{
 for(const update of [{NODE_ENV:'production'},{APP_ENV:'production'},
  {SMTP_HOST:'mail.evil.invalid'},{SMTP_PORT:'587'},{SMTP_USER:'bad'},
  {SMTP_FROM:'wrong@example.invalid'},{SMTP_PASS:''}]){
  let created=false;
  await assert.rejects(make({env:{...env(),...update},verifiedOwnerEmail:owner,
   createTransport:()=>{created=true;return {sendMail:()=>{}}}}),
   /B00106_OWNER_MAIL_/);
  assert.equal(created,false);
 }
});
test('Owner email must already be server-verified canonical address',async()=>{
 for(const address of ['attacker@example.invalid\nBcc:x','Owner@Example.Invalid',
  ' owner@example.invalid ',null,'invalid']){
  await assert.rejects(make({env:env(),verifiedOwnerEmail:address,
   createTransport:()=>({sendMail:()=>{}})}),/VERIFIED_OWNER_ADDRESS_REQUIRED/);
 }
});
test('SMTP acceptance must be exactly one Owner address, otherwise no success',async()=>{
 for(const result of [{accepted:[],rejected:[]},
  {accepted:['other@example.invalid'],rejected:[]},
  {accepted:[owner,owner],rejected:[]},
  {accepted:[owner],rejected:[owner]},
  null]){
  const deliver=await make({env:env(),verifiedOwnerEmail:owner,
   createTransport:()=>({sendMail:async()=>result})});
  assert.equal((await deliver(message())).ok,false);
 }
});
test('SMTP exception is swallowed and never prints secret or OTP',async()=>{
 const deliver=await make({env:env(),verifiedOwnerEmail:owner,
  createTransport:()=>({sendMail:async()=>{throw Error('secret-or-otp')}})});
 assert.deepEqual(await deliver(message()),{ok:false});
});
test('injection is disabled outside test mode',async()=>{
 const prev=process.env.NODE_ENV;
 process.env.NODE_ENV='production';
 try{
  await assert.rejects(make({env:env(),verifiedOwnerEmail:owner,
   createTransport:()=>({sendMail:()=>{}})}),/TEST_TRANSPORT_INJECTION_FORBIDDEN/);
 }finally{process.env.NODE_ENV=prev;}
});
