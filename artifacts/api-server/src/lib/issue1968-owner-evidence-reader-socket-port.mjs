import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';

const REVIEW_REQUEST_KIND='ISSUE1968_OWNER_REVIEW_RECEIPT_READ_REQUEST_V1';
const REVIEW_RESPONSE_KIND='ISSUE1968_OWNER_REVIEW_RECEIPT_READBACK_V1';
const OWNER_BINDING_REQUEST_KIND='ISSUE1968_OWNER_AUTH_SESSION_BINDING_READ_REQUEST_V1';
const OWNER_BINDING_RESPONSE_KIND='ISSUE1968_OWNER_AUTH_SESSION_BINDING_READBACK_V1';
const ISSUE_REQUEST_KIND='ISSUE1968_OWNER_OTP_ISSUE_REQUEST_V2';
const ISSUE_RESPONSE_KIND='ISSUE1968_OWNER_OTP_ISSUED_READBACK_V2';
const ATTEMPT_REQUEST_KIND='ISSUE1968_OWNER_OTP_ATTEMPT_READBACK_REQUEST_V2';
const ATTEMPT_RESPONSE_KIND='ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2';
const MAX_FRAME=32*1024;
const HEX64=/^[a-f0-9]{64}$/;
const GIT40=/^[a-f0-9]{40}$/;
const HEX32=/^[a-f0-9]{32}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const RUN_ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
const IDENTITY_REF=/^[\x21-\x7e]{1,256}$/;
const ATTEMPT_KEYS=[
  'kind','ticketId','nonceSha256','ownerGoogleUid','ownerAuthSessionId',
  'ownerInternalUserId','ownerEmailSha256','ownerSessionSha256',
  'reviewReceiptSha256','rollbackPlanSha256','baselineSha','candidateSha',
  'archiveSha256'
];
const sha=x=>createHash('sha256').update(x).digest('hex');
const deny=code=>{throw Error('ISSUE1968_EVIDENCE_READER_SOCKET_'+code);};
const canonical=x=>{
  if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
  if(x!==null&&typeof x==='object')
    return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
  return JSON.stringify(x);
};
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
function frame(value){
  const body=Buffer.from(canonical(value),'utf8');
  if(body.length<2||body.length>MAX_FRAME)deny('FRAME_SIZE');
  const header=Buffer.alloc(4);header.writeUInt32BE(body.length);
  return Buffer.concat([header,body]);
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
    catch{finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_CONNECT_FAILED'));return;}
    socket.setTimeout(timeoutMs,()=>finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_TIMEOUT')));
    socket.once('error',()=>finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_CONNECT_FAILED')));
    socket.once('connect',()=>{try{socket.write(frame(payload));}catch(e){finish(e);}});
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);
      if(expected===null&&buffer.length>=4){
        expected=buffer.readUInt32BE(0);
        if(expected<2||expected>MAX_FRAME){
          finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_FRAME_INVALID'));return;
        }
      }
      if(expected!==null&&buffer.length>=4+expected){
        if(buffer.length!==4+expected){
          finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_EXTRA_DATA'));return;
        }
        const raw=buffer.subarray(4).toString('utf8');
        let parsed;
        try{parsed=JSON.parse(raw);}
        catch{finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_JSON_INVALID'));return;}
        if(canonical(parsed)!==raw){
          finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_JSON_NONCANONICAL'));return;
        }
        if(parsed?.kind==='ISSUE1968_SIGNER_ERROR_V1'){
          if(!exact(parsed,['kind','code'])||typeof parsed.code!=='string'||
            !/^[A-Z0-9_]{1,80}$/.test(parsed.code)){
            finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_ERROR_SHAPE'));return;
          }
          finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_REMOTE_'+parsed.code));return;
        }
        finish(null,parsed);
      }
    });
    socket.once('end',()=>{if(!finished)finish(Error('ISSUE1968_EVIDENCE_READER_SOCKET_TRUNCATED'));});
  });
}
function validateAttempt(attempt){
  if(!exact(attempt,ATTEMPT_KEYS))deny('ATTEMPT_SHAPE_INVALID');
  if(attempt.kind!=='ISSUE1968_ONE_SHOT_ATTEMPT_V1')deny('ATTEMPT_KIND_INVALID');
  if(!HEX32.test(attempt.ticketId||''))deny('ATTEMPT_TICKET_INVALID');
  if(!HEX64.test(attempt.nonceSha256||''))deny('ATTEMPT_NONCE_INVALID');
  if(!UUID.test(attempt.ownerGoogleUid||''))deny('ATTEMPT_OWNER_UID_INVALID');
  if(!UUID.test(attempt.ownerAuthSessionId||''))deny('ATTEMPT_AUTH_SESSION_INVALID');
  if(!Number.isSafeInteger(attempt.ownerInternalUserId)||attempt.ownerInternalUserId<1)
    deny('ATTEMPT_INTERNAL_OWNER_ID_INVALID');
  if(!HEX64.test(attempt.ownerEmailSha256||''))deny('ATTEMPT_OWNER_EMAIL_DIGEST_INVALID');
  if(!HEX64.test(attempt.ownerSessionSha256||''))deny('ATTEMPT_OWNER_SESSION_DIGEST_INVALID');
  if(!HEX64.test(attempt.reviewReceiptSha256||''))deny('ATTEMPT_REVIEW_DIGEST_INVALID');
  if(attempt.rollbackPlanSha256!=='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2')
    deny('ATTEMPT_ROLLBACK_INVALID');
  if(attempt.baselineSha!=='bd179706aa2ee578f01d630145249db7e4c28549')
    deny('ATTEMPT_BASELINE_INVALID');
  if(attempt.candidateSha!=='823a17fcaa0edd047991dc327bfd39713ca8a649')
    deny('ATTEMPT_CANDIDATE_INVALID');
  if(attempt.archiveSha256!=='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5')
    deny('ATTEMPT_ARCHIVE_INVALID');
  return sha(Buffer.from(canonical(attempt),'utf8'));
}

