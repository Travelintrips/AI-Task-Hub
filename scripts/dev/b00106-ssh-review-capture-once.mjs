// CST-DEV DELL: explicit, ONE review from pinned OpenClaw agent, then
// hand its signed SOURCE-ONLY envelope to an existing authenticated root SSH.
// Never sends the root-held signing keys, credentials or Owner approval.
import {readFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {homedir} from 'node:os';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureB00106OneOpenClawGatewayReview}
 from '../../artifacts/api-server/src/lib/b00106-one-openclaw-gateway-capture.mjs';
import {packB00106SignedReviewForSsh}
 from '../../artifacts/api-server/src/lib/b00106-ssh-review-transfer.mjs';
import {safeB00106ReviewFailure} from './b00106-safe-review-diagnostics.mjs';
const deny=s=>{throw Error('B00106_DELL_SSH_CAPTURE_'+s)};
// Fixed stage labels expose no model content, SSH stderr or secrets.
let stage='LOCAL_PREFLIGHT';
const REPO=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const HOST='72.61.210.205';
// Review the exact source required by the Owner OTP runtime pin.
const SOURCE='artifacts/api-server/src/lib/b00106-owner-otp-http-router.mjs';
const GATEWAY_KEY=join(homedir(),'.openclaw','b00106-review','gateway-hmac.key');
const SSH_KEY=join(homedir(),'.ssh','openclaw_vps_dev_v2');
const CLI_NODE=join(homedir(),'.openclaw','tools','cli-node','tools','node','node.exe');
const OPENCLAW=join(homedir(),'AppData','Roaming','npm','node_modules','openclaw','openclaw.mjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function pinFile(p,max){
 const s=lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.size<16||s.size>max)
  deny('PINNED_SOURCE_OR_EXECUTABLE_REQUIRED');
 return sha(readFileSync(p));
}
async function deliver(payload,gitSha,preflight=false){
 const remote=preflight?
  'env NODE_ENV=development APP_ENV=development '+
  'B00106_SINGLE_OPENCLAW_REVIEW_ENABLED=true '+
  'B00106_CONFIRMED_CONSENT_STAGE_ENABLED=false '+
  'B00106_PUBLISH_OWNER_REVIEW_ENABLED='+
  (process.env.B00106_PUBLISH_OWNER_REVIEW_ENABLED==='true'?'true':'false')+' '+
  'node /root/apps/ai-task/development/scripts/dev/'+
  'b00106-ssh-review-host-preflight.mjs '+gitSha:
  'env NODE_ENV=development APP_ENV=development '+
  'B00106_SINGLE_OPENCLAW_REVIEW_ENABLED=true '+
  'B00106_CONFIRMED_CONSENT_STAGE_ENABLED=false '+
  'B00106_PUBLISH_OWNER_REVIEW_ENABLED='+
  (process.env.B00106_PUBLISH_OWNER_REVIEW_ENABLED==='true'?'true':'false')+' '+
  'node /root/apps/ai-task/development/scripts/dev/'+
  'b00106-ssh-review-receiver.mjs '+gitSha;
 const args=['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',
  '-o','ConnectTimeout=7','-o','IdentitiesOnly=yes',
  '-i',SSH_KEY,'root@'+HOST,remote];
 return new Promise((resolvePromise,reject)=>{
  const child=spawn('ssh',args,{cwd:REPO,windowsHide:true,shell:false,
   stdio:['pipe','pipe','pipe']});
  let stdout='',bytes=0,settled=false;
  const timeout=setTimeout(()=>{child.kill();},20000);
  child.stdout.on('data',b=>{
   bytes+=b.length;
   if(bytes>1024){child.kill();return}
   stdout+=b.toString('utf8');
  });
  // Suppress all SSH diagnostic details. No secret-bearing output is emitted.
  child.stderr.resume();
  child.on('error',()=>{clearTimeout(timeout);if(!settled){settled=true;
   reject(Error('SSH_TRANSPORT_FAILED'))}});
  child.on('close',code=>{clearTimeout(timeout);if(!settled){settled=true;
   resolvePromise({code,stdout:stdout.replace(/\r/g,'').trim()})}});
  child.stdin.on('error',()=>{}); // Remote may reject before reading.
  child.stdin.end(preflight?'':JSON.stringify(payload)+'\n');
 });
}
async function main(){
 if(process.platform!=='win32'||process.argv.length!==3||
    !/^[a-f0-9]{40}$/.test(process.argv[2])||
    process.env.NODE_ENV!=='development'||
    process.env.APP_ENV!=='development'||
    process.env.B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true'||
    process.env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='false')
  deny('EXPLICIT_DEV_SOURCE_ONLY_REQUIRED');
 const expectedGitSha=process.argv[2];
 const current=execFileSync('git',['rev-parse','HEAD'],{cwd:REPO,
  encoding:'utf8',timeout:5000}).trim();
 if(current!==expectedGitSha)deny('SOURCE_COMMIT_MISMATCH');
 const dirty=execFileSync('git',['status','--porcelain=v1',
  '--untracked-files=all'],{cwd:REPO,encoding:'utf8',timeout:5000});
 if(dirty.trim())deny('SOURCE_WORKTREE_DIRTY');
 const gatewayKeyBase64url=readFileSync(GATEWAY_KEY,'utf8').trim();
 if(!/^[A-Za-z0-9_-]{43}$/.test(gatewayKeyBase64url)||
   Buffer.from(gatewayKeyBase64url,'base64url').length!==32)
  deny('PRE_ENROLLED_GATEWAY_SECRET_REQUIRED');
 pinFile(SSH_KEY,8192);
 const sourcePath=resolve(REPO,SOURCE);
 const sourceSha256=pinFile(sourcePath,262144);
 const cliNodeSha256=pinFile(CLI_NODE,300_000_000);
 const openclawEntrypointSha256=pinFile(OPENCLAW,30_000_000);
 // Never charge the OpenClaw/model review if the VPS has no host-pinned
 // runtime dependency, secret custody, exact SHA or authenticated TLS role.
 stage='SSH_PREFLIGHT';
 const readiness=await deliver(null,expectedGitSha,true);
 if(readiness.code!==0||readiness.stdout!==
    'B00106_VPS_HOST_DEPENDENCIES_AND_TLS=PASS\nNO_NONCE_INSERT_NO_OTP_NO_WORKER=TRUE')
  deny('VPS_HOST_DEPENDENCIES_NOT_READY');
 // No model call unless the exact source, SSH identity and key exist.
 stage='OPENCLAW_REVIEW';
 const captured=await captureB00106OneOpenClawGatewayReview({
  sourcePath,sourceSha256,cliNodeExecutable:CLI_NODE,cliNodeSha256,
  openclawEntrypoint:OPENCLAW,openclawEntrypointSha256,
  gatewayKeyBase64url,timeoutMs:120000
 });
 const payload=packB00106SignedReviewForSsh(captured);
 stage='SSH_NONCE_TRANSFER';
 const first=await deliver(payload,expectedGitSha);
 const published=process.env.B00106_PUBLISH_OWNER_REVIEW_ENABLED==='true';
 const expectedOutput=(published?'B00106_DEV_OWNER_REVIEW_FILE=PASS\n':'')+
  'B00106_DEV_SIGNED_SOURCE_REVIEW_NONCE=PASS\nB00106_RELEASE_DECISION=NO_GO';
 if(first.code!==0||first.stdout!==expectedOutput)
  deny('VPS_DURABLE_NONCE_NOT_CONFIRMED');
 console.log('B00106_DELL_VPS_SOURCE_ONLY_DURABLE_NONCE=PASS');
 // One same-envelope replay test, no second OpenClaw/model call.
 stage='SSH_REPLAY_TEST';
 const again=await deliver(payload,expectedGitSha);
 if(again.code!==2||!again.stdout.includes(
   'FAILURE_CLASS=B00106_SINGLE_OPENCLAW_REVIEW_REVIEW_NONCE_NOT_ATOMICALLY_CONSUMED'))
  deny('REPLAY_BLOCK_NOT_INDEPENDENTLY_PROVEN');
 console.log('B00106_DURABLE_NONCE_REPLAY_REJECTED=PASS');
 console.log('OWNER_OTP_WORKER_ACK_PROD=NO_GO');
}
main().catch(e=>{
 const diagnostic=safeB00106ReviewFailure({stage,cause:e?.message});
 console.log('B00106_DELL_VPS_SOURCE_ONLY_DURABLE_NONCE=NO_GO');
 console.log('FAILURE_STAGE='+diagnostic.stage);
 console.log('FAILURE_CLASS='+diagnostic.code);
 console.log('RELEASE_DECISION=NO_GO');
 process.exitCode=2;
});
