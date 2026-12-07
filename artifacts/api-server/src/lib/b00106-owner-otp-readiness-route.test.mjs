import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import express from 'express';
import { createServer, request } from 'node:http';
import {createB00106OwnerOtpStatusHandler} from './b00106-owner-otp-status.mjs';
const base={NODE_ENV:'development',APP_ENV:'development',
 B00106_OWNER_OTP_ISSUE_ENABLED:'false',B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'false',
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false'};
const owner={id:'123',role:'super_admin',companyId:'default',
 email:'owner@example.invalid',authSource:'supabase_google_identity'};

const status=async(env=base,user=owner,ports={})=>{
 const state={portCalls:0,portSideEffects:0};
 const auth=(req,res,next)=>{
  if(req.headers.authorization==='Bearer owner-signed-token'){
   req.user=user;return next();
  }
  return res.status(401).json({error:'AUTH_REQUIRED'});
 };
 const app=express();
 app.get('/otp/status',auth,createB00106OwnerOtpStatusHandler({
  env,getPorts:()=>{state.portCalls++;return ports},
 }));
 const server=createServer(app);
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const port=server.address().port;
 const call=async bearer=>await new Promise((resolve,reject)=>{
  const req=request({host:'127.0.0.1',port,method:'GET',path:'/otp/status',headers:{
   ...(bearer?{authorization:bearer}:{})
  }},res=>{
   let body='';res.on('data',d=>body+=d);res.on('end',()=>{
    try{resolve({status:res.statusCode,headers:res.headers,body:JSON.parse(body)})}
    catch(e){reject(e)}
   });
  });req.on('error',reject);req.end();
 });
 try{return {ok:await call('Bearer owner-signed-token'),
   unauth:await call(null),state};
 }finally{await new Promise(done=>server.close(done))}
};

test('read-only Owner status with default OTP OFF returns configured false without ports',async()=>{
 const r=await status();
 assert.equal(r.ok.status,200);
 assert.equal(r.ok.body.kind,'B00106_DEV_OWNER_OTP_HTTP_STATUS_V1');
 assert.equal(r.ok.body.configured,false);
 assert.equal(r.ok.body.ownerApprovalRecorded,false);
 assert.equal(r.ok.body.grantsClaim,false);
 assert.equal(r.ok.body.grantsAck,false);
 assert.equal(r.ok.body.releaseDecision,'NO_GO');
 assert.equal(r.ok.headers['cache-control'],'no-store');
 assert.equal(r.unauth.status,401);
 assert.equal(r.state.portCalls,0);
});

test('configured true only when both gates ON and dedicated protected ports complete',async()=>{
 const env={...base,B00106_OWNER_OTP_ISSUE_ENABLED:'true',
  B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'true'};
 const partial=await status(env);
 assert.equal(partial.ok.status,200);
 assert.equal(partial.ok.body.configured,false);
 const ports={
  reserveHttpAttemptOnce:()=>{},loadTrustedReview:()=>{},withIssuer:()=>{},
  withApprovalReader:()=>{},withApprovalWriter:()=>{},deliverOwnerOtp:()=>{},
  serverReviewSecretBase64url:'A'.repeat(43),
  secretBase64url:'B'.repeat(43),
 };
 const full=await status(env,owner,ports);
 assert.equal(full.ok.status,200);
 assert.equal(full.ok.body.configured,true);
 assert.equal(full.ok.body.ownerApprovalRecorded,false);
 assert.equal(full.ok.body.grantsClaim,false);
 assert.equal(full.ok.body.grantsAck,false);
 assert.equal(full.state.portCalls,1);
 // Consent mode must NEVER show this SOURCE_ONLY UI as ready,
 // even if its privileged consent writer and reader ports exist.
 const allPorts={...ports,
  preflightConfirmedConsent:()=>{},recordConfirmedConsentOnce:()=>{}};
 const consentOn=await status({...env,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'},
  owner,allPorts);
 assert.equal(consentOn.ok.body.configured,false);
 assert.equal(consentOn.ok.body.ownerApprovalRecorded,false);
 const consentUnknown=await status({
  ...env,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'unknown'},owner,allPorts);
 assert.equal(consentUnknown.ok.body.configured,false);
});

test('non-Owner cannot inspect config; PROD status remains 404',async()=>{
 for(const u of [{...owner,role:'employee'},
  {...owner,companyId:'other'},{...owner,authSource:'password'}]){
  const r=await status(base,u);
  assert.equal(r.ok.status,403);
  assert.equal(r.ok.body.ownerApprovalRecorded,false);
  assert.equal(r.ok.body.grantsClaim,false);
  assert.equal(r.state.portCalls,0);
 }
 const prod=await status({...base,NODE_ENV:'production',APP_ENV:'production'});
 assert.equal(prod.ok.status,404);
 assert.equal(prod.state.portCalls,0);
});

test('status is mounted separately; pinned B00106 OTP issue/confirm source bytes never change',()=>{
 const pinned=readFileSync(new URL('./b00106-owner-otp-http-router.mjs',import.meta.url));
 assert.equal(createHash('sha256').update(pinned).digest('hex'),
  '52704cec6d658f827c00793805bd12d60e06060cc14804d3ae607c04c7a5b76c');
 const route=readFileSync(new URL('../routes/auth.ts',import.meta.url),'utf8');
 assert.match(route,/router\.get\("\/auth\/gpt02\/b00106-owner-otp\/status", requireAuth,/);
 assert.match(route,/createB00106OwnerOtpStatusHandler\(\{/);
 assert.match(route,/router\.use\("\/auth\/gpt02\/b00106-owner-otp",/);
});

test('OpenAPI/Orval generated Owner OTP client remains contract-first and source-only',()=>{
 const spec=readFileSync(new URL('../../../../lib/api-spec/openapi.yaml',import.meta.url),'utf8');
 const generated=readFileSync(new URL('../../../../lib/api-client-react/src/generated/api.ts',import.meta.url),'utf8');
 const client=readFileSync(new URL('../../../ai-task-center/src/lib/b00106-owner-otp-client.ts',import.meta.url),'utf8');
 const page=readFileSync(new URL('../../../ai-task-center/src/pages/b00106-owner-otp.tsx',import.meta.url),'utf8');
 for(const [route,operation] of [
  ['/auth/gpt02/b00106-owner-otp/status:','getB00106OwnerOtpStatus'],
  ['/auth/gpt02/operator-identity-preflight:','postB00106OwnerIdentityPreflight'],
  ['/auth/gpt02/b00106-owner-otp/issue:','issueB00106OwnerOtp'],
  ['/auth/gpt02/b00106-owner-otp/confirm:','confirmB00106OwnerOtp'],
 ]){
  assert.equal(spec.includes('  '+route),true,'OPENAPI_ROUTE_MISSING_'+route);
  assert.equal(spec.includes('operationId: '+operation),true,'OPENAPI_OPERATION_MISSING_'+operation);
  assert.equal(generated.includes('export const '+operation+' ='),true,'ORVAL_CLIENT_MISSING_'+operation);
  assert.equal(client.includes(operation)||page.includes(operation),true,'UI_NOT_USING_GENERATED_'+operation);
 }
 assert.match(client,/import\("@workspace\/api-client-react"\)/);
 assert.match(page,/import \{ getB00106OwnerOtpStatus \} from "@workspace\/api-client-react"/);
 assert.doesNotMatch(client,/localStorage\.setItem|sessionStorage\.setItem|window\.location\.hash/);
 const guard=readFileSync(new URL('./b00106-owner-otp-status.mjs',import.meta.url),'utf8');
 assert.match(guard,/env\.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='false'/);
});
