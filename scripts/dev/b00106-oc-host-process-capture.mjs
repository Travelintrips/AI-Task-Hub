// B001-06 LOCAL QA ONLY. Host-owned child capture. No OTP, signing or release.
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const deny=x=>{throw Error('B00106_HOST_CAPTURE_'+x)};
export async function captureHostChild({executable,args=[],cwd,timeoutMs=5000,maxOutputBytes=262144,challengeNonce}={}){
 if(process.platform!=='win32'&&process.platform!=='linux')deny('UNSUPPORTED_PLATFORM');
 if(typeof executable!=='string'||!executable||!Array.isArray(args)||
   args.some(a=>typeof a!=='string')||typeof cwd!=='string'||!cwd||
   !Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000||
   !Number.isSafeInteger(maxOutputBytes)||maxOutputBytes<256||maxOutputBytes>1048576)
   deny('INVALID_CONFIGURATION');
 const stat=lstatSync(executable);
 if(!stat.isFile()||stat.isSymbolicLink())deny('EXECUTABLE_NOT_REGULAR');
 const resolved=realpathSync(executable);
 const executableSha256=sha(readFileSync(resolved));
 // Optional independently issued v4 challenge for strict local QA verification.
 // The ordinary no-challenge path retains its historical random nonce.
 if(challengeNonce!==undefined&&
    (typeof challengeNonce!=='string'||
     !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(challengeNonce)))
   deny('CHALLENGE_NONCE_INVALID');
 const nonce=challengeNonce??randomUUID();
 let child;
 try{child=spawn(resolved,args,{cwd,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe'],
   env:{PATH:process.env.PATH||'',SystemRoot:process.env.SystemRoot||'',TEMP:process.env.TEMP||'',TMP:process.env.TMP||''}})}
 catch{deny('SPAWN_FAILED')}
 let stdout=[],stderr=[],total=0,overflow=false,timedOut=false;
 const take=(bucket,chunk)=>{
  total+=chunk.length;
  if(total>maxOutputBytes){overflow=true;child.kill();return}
  bucket.push(chunk)
 };
 child.stdout.on('data',chunk=>take(stdout,chunk));
 child.stderr.on('data',chunk=>take(stderr,chunk));
 const result=await new Promise(resolve=>{
  let settled=false;
  const finish=(code,signal,error)=>{if(settled)return;settled=true;clearTimeout(timer);resolve({code,signal,error})};
  child.once('error',e=>finish(null,null,e?.code||'SPAWN_ERROR'));
  child.once('close',(code,signal)=>finish(code,signal,null));
  const timer=setTimeout(()=>{timedOut=true;child.kill()},timeoutMs);
 });
 const output=Buffer.concat(stdout),errorOutput=Buffer.concat(stderr);
 const success=result.code===0&&!result.signal&&!result.error&&!overflow&&!timedOut;
 const report=Object.freeze({
  kind:'B00106_LOCAL_CHILD_HOST_CAPTURE_V1',nonce,pid:child.pid||null,
  executableSha256,argvSha256:sha(Buffer.from(JSON.stringify(args))),
  stdoutSha256:sha(output),stderrSha256:sha(errorOutput),
  exitCode:result.code,exitSignal:result.signal,spawnError:result.error,
  timedOut,overflow,success,
  hostInvocationObserved:true,hostIdentityCryptographicallyAuthenticated:false,
  terminalReceiptValidated:false,reviewerIndependentProven:false,
  sourceReadValidated:false,receiptMinted:false,
  grantsClaim:false,grantsLease:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
 if(!success)deny(timedOut?'TIMEOUT':overflow?'OUTPUT_LIMIT':result.error?'SPAWN_FAILED':'NONZERO_EXIT');
 return Object.freeze({report,stdout:output,stderr:errorOutput});
}
