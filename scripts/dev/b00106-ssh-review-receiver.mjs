// CST-DEV ONLY: explicit root-custodian SSH stdin receiver.
// NOT a web endpoint, background service, Owner consent, or worker.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash,X509Certificate} from 'node:crypto';
import {resolve} from 'node:path';
import {admitB00106SignedReviewFromSsh}
 from '../../artifacts/api-server/src/lib/b00106-ssh-review-transfer.mjs';
import {preflightB00106OwnerReviewRoot,publishB00106OwnerReviewManifest}
 from '../../artifacts/api-server/src/lib/b00106-root-review-manifest.mjs';

const fail=s=>{throw Error('B00106_SSH_RECEIVER_'+s)};
const REPO='/root/apps/ai-task/development';
const TRUST='/etc/ai-task/b00106-openclaw-review';
const CUSTODY='/etc/ai-task/b00106-owner-db-credentials/b00106-nonce-login.json';
const ROLE='ai_task_b00106_openclaw_review_login_dev';
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const CA='/etc/ssl/certs/cst-dev-supabase-root.crt';
const ROOT_SHA='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa';
function protectedFile(p){
 const st=fs.lstatSync(p);
 if(!st.isFile()||st.isSymbolicLink()||st.uid!==0||
    (st.mode&0o777)!==0o600)fail('ROOT_ONLY_CUSTODY');
 return fs.readFileSync(p,'utf8').trim();
}
function protectedDir(p){
 const st=fs.lstatSync(p);
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==0||
    (st.mode&0o777)!==0o700)fail('ROOT_ONLY_DIRECTORY_REQUIRED');
}
async function stdinJson(){
 let size=0;const chunks=[];
 for await(const chunk of process.stdin){
  size+=chunk.length;
  if(size>390000)fail('OVERSIZED_SSH_CAPTURE');
  chunks.push(chunk);
 }
 if(size<60)fail('SSH_CAPTURE_REQUIRED');
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
 catch{fail('SSH_CAPTURE_JSON_INVALID')}
}
async function main(){
 if(process.getuid?.()!==0||process.argv.length!==3||
    !/^[a-f0-9]{40}$/.test(process.argv[2]))
  fail('ROOT_AND_EXACT_SHA_REQUIRED');
 if(process.env.NODE_ENV!=='development'||
    process.env.APP_ENV!=='development'||
    process.env.B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true'||
    process.env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='false')
  fail('DEV_SOURCE_ONLY_STAGE_REQUIRED');
 const expectedSha=process.argv[2];
 const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:REPO,
    encoding:'utf8',timeout:5000}).trim();
 if(sha!==expectedSha)fail('STALE_SOURCE_SHA');
 const dirty=execFileSync('git',['status','--porcelain=v1',
  '--untracked-files=all'],{cwd:REPO,encoding:'utf8',timeout:5000});
 if(dirty.trim())fail('DIRTY_SOURCE_WORKTREE');
 protectedDir(TRUST);
 protectedDir('/etc/ai-task/b00106-owner-db-credentials');
 const gatewayKeyBase64url=protectedFile(TRUST+'/gateway-hmac.key');
 const serverReviewSecretBase64url=protectedFile(TRUST+'/server-review-hmac.key');
 const creds=JSON.parse(protectedFile(CUSTODY));
 if(creds.project!=='xssrfshdrtdfupgqwfdw'||creds.role!==ROLE||
    creds.host!==HOST||creds.port!==5432||
    creds.database!=='postgres'||typeof creds.password!=='string'||
    creds.password.length<16)fail('SCOPED_LOGIN_CREDENTIAL_REQUIRED');
 const caPem=fs.readFileSync(CA,'utf8');
 const cert=new X509Certificate(caPem);
 if(createHash('sha256').update(cert.raw).digest('hex')!==ROOT_SHA)
  fail('INDEPENDENT_CA_PIN_REQUIRED');
 // Receiver independently reads the same Owner OTP source as the DELL capture.
 const sourcePath=resolve(REPO,'artifacts/api-server/src/lib/b00106-owner-otp-http-router.mjs');
 const sourceBytes=fs.readFileSync(sourcePath);
 if(sourceBytes.length<16||sourceBytes.length>262144)
  fail('SOURCE_NOT_BOUNDED');
 const payload=await stdinJson();
 // Fail before consuming the one-shot nonce if the Owner runtime file
 // cannot be safely published under the existing root/service-group mount.
 preflightB00106OwnerReviewRoot({
  reviewRunId:payload?.envelope?.claims?.reviewRunId,
  sourceSha256:payload?.sourceSha256,sourceGitSha:sha
 });
 const settings={host:HOST,port:5432,database:'postgres',user:ROLE,
   password:creds.password,caPem,caSha256:createHash('sha256').update(caPem).digest('hex'),
   tlsServerName:HOST};
 // Verify HMAC, actual CLI read receipt and durable one-time Supabase nonce.
 const recorded=await admitB00106SignedReviewFromSsh({payload,sourceBytes,settings,
   gatewayKeyBase64url,serverReviewSecretBase64url});
 // Receipt is only historical/source-level. It never grants an Owner command.
 const receiptDir=TRUST+'/receipts';
 protectedDir(receiptDir);
 const receiptPath=receiptDir+'/'+recorded.reviewRunId+'.json';
 const record={kind:recorded.kind,reviewRunId:recorded.reviewRunId,
   nonceSha256:recorded.nonceSha256,reviewReceipt:recorded.reviewReceipt,
   sourceCommitSha:sha,recordedUtc:new Date().toISOString(),
   releaseDecision:'NO_GO',grantsWorker:false,ownerApprovalRecorded:false};
 fs.writeFileSync(receiptPath,JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
 // Publish ONLY the already verified, one-time nonce review in the fixed
 // read-only-mounted Owner OTP directory. The manifest is valid for 90s;
 // this does NOT enable the OTP or authorize any subsequent execution.
 publishB00106OwnerReviewManifest({recorded,
  sourceSha256:payload.sourceSha256,sourceGitSha:sha,
  serverReviewSecretBase64url});
 console.log('B00106_DEV_SIGNED_SOURCE_REVIEW_NONCE=PASS');
 console.log('B00106_RELEASE_DECISION=NO_GO');
}
main().catch(e=>{
 console.log('B00106_DEV_SIGNED_SOURCE_REVIEW_NONCE=NO_GO');
 // No user input, password, SQL or token content in error output.
 const known=/^B00106_(?:SSH_RECEIVER|SSH_REVIEW_TRANSFER|SINGLE_REVIEW_NONCE|SINGLE_OPENCLAW_REVIEW)_[A-Z0-9_]+$/;
 console.log('FAILURE_CLASS='+ (known.test(e?.message??'')?e.message:'FAIL_CLOSED'));
 process.exitCode=2;
});
