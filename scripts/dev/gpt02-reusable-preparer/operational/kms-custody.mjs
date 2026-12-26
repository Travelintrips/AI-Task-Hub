// Source-only custody adapter. Fixed Google endpoints, no persistent bearer tokens,
// no raw-sign RPC, no caller-controlled resource names or credentials.
import {request} from 'node:https';
import {createHash,createPrivateKey,createPublicKey,X509Certificate,verify} from 'node:crypto';
const deny=code=>{throw Error('PREP_KMS_'+code)};
const scope='https://www.googleapis.com/auth/cloud-platform';
const keys=['role','audience','serviceAccount','keyVersion'];
export function validateKmsConfig(kind,c){
 if(!['owner','issuer'].includes(kind)||!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).length!==keys.length||!keys.every(k=>Object.hasOwn(c,k))||c.role!==kind||keys.some(k=>typeof c[k]!=='string'))deny('CONFIG');
 const resource=/^projects\/([a-z][a-z0-9-]{4,29})\/locations\/[a-z0-9-]+\/keyRings\/[A-Za-z0-9_-]+\/cryptoKeys\/[A-Za-z0-9_-]+\/cryptoKeyVersions\/[1-9][0-9]*$/.exec(c.keyVersion);
 if(!resource||!/^\/\/iam\.googleapis\.com\/projects\/[0-9]+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(c.audience)||!/^[-a-z0-9]+@[-a-z0-9]+\.iam\.gserviceaccount\.com$/.test(c.serviceAccount)||!c.serviceAccount.endsWith('@'+resource[1]+'.iam.gserviceaccount.com'))deny('CONFIG_SCOPE');
 return Object.freeze({...c});
}
export function crc32c(bytes){
 let c=0xffffffff;
 for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0x82f63b78:0);}
 return (c^0xffffffff)>>>0;
}
function post(host,path,body,{bearer,cert,key}={}){
 const data=Buffer.from(JSON.stringify(body));
 return new Promise((resolve,reject)=>{
  const fail=()=>reject(Error('PREP_KMS_HTTP_DENIED'));
  const req=request({hostname:host,path,method:'POST',rejectUnauthorized:true,agent:false,minVersion:'TLSv1.2',...(cert?{cert,key}:{}),headers:{'Content-Type':'application/json','Content-Length':data.length,...(bearer?{Authorization:'Bearer '+bearer}:{})}},res=>{
   let size=0;const chunks=[];
   res.on('data',b=>{size+=b.length;if(size>32768){res.destroy();req.destroy();fail();}else chunks.push(b);});
   res.on('error',fail);
   res.on('end',()=>{if(res.statusCode!==200)return fail();try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{fail()}});
  });
  const timer=setTimeout(()=>{req.destroy();fail()},2500);req.on('close',()=>clearTimeout(timer));req.on('error',fail);req.end(data);
 });
}
const token=t=>typeof t==='string'&&t.length>0&&t.length<=16384&&/^[A-Za-z0-9._~+\/=\-]+$/.test(t);
export function buildX509TokenProvider({kind,config,certificatePem,clientKeyPem,transport=post,clock=Date.now}){
 const c=validateKmsConfig(kind,config);
 const blocks=certificatePem?.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
 if(!blocks||blocks.length>5||typeof clientKeyPem!=='string'||typeof transport!=='function')deny('CERTIFICATE');
 const chain=blocks.map(p=>new X509Certificate(p)),leaf=chain[0];
 if(leaf.ca||!leaf.checkPrivateKey(createPrivateKey(clientKeyPem)))deny('CERTIFICATE_KEY');
 return async()=>{
  const now=clock();
  if(!Number.isFinite(now)||chain.some(x=>Date.parse(x.validFrom)>now||Date.parse(x.validTo)<=now))deny('CERTIFICATE_WINDOW');
  const sts=await transport('sts.mtls.googleapis.com','/v1/token',{subject_token_type:'urn:ietf:params:oauth:token-type:mtls',grant_type:'urn:ietf:params:oauth:grant-type:token-exchange',audience:c.audience,requested_token_type:'urn:ietf:params:oauth:token-type:access_token',scope,subject_token:JSON.stringify(chain.map(x=>x.raw.toString('base64')))},{cert:certificatePem,key:clientKeyPem});
  if(!token(sts?.access_token))deny('STS_TOKEN');
  const sa=await transport('iamcredentials.googleapis.com','/v1/projects/-/serviceAccounts/'+c.serviceAccount+':generateAccessToken',{scope:[scope],lifetime:'300s'},{bearer:sts.access_token});
  if(!token(sa?.accessToken)||!(Date.parse(sa.expireTime)>clock()))deny('SA_TOKEN');
  return sa.accessToken;
 };
}
export function buildKmsSignWithCustody({kind,config,publicKeyPem,fingerprint,accessToken,transport=post}){
 const c=validateKmsConfig(kind,config),pub=createPublicKey(publicKeyPem);
 if(pub.asymmetricKeyType!=='ed25519'||createHash('sha256').update(pub.export({type:'spki',format:'der'})).digest('hex')!==fingerprint||typeof accessToken!=='function'||typeof transport!=='function')deny('PUBLIC_PIN');
 return async bytes=>{
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>65536)deny('DATA');
  const bearer=await accessToken();if(!token(bearer))deny('SA_TOKEN');
  const r=await transport('cloudkms.googleapis.com','/v1/'+c.keyVersion+':asymmetricSign',{data:bytes.toString('base64'),dataCrc32c:String(crc32c(bytes))},{bearer});
  if(r?.name!==c.keyVersion||r.protectionLevel!=='SOFTWARE'||r.verifiedDataCrc32c!==true||typeof r.signature!=='string')deny('SIGN_RESPONSE');
  const sig=Buffer.from(r.signature,'base64');
  if(sig.length!==64||sig.toString('base64')!==r.signature||String(crc32c(sig))!==r.signatureCrc32c||!verify(null,bytes,pub,sig))deny('SIGN_INTEGRITY');
  return sig.toString('base64url');
 };
}
