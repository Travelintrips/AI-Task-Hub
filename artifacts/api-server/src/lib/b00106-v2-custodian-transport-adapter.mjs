// CST-DEV B001-06: protocol adapter for a FUTURE independently secured OS signer.
// Caller supplies transport; this module never opens a pipe, key or Windows service.
// A signed response does not prove the operating-system identity of its sender.
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
const fail=x=>{throw Error('B00106_CUSTODIAN_TRANSPORT_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const keysExact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&
 a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function createB00106CustodianTransportSigner({exchange}={}){
 if(typeof exchange!=='function')fail('EXCHANGE_PORT_REQUIRED');
 return async function signBytes(bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>16384)
   fail('SIGNING_BYTES_INVALID');
  const nonce=randomBytes(32).toString('base64url');
  const request=Object.freeze({
   kind:'B00106_CUSTODIAN_SIGN_REQUEST_V1',version:1,
   environment:'CST-DEV',job:'B001-06',
   requestNonce:nonce,signingPayloadSha256:sha(bytes),
   signingPayloadBase64url:bytes.toString('base64url')
  });
  const response=await exchange(request);
  if(!keysExact(response,['kind','version','requestNonce','signingPayloadSha256','signatureBase64url'])||
     response.kind!=='B00106_CUSTODIAN_SIGN_RESPONSE_V1'||response.version!==1||
     !equal(response.requestNonce,nonce)||
     !equal(response.signingPayloadSha256,request.signingPayloadSha256))
   fail('RESPONSE_NOT_BOUND_TO_REQUEST');
  const s=response.signatureBase64url;
  if(typeof s!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(s))fail('SIGNATURE_ENCODING_INVALID');
  const b=Buffer.from(s,'base64url');
  if(b.length!==64||b.toString('base64url')!==s)fail('SIGNATURE_ENCODING_INVALID');
  return b;
 };
}
