import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {ISSUE1968_OWNER_OTP_SCOPE as S} from './issue1968-owner-otp-contract.mjs';

const REQUEST_KIND='ISSUE1968_DECISION_ED25519_SIGN_REQUEST_V1';
const RESPONSE_KIND='ISSUE1968_SIGNER_SIGNATURE_RESPONSE_V1';
const ERROR_KIND='ISSUE1968_SIGNER_ERROR_V1';
const PURPOSE='CST_DEV_ISSUE1968_OWNER_DECISION_V1\0';
const MAX_FRAME=16*1024;
const HEX64=/^[a-f0-9]{64}$/;
const B64URL=/^[A-Za-z0-9_-]+$/;
const SIG=/^[A-Za-z0-9_-]{86}$/;
const decisionKeys=[
  'action','archiveSha256','baselineSha','candidateSha','decision',
  'environment','issuedAtMs','issue','kind','otpAttemptSha256',
  'otpTicketIdSha256','ownerSubjectSha256','reviewReceiptSha256',
  'rollbackPlanSha256'
];
const requestKeys=['decisionSha256','kind','signerSpkiSha256','signingBytes'];
const responseKeys=['decisionSha256','kind','otpAttemptSha256','signatureBase64url','signerSpkiSha256'];
const sha=x=>createHash('sha256').update(x).digest('hex');
const deny=code=>{throw Error('ISSUE1968_SIGNER_SOCKET_'+code);};
const canonical=x=>{
  if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
  if(x!==null&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
  return JSON.stringify(x);
};
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
function decode(value){
  if(typeof value!=='string'||!B64URL.test(value))deny('BASE64URL_FORMAT');
  const b=Buffer.from(value,'base64url');
  if(b.length>8192||b.toString('base64url')!==value)deny('BASE64URL_NONCANONICAL');
  return b;
}
export function validateIssue1968SignerRequest(request,pin){
  if(!exact(request,requestKeys)||request.kind!==REQUEST_KIND)deny('REQUEST_SHAPE');
  if(!HEX64.test(pin||'')||request.signerSpkiSha256!==pin)deny('SIGNER_PIN_MISMATCH');
  if(!HEX64.test(request.decisionSha256||''))deny('DECISION_DIGEST_FORMAT');
  const bytes=decode(request.signingBytes);
  const prefix=Buffer.from(PURPOSE,'utf8');
  if(!bytes.subarray(0,prefix.length).equals(prefix))deny('SIGNING_PURPOSE_INVALID');
  const body=bytes.subarray(prefix.length).toString('utf8');
  let decision;
  try{decision=JSON.parse(body);}catch{deny('DECISION_JSON_INVALID');}
  if(!exact(decision,decisionKeys)||canonical(decision)!==body)deny('DECISION_SHAPE_OR_CANONICAL');
  if(sha(Buffer.from(body,'utf8'))!==request.decisionSha256)deny('DECISION_DIGEST_MISMATCH');
  if(decision.kind!=='ISSUE1968_OWNER_DEV_DECISION_V1'||decision.issue!==S.issue||
    decision.environment!==S.environment||decision.action!==S.action||
    decision.decision!=='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'||
    decision.baselineSha!==S.baselineSha||decision.candidateSha!==S.candidateSha||
    decision.archiveSha256!==S.archiveSha256||decision.rollbackPlanSha256!==S.rollbackPlanSha256)
    deny('DECISION_SCOPE_MISMATCH');
  for(const key of ['otpAttemptSha256','otpTicketIdSha256','ownerSubjectSha256','reviewReceiptSha256'])
    if(!HEX64.test(decision[key]||''))deny('DECISION_EVIDENCE_DIGEST_INVALID');
  if(!Number.isSafeInteger(decision.issuedAtMs)||decision.issuedAtMs<=0)deny('DECISION_TIME_INVALID');
  return Object.freeze({decision,signingBytes:bytes,decisionSha256:request.decisionSha256,
    otpAttemptSha256:decision.otpAttemptSha256,signerSpkiSha256:pin});
}
function frame(value){
  const body=Buffer.from(JSON.stringify(value),'utf8');
  if(body.length<2||body.length>MAX_FRAME)deny('FRAME_SIZE');
  const header=Buffer.alloc(4);header.writeUInt32BE(body.length);
  return Buffer.concat([header,body]);
}
function parseResponse(value,validated){
  if(!value||typeof value!=='object'||Array.isArray(value))deny('RESPONSE_SHAPE');
  if(value.kind===ERROR_KIND){
    if(Object.keys(value).sort().join('|')!=='code|kind'||typeof value.code!=='string'||! /^[A-Z0-9_]{1,80}$/.test(value.code))deny('ERROR_RESPONSE_SHAPE');
    deny('REMOTE_'+value.code);
  }
  if(!exact(value,responseKeys)||value.kind!==RESPONSE_KIND||
    value.signerSpkiSha256!==validated.signerSpkiSha256||
    value.decisionSha256!==validated.decisionSha256||
    value.otpAttemptSha256!==validated.otpAttemptSha256||
    !SIG.test(value.signatureBase64url||''))deny('RESPONSE_BINDING_INVALID');
  const signature=Buffer.from(value.signatureBase64url,'base64url');
  if(signature.length!==64||signature.toString('base64url')!==value.signatureBase64url)deny('SIGNATURE_FORMAT');
  return Object.freeze({signatureBase64url:value.signatureBase64url});
}
function exchange(socketPath,payload,timeoutMs){
  return new Promise((resolve,reject)=>{
    let socket,buffer=Buffer.alloc(0),expected=null,finished=false;
    const finish=(err,value)=>{
      if(finished)return;finished=true;
      if(socket)socket.destroy();
      if(err)reject(err);else resolve(value);
    };
    try{socket=net.createConnection({path:socketPath});}
    catch(e){finish(Error('ISSUE1968_SIGNER_SOCKET_CONNECT_FAILED'));return;}
    socket.setTimeout(timeoutMs,()=>finish(Error('ISSUE1968_SIGNER_SOCKET_TIMEOUT')));
    socket.once('error',()=>finish(Error('ISSUE1968_SIGNER_SOCKET_CONNECT_FAILED')));
    socket.once('connect',()=>{try{socket.write(frame(payload));}catch(e){finish(e);}});
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);
      if(expected===null&&buffer.length>=4){
        expected=buffer.readUInt32BE(0);
        if(expected<2||expected>MAX_FRAME){finish(Error('ISSUE1968_SIGNER_SOCKET_FRAME_INVALID'));return;}
      }
      if(expected!==null&&buffer.length>=4+expected){
        if(buffer.length!==4+expected){finish(Error('ISSUE1968_SIGNER_SOCKET_EXTRA_DATA'));return;}
        const raw=buffer.subarray(4).toString('utf8');
        let parsed;
        try{parsed=JSON.parse(raw);}
        catch{finish(Error('ISSUE1968_SIGNER_SOCKET_JSON_INVALID'));return;}
        if(canonical(parsed)!==raw){finish(Error('ISSUE1968_SIGNER_SOCKET_JSON_NONCANONICAL'));return;}
        finish(null,parsed);
      }
    });
    socket.once('end',()=>{if(!finished)finish(Error('ISSUE1968_SIGNER_SOCKET_TRUNCATED'));});
  });
}
export function createIssue1968SignerSocketPort({socketPath,signerSpkiSha256,enabled=false,timeoutMs=5000}={}){
  if(enabled!==true)deny('CLIENT_DEFAULT_OFF');
  if(typeof socketPath!=='string'||socketPath.length<1||socketPath.length>200)deny('SOCKET_PATH_REQUIRED');
  const testSocketPath = process.env.NODE_ENV==='test' &&
    path.dirname(path.resolve(socketPath))===path.resolve(os.tmpdir()) &&
    path.basename(socketPath).startsWith('issue1968-signer-') &&
    path.basename(socketPath).endsWith('.sock');
  if(process.platform==='win32'?!socketPath.startsWith('\\\\.\\pipe\\') : !(socketPath.startsWith('/run/cst-issue1968-signer-dev/') || testSocketPath))
    deny('AF_UNIX_SOCKET_PATH_REQUIRED');
  if(!HEX64.test(signerSpkiSha256||''))deny('PINNED_SIGNER_FINGERPRINT_REQUIRED');
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<250||timeoutMs>10000)deny('TIMEOUT_INVALID');
  return async function signDecision(request){
    const validated=validateIssue1968SignerRequest(request,signerSpkiSha256);
    const response=await exchange(socketPath,request,timeoutMs);
    return parseResponse(response,validated);
  };
}