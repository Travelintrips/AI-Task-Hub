// Source-only Secret Manager broker. Caller supplies a short-lived WIF token
// provider; this module never persists tokens or secret payloads.
import {createHash} from 'node:crypto';
import {request} from 'node:https';

const deny=code=>{throw Error('PREP_SECRET_'+code)};
const PROJECT_NUMBER='740686203833';
const LOCATION='asia-southeast2';
const SECRET_SCOPE='https://www.googleapis.com/auth/cloud-platform';
const ALLOW=Object.freeze({
 owner:Object.freeze(['task200-owner-dsn','task200-owner-ed25519-private','task200-signer-public-pins']),
 issuer:Object.freeze(['task200-issuer-dsn','task200-issuer-ed25519-private','task200-signer-public-pins']),
 grant:Object.freeze(['task200-grant-dsn','task200-signer-public-pins']),
 writer:Object.freeze(['task200-writer-dsn','task200-signer-public-pins'])
});
const TOKEN_RE=/^[A-Za-z0-9._~+\/=\-]{1,16384}$/;
function crc32c(bytes){
 let c=0xffffffff;
 for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0x82f63b78:0);}
 return (c^0xffffffff)>>>0;
}
function crcWire(bytes){
 const b=Buffer.alloc(4);b.writeUInt32BE(crc32c(bytes));return b.toString('base64');
}
function post(host,path,{bearer,transportBody}={}){
 const body=Buffer.from(JSON.stringify(transportBody??{}));
 return new Promise((resolve,reject)=>{
  let settled=false;
  const fail=()=>{if(!settled){settled=true;reject(Error('PREP_SECRET_HTTP_DENIED'));}};
  const req=request({hostname:host,path,method:'GET',agent:false,rejectUnauthorized:true,minVersion:'TLSv1.2',headers:{Authorization:'Bearer '+bearer,Accept:'application/json'}},res=>{
   let size=0;const chunks=[];
   res.on('data',chunk=>{size+=chunk.length;if(size>65536){res.destroy();req.destroy();fail()}else chunks.push(chunk)});
   res.on('error',fail);
   res.on('end',()=>{if(res.statusCode!==200)return fail();try{const out=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!settled){settled=true;resolve(out)}}catch{fail()}});
  });
  const timer=setTimeout(()=>{req.destroy();fail()},2500);
  req.on('close',()=>clearTimeout(timer));req.on('error',fail);req.end(body);
 });
}
export function validateSecretScope(role,name){
 if(!Object.hasOwn(ALLOW,role)||!ALLOW[role].includes(name))deny('SCOPE');
 return Object.freeze({role,name,resource:'projects/'+PROJECT_NUMBER+'/locations/'+LOCATION+'/secrets/'+name+'/versions/latest'});
}
export function buildSecretBroker({role,accessToken,transport=post}){
 if(!Object.hasOwn(ALLOW,role)||typeof accessToken!=='function'||typeof transport!=='function')deny('CONFIG');
 return async function readSecret(name){
  const scope=validateSecretScope(role,name);
  const bearer=await accessToken();
  if(typeof bearer!=='string'||!TOKEN_RE.test(bearer))deny('TOKEN');
  const result=await transport('secretmanager.googleapis.com','/v1/'+scope.resource+':access',{bearer});
  const payload=result?.payload;
  if(!payload||typeof payload.data!=='string'||typeof payload.dataCrc32c!=='string')deny('PAYLOAD');
  const bytes=Buffer.from(payload.data,'base64');
  if(bytes.length===0||bytes.length>32768||bytes.toString('base64')!==payload.data)deny('ENCODING');
  if(crcWire(bytes)!==payload.dataCrc32c)deny('CRC32C');
  const value=bytes.toString('utf8');
  if(!Buffer.from(value,'utf8').equals(bytes))deny('UTF8');
  return value;
 };
}
export function secretBrokerAllowlist(role){if(!Object.hasOwn(ALLOW,role))deny('ROLE');return [...ALLOW[role]]}
export const secretBrokerProjectNumber=PROJECT_NUMBER;
