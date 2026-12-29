// DELL CST-DEV: one-time gateway HMAC key enrollment to VPS through
// existing known-host-pinned root SSH. Never prints private material.
// No OpenClaw/model call, database, OTP, worker or PROD action.
import fs from 'node:fs';
import {randomBytes,createHash} from 'node:crypto';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
const deny=s=>{throw Error('B00106_GATEWAY_ENROLL_'+s)};
const SSH_KEY=join(homedir(),'.ssh','openclaw_vps_dev_v2');
const DIR=join(homedir(),'.openclaw','b00106-review');
const FILE=join(DIR,'gateway-hmac.key');
const REMOTE='/etc/ai-task/b00106-openclaw-review/gateway-hmac.key';
const INIT='/root/apps/ai-task/development/scripts/dev/b00106-review-keys-init-vps.mjs';
const USER=(process.env.USERDOMAIN||'')+'\\'+(process.env.USERNAME||'');
const SHA=s=>createHash('sha256').update(s,'utf8').digest('hex');
function restrict(p,dir){
 const flag=dir?'(OI)(CI)F':'F';
 execFileSync('icacls',[p,'/inheritance:r','/grant:r',
   USER+':'+flag,'SYSTEM:'+flag],{windowsHide:true,stdio:'ignore',timeout:7000});
}
function checkKey(k){
 if(!/^[A-Za-z0-9_-]{43}$/.test(k)||
    Buffer.from(k,'base64url').length!==32||
    Buffer.from(k,'base64url').toString('base64url')!==k)
  deny('KEY_256_BIT_FORMAT_REQUIRED');
 return k;
}
function remote(command,stdin=''){
 return new Promise((resolve,reject)=>{
  const args=['-T','-o','StrictHostKeyChecking=yes',
   '-o','BatchMode=yes','-o','ConnectTimeout=7',
   '-o','IdentitiesOnly=yes','-i',SSH_KEY,'root@72.61.210.205',command];
  const p=spawn('ssh',args,{windowsHide:true,shell:false,
   stdio:['pipe','pipe','pipe']});
  let out='',n=0,ended=false;
  const alarm=setTimeout(()=>p.kill(),20000);
  p.stdout.on('data',v=>{n+=v.length;if(n>1500)p.kill();
   else out+=v.toString('utf8')});
  p.stderr.resume();
  p.stdin.on('error',()=>{});
  p.stdin.end(stdin);
  p.on('error',()=>{if(!ended){ended=true;clearTimeout(alarm);
   reject(Error('PINNED_SSH_UNAVAILABLE'))}});
  p.on('close',code=>{if(!ended){ended=true;clearTimeout(alarm);
   resolve({code,text:out.replace(/\r/g,'').trim()})}});
 });
}
async function main(){
 if(process.platform!=='win32'||process.argv.length!==3||
    !/^[a-f0-9]{40}$/.test(process.argv[2])||
    !/^[A-Za-z0-9_.-]+\\[A-Za-z0-9_.-]+$/.test(USER))
  deny('DELL_USER_AND_EXACT_COMMIT_REQUIRED');
 const root=join(process.env.USERPROFILE||homedir(),
   'ai-task-b00106-one-reviewer-20261208');
 const current=execFileSync('git',['rev-parse','HEAD'],{
   cwd:root,encoding:'utf8',timeout:5000}).trim();
 if(current!==process.argv[2])deny('LOCAL_COMMIT_NOT_PINNED');
 const dirty=execFileSync('git',['status','--porcelain=v1',
  '--untracked-files=all'],{cwd:root,encoding:'utf8',timeout:5000});
 if(dirty.trim())deny('LOCAL_WORKTREE_DIRTY');
 const kstat=fs.lstatSync(SSH_KEY);
 if(!kstat.isFile()||kstat.isSymbolicLink())deny('EXISTING_SSH_IDENTITY_REQUIRED');
 if(!fs.existsSync(DIR))fs.mkdirSync(DIR,{recursive:true});
 restrict(DIR,true);
 if(!fs.existsSync(FILE))
  fs.writeFileSync(FILE,randomBytes(32).toString('base64url')+'\n',
    {flag:'wx',mode:0o600});
 restrict(FILE,false);
 const key=checkKey(fs.readFileSync(FILE,'utf8').trim());
 const init=await remote('node '+INIT+' init');
 if(init.code!==0||init.text!=='B00106_VPS_SERVER_REVIEW_KEY_CUSTODY=PASS')
  deny('ROOT_RECEIPT_KEY_NOT_READY');
 let check=await remote('node '+INIT+' check');
 if(check.code!==0){
  const written=await remote('umask 077; test ! -e '+REMOTE+' && cat > '+REMOTE,key+'\n');
  if(written.code!==0)deny('NO_OVERWRITE_KEY_ENROLLMENT_FAILED');
  check=await remote('node '+INIT+' check');
 }
 const expect='B00106_GATEWAY_KEY_SHA256='+SHA(key)+
  '\nB00106_VPS_DISTINCT_ROOT_KEYS=PASS';
 if(check.code!==0||check.text!==expect)deny('PINNED_TRANSFER_MISMATCH');
 console.log('B00106_DELL_VPS_GATEWAY_KEY_ENROLLED=PASS');
 console.log('NO_KEY_EXPOSED_NO_OWNER_OTP_NO_WORKER=TRUE');
}
main().catch(e=>{
 const s=String(e?.message||'UNKNOWN');
 console.log('B00106_DELL_VPS_GATEWAY_KEY_ENROLLED=NO_GO');
 console.log('FAILURE_CLASS='+(/^B00106_GATEWAY_ENROLL_[A-Z0-9_]+$/.test(s)?s:'SSH_CUSTODY_FAILED'));
 process.exitCode=2;
});