export function createIssue1968OwnerEvidenceReaderSocketPort({
  socketPath,enabled=false,timeoutMs=5000,
  expectedSignerSourceSha
}={}){
  if(enabled!==true)deny('CLIENT_DEFAULT_OFF');
  if(typeof socketPath!=='string'||socketPath.length<1||socketPath.length>200)
    deny('SOCKET_PATH_REQUIRED');
  const testSocketPath = process.env.NODE_ENV==='test' &&
    path.dirname(path.resolve(socketPath))===path.resolve(os.tmpdir()) &&
    path.basename(socketPath).startsWith('issue1968-evidence-reader-') &&
    path.basename(socketPath).endsWith('.sock');
  if(process.platform==='win32'
    ? !socketPath.startsWith('\\\\.\\pipe\\')
    : !(socketPath==='/run/cst1968-evidence/verify.sock'||testSocketPath))
    deny('AF_UNIX_SOCKET_PATH_REQUIRED');
  if(!GIT40.test(expectedSignerSourceSha||''))deny('EXPECTED_SIGNER_SOURCE_SHA_REQUIRED');
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<250||timeoutMs>10000)
    deny('TIMEOUT_INVALID');

  async function readReviewReceipt(reviewReceiptSha256){
    if(!HEX64.test(reviewReceiptSha256||''))deny('REVIEW_RECEIPT_DIGEST_INVALID');
    const response=await exchange(socketPath,{
      kind:REVIEW_REQUEST_KIND,reviewReceiptSha256
    },timeoutMs);
    const keys=[
      'kind','reviewReceiptSha256','reviewReceiptPersisted',
      'reviewReceiptSignatureVerified','reviewerExecutionIdentityVerified',
      'reviewRunId','reviewExecutionId','reviewContextId',
      'reviewedSignerSourcePr','reviewBundleSha256','reviewExecutionContextSha256',
      'reviewerAgent','executorAgent','reviewerDistinctFromExecutor','reviewedSignerSourceSha',
      'reviewedBaselineSha','reviewedCandidateSha','reviewedArchiveSha256',
      'reviewedRollbackPlanSha256'
    ];
    if(!exact(response,keys)||response.kind!==REVIEW_RESPONSE_KIND||
      response.reviewReceiptSha256!==reviewReceiptSha256||
      response.reviewReceiptPersisted!==true||
      response.reviewReceiptSignatureVerified!==true||
      response.reviewerExecutionIdentityVerified!==true||
      !RUN_ID.test(response.reviewRunId||'')||
      !IDENTITY_REF.test(response.reviewExecutionId||'')||
      !IDENTITY_REF.test(response.reviewContextId||'')||
      response.reviewedSignerSourcePr!==360||
      !HEX64.test(response.reviewBundleSha256||'')||
      !HEX64.test(response.reviewExecutionContextSha256||'')||
      response.reviewerAgent!=='cst-engineering-reviewer'||
      response.executorAgent!=='gpt02-dev'||
      response.reviewerDistinctFromExecutor!==true||
      response.reviewedSignerSourceSha!==expectedSignerSourceSha||
      response.reviewedBaselineSha!=='bd179706aa2ee578f01d630145249db7e4c28549'||
      response.reviewedCandidateSha!=='823a17fcaa0edd047991dc327bfd39713ca8a649'||
      response.reviewedArchiveSha256!=='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'||
      response.reviewedRollbackPlanSha256!=='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2')
      deny('REVIEW_RECEIPT_READBACK_INVALID');
    return Object.freeze({
      authenticatedIndependentReader:true,
      reviewerDistinctFromExecutor:true,
      verifiedReviewSignature:true,
      reviewedSignerSourceSha:response.reviewedSignerSourceSha,
      reviewedBaselineSha:response.reviewedBaselineSha,
      reviewedCandidateSha:response.reviewedCandidateSha,
      reviewedArchiveSha256:response.reviewedArchiveSha256,
      reviewReceiptSha256:response.reviewReceiptSha256,
      reviewRunId:response.reviewRunId,
      reviewExecutionId:response.reviewExecutionId,
      reviewContextId:response.reviewContextId,
      reviewBundleSha256:response.reviewBundleSha256,
      reviewExecutionContextSha256:response.reviewExecutionContextSha256,
      rollbackPlanSha256:response.reviewedRollbackPlanSha256
    });
  }

  async function readOwnerBinding({googleSubjectId,authSessionId,verifiedOwnerEmail}={}){
    const email=typeof verifiedOwnerEmail==='string'?verifiedOwnerEmail.trim().toLowerCase():'';
    if(!UUID.test(googleSubjectId||'')||!UUID.test(authSessionId||'')||
      !email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      deny('OWNER_BINDING_INPUT_INVALID');
    const ownerEmailSha256=sha(Buffer.from(email,'utf8'));
    const response=await exchange(socketPath,{
      kind:OWNER_BINDING_REQUEST_KIND,
      ownerGoogleUid:googleSubjectId.toLowerCase(),
      ownerAuthSessionId:authSessionId.toLowerCase(),
      ownerEmailSha256
    },timeoutMs);
    const keys=[
      'kind','matched','verifiedDistinctReader','ownerGoogleUid',
      'ownerAuthSessionId','ownerInternalUserId','ownerEmailSha256'
    ];
    if(!exact(response,keys)||response.kind!==OWNER_BINDING_RESPONSE_KIND||
      response.matched!==true||response.verifiedDistinctReader!==true||
      response.ownerGoogleUid!==googleSubjectId.toLowerCase()||
      response.ownerAuthSessionId!==authSessionId.toLowerCase()||
      !Number.isSafeInteger(response.ownerInternalUserId)||response.ownerInternalUserId<1||
      response.ownerEmailSha256!==ownerEmailSha256)
      deny('OWNER_BINDING_READBACK_INVALID');
    return Object.freeze({
      verifiedSupabaseOwner:true,
      googleSubjectId:response.ownerGoogleUid,
      authSessionId:response.ownerAuthSessionId,
      internalUserId:response.ownerInternalUserId,
      emailSha256:response.ownerEmailSha256
    });
  }

  async function issueOtp(attempt){
    const attemptSha256=validateAttempt(attempt);
    const response=await exchange(socketPath,{kind:ISSUE_REQUEST_KIND,attempt,attemptSha256},timeoutMs);
    if(!exact(response,['kind','delivered','otpAttemptSha256'])||
       response.kind!==ISSUE_RESPONSE_KIND||response.delivered!==true||
       response.otpAttemptSha256!==attemptSha256)deny('OTP_ISSUE_READBACK_INVALID');
    return Object.freeze(response);
  }

  async function readAttemptOnce(attempt,otp){
    const attemptSha256=validateAttempt(attempt);
    const response=await exchange(socketPath,{
      kind:ATTEMPT_REQUEST_KIND,attempt,attemptSha256,
      otp:typeof otp==='string'&&/^[0-9]{8}$/.test(otp)?otp:null
    },timeoutMs);
    const keys=['kind','matched','verifiedDistinctReader','otpCodeVerifiedIndependently','otpVerifiedAtMs','persistedNonceSha256','otpAttemptSha256'];
    if(!exact(response,keys)||response.kind!==ATTEMPT_RESPONSE_KIND||
      response.matched!==true||response.verifiedDistinctReader!==true||
      response.otpCodeVerifiedIndependently!==true||!Number.isSafeInteger(response.otpVerifiedAtMs)||response.otpVerifiedAtMs<=0||
      response.persistedNonceSha256!==attempt.nonceSha256||
      response.otpAttemptSha256!==attemptSha256)
      deny('OTP_ATTEMPT_READBACK_INVALID');
    return Object.freeze({
      kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',
      matched:true,verifiedDistinctReader:true,otpCodeVerifiedIndependently:true,
      otpVerifiedAtMs:response.otpVerifiedAtMs,
      persistedNonceSha256:response.persistedNonceSha256,
      otpAttemptSha256:response.otpAttemptSha256
    });
  }
  return Object.freeze({readReviewReceipt,readOwnerBinding,issueOtp,readAttemptOnce});
}
