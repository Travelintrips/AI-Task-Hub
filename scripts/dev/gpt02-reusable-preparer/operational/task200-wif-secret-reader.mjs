// Source-only Task200 WIF -> service-account -> Secret Manager composition.
// All resource identities are fixed by role. No token cache or disk writes.
import {request} from 'node:https';
import {createPrivateKey,X509Certificate} from 'node:crypto';
import {buildSecretBroker,secretBrokerAllowlist} from './gcp-secret-broker.mjs';

const deny=code=>{throw Error('PREP_TASK200_WIF_'+code)};
const PROJECT_NUMBER='740686203833';
const PROVIDER='//iam.googleapis.com/projects/740686203833/locations/global/workloadIdentityPools/task200-hostinger-pool/providers/task200-hostinger-x509';
const SCOPE='https://www.googleapis.com/auth/cloud-platform';
const IDENTITIES=Object.freeze({
 owner:Object.freeze({cn:'task200-owner-rpc',serviceAccount:'task200-owner-rpc@cst-task200-development.iam.gserviceaccount.com'}),
 issuer:Object.freeze({cn:'task200-issuer-rpc',serviceAccount:'task200-issuer-rpc@cst-task200-development.iam.gserviceaccount.com'}),
 grant:Object.freeze({cn:'task200-grant-rpc',serviceAccount:'task200-grant-rpc@cst-task200-development.iam.gserviceaccount.com'}),
 writer:Object.freeze({cn:'task200-writer-rpc',serviceAccount:'task200-writer-rpc@cst-task200-development.iam.gserviceaccount.com'})
});
const TOKEN=/^[A-Za-z0-9._~+\/=\-]{1,16384}$/;
function requestJson(host,path,body,{cert,key,bearer}={},timeoutMs=2500){
 const data=Buffer.from(JSON.stringify(body));
 return new Promise((resolve,reject)=>{
  let settled=false;
  const fail=()=>{if(!settled){settled=true;reject(Error('PREP_TASK200_WIF_HTTP_DENIED'))}};
  const req=request({hostname:host,path,method:'POST',agent:false,rejectUnauthorized:true,minVersion:'TLSv1.2',...(cert?{cert,key}:{}),headers:{'Content-Type':'application/json','Content-Length':data.length,...(bearer?{Authorization:'Bearer '+bearer}:{})}},res=>{
   let size=0;const chunks=[];
   res.on('data',b=>{size+=b.length;if(size>32768){res.destroy();req.destroy();fail()}else chunks.push(b)});
   res.on('error',fail);
   res.on('end',()=>{if(res.statusCode!==200)return fail();try{const v=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!settled){settled=true;resolve(v)}}catch{fail()}});
  });
  const timer=setTimeout(()=>{req.destroy();fail()},timeoutMs);
  req.on('close',()=>clearTimeout(timer));req.on('error',fail);req.end(data);
 });
}
function exactSubjectCn(subject,expected){
 if(typeof subject!=='string')return false;
 const matches=subject.split(/\n|,/).map(part=>part.trim()).filter(part=>part.startsWith('CN='));
 return matches.length===1&&matches[0]===('CN='+expected);
}
function validateCertificate(role,certificatePem,privateKeyPem,now){
 const identity=IDENTITIES[role];
 if(typeof certificatePem!=='string'||certificatePem.length>32768||typeof privateKeyPem!=='string'||privateKeyPem.length>8192)deny('CERTIFICATE_INPUT');
 const blocks=certificatePem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
 if(!blocks||blocks.length!==1||certificatePem.replace(blocks[0],'').trim()!=='')deny('CERTIFICATE_CHAIN');
 const cert=new X509Certificate(blocks[0]),key=createPrivateKey(privateKeyPem);
 if(cert.ca||!cert.checkPrivateKey(key)||!exactSubjectCn(cert.subject,identity.cn)||Date.parse(cert.validFrom)>now||Date.parse(cert.validTo)<=now)deny('CERTIFICATE_IDENTITY');
 return cert;
}
export function createTask200WifAccessToken({role,certificatePem,privateKeyPem,transport=requestJson,clock=Date.now}){
 if(!Object.hasOwn(IDENTITIES,role)||typeof transport!=='function'||typeof clock!=='function')deny('ROLE');
 const identity=IDENTITIES[role];
 const cert=validateCertificate(role,certificatePem,privateKeyPem,clock());
 const subjectToken=JSON.stringify([cert.raw.toString('base64')]);
 return async()=>{
  if(Date.parse(cert.validTo)<=clock())deny('CERTIFICATE_EXPIRED');
  const sts=await transport('sts.mtls.googleapis.com','/v1/token',{
   grant_type:'urn:ietf:params:oauth:grant-type:token-exchange',
   subject_token_type:'urn:ietf:params:oauth:token-type:mtls',
   requested_token_type:'urn:ietf:params:oauth:token-type:access_token',
   audience:PROVIDER,scope:SCOPE,subject_token:subjectToken
  },{cert:certificatePem,key:privateKeyPem});
  if(!TOKEN.test(sts?.access_token||''))deny('STS_TOKEN');
  const sa=await transport('iamcredentials.googleapis.com','/v1/projects/-/serviceAccounts/'+identity.serviceAccount+':generateAccessToken',{
   scope:[SCOPE],lifetime:'300s'
  },{bearer:sts.access_token});
  if(!TOKEN.test(sa?.accessToken||'')||!Number.isFinite(Date.parse(sa.expireTime))||Date.parse(sa.expireTime)<=clock()||Date.parse(sa.expireTime)>clock()+301000)deny('SERVICE_ACCOUNT_TOKEN');
  return sa.accessToken;
 };
}
export function createTask200WifSecretReader({role,certificatePem,privateKeyPem,tokenTransport,secretTransport,clock=Date.now}){
 const accessToken=createTask200WifAccessToken({role,certificatePem,privateKeyPem,...(tokenTransport?{transport:tokenTransport}:{}),clock});
 const readSecret=buildSecretBroker({role,accessToken,...(secretTransport?{transport:secretTransport}:{})});
 const allowedSecrets=Object.freeze(secretBrokerAllowlist(role));
 const readSecrets=async names=>{
  if(!Array.isArray(names)||names.length<1||names.length>allowedSecrets.length||new Set(names).size!==names.length||names.some(x=>!allowedSecrets.includes(x)))deny('SECRET_BATCH_SCOPE');
  // One fresh token per one-shot batch, in memory only. No reusable token cache.
  const token=await accessToken();
  const read=buildSecretBroker({role,accessToken:async()=>token,...(secretTransport?{transport:secretTransport}:{})});
  return Object.fromEntries(await Promise.all(names.map(async name=>[name,await read(name)])));
 };
 return Object.freeze({readSecret,readSecrets,allowedSecrets});
}
export function task200WifIdentity(role){if(!Object.hasOwn(IDENTITIES,role))deny('ROLE');return Object.freeze({...IDENTITIES[role],audience:PROVIDER,projectNumber:PROJECT_NUMBER})}
