import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createServer,request as httpRequest} from 'node:http';
import {randomBytes} from 'node:crypto';
import {createB00106OwnerIdentityOnlyOtpHandlers as create,
 B00106_IDENTITY_ONLY_PURPOSE as PURPOSE} from './b00106-owner-identity-only-otp.mjs';

test('HTTP DEV Owner issue/confirm never invokes approval, HMAC, worker or release',async()=>{
 const owner={id:'global-owner',email:'owner@example.invalid',
  role:'super_admin',companyId:null,authSource:'supabase_google_identity'};
 const bearer='Bearer '+randomBytes(48).toString('hex');
 const google='fresh-verified-google-provider-token';
 const env={NODE_ENV:'development',APP_ENV:'development',
  B00106_OWNER_IDENTITY_OTP_ENABLED:'true',
  B00106_OWNER_OTP_ISSUE_ENABLED:'false',
  B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'false',
  B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false',
  B00106_OWNER_CSRF_SECRET_BASE64URL:randomBytes(32).toString('base64url')};
 const counts={rate:0,email:0,verify:0,approval:0},rate=[];
 let otp;
 const ports={
  checkRateWriterReady:async()=>true,
  reserveHttpAttemptOnce:async ({phase})=>{
   counts.rate++;rate.push(phase);return true;
  },
  deliverOwnerOtp:async()=>async ({to,subject,text})=>{
   counts.email++;
   assert.equal(to,owner.email);
   assert.equal(subject,'Verifikasi identitas B001-06 CST-DEV');
   otp=text.slice(-8);
   return {ok:true};
  }
 };
 const handlers=create({env,getPorts:()=>ports,
  verifyOwner:async ({req,googleAccessToken})=>{
   counts.verify++;
   if(googleAccessToken!==google)return null;
   return {user:req.user,sessionToken:req.headers.authorization.slice(7),
    verifiedOwnerEmail:owner.email,verifiedGoogleOwner:true,
    googleIdentityProof:{verifiedGoogleOwner:true,googleSubjectId:'google-subject'}};
  }});
 const app=express();
 app.use(express.json({limit:'8kb'}));
 app.use((req,res,next)=>{
  if(req.headers.authorization!==bearer)
   return res.status(401).json({error:'AUTH_REQUIRED'});
  req.user=owner;next();
 });
 app.get('/identity/status',handlers.status);
 app.post('/identity/issue',handlers.issue);
 app.post('/identity/confirm',handlers.confirm);
 const server=createServer(app);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 const call=(method,path,payload,overrides={})=>new Promise((resolve,reject)=>{
  const body=payload?JSON.stringify(payload):'';
  const req=httpRequest({hostname:'127.0.0.1',port,path,method,headers:{
   host:'dev-ai-task.cstlogistic.co.id',
   origin:'https://dev-ai-task.cstlogistic.co.id',
   authorization:bearer,
   'sec-fetch-site':'same-origin',
   ...(payload?{'content-type':'application/json',
    'content-length':Buffer.byteLength(body)}:{}),
   ...overrides
  }},res=>{
   let output='';res.on('data',chunk=>output+=chunk);
   res.on('end',()=>{
    try{resolve({status:res.statusCode,body:JSON.parse(output)})}
    catch(e){reject(e)}
   });
  });
  req.on('error',reject);
  req.end(body);
 });
 try{
  const unauth=await call('GET','/identity/status',null,{authorization:'Bearer bad'});
  assert.equal(unauth.status,401);
  const status=await call('GET','/identity/status');
  assert.equal(status.status,200);
  assert.equal(status.body.configured,true);
  const csrf=status.body.csrf;
  const data={csrf,googleAccessToken:google,purpose:PURPOSE};
  const headers={'x-b00106-identity-csrf':csrf};
  assert.equal((await call('POST','/identity/issue',{...data,
   purpose:'APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1'},headers)).status,403);
  assert.equal(counts.rate,0);
  const issue=await call('POST','/identity/issue',data,headers);
  assert.equal(issue.status,200);
  assert.equal(issue.body.identityOnly,true);
  assert.equal(issue.body.ownerApprovalRecorded,false);
  assert.equal(issue.body.grantsClaim,false);
  assert.equal(issue.body.releaseDecision,'NO_GO');
  const confirm=await call('POST','/identity/confirm',{...data,
   ticket:issue.body.ticket,otp},headers);
  assert.equal(confirm.status,200);
  assert.equal(confirm.body.identityVerified,true);
  assert.equal(confirm.body.approvalEvidenceStored,false);
  assert.equal(confirm.body.consentEvidenceStored,false);
  assert.equal(confirm.body.grantsWorker,false);
  assert.equal(confirm.body.grantsAck,false);
  assert.equal(confirm.body.releaseDecision,'NO_GO');
  assert.equal(counts.rate,2);
  assert.deepEqual(rate,['issue','confirm']);
  assert.equal(counts.email,1);
  const replay=await call('POST','/identity/confirm',{...data,
   ticket:issue.body.ticket,otp},headers);
  assert.equal(replay.status,403);
  assert.equal(counts.approval,0);
 }finally{await new Promise(resolve=>server.close(resolve))}
});
