// CST-DEV root-only manual gateway custody initialization.
// Creates a distinct receiver-only HMAC key. NEVER prints or exports it.
// No database, Owner OTP, reviewer, worker or runtime side effects.
import fs from 'node:fs';
import {randomBytes,createHash} from 'node:crypto';
const ROOT='/etc/ai-task/b00106-openclaw-review';
const GATEWAY=ROOT+'/gateway-hmac.key';
const SERVER=ROOT+'/server-review-hmac.key';
const RECEIPTS=ROOT+'/receipts';
const deny=s=>{throw Error('B00106_KEY_CUSTODY_'+s)};
function privateDir(p){
 if(!fs.existsSync(p))fs.mkdirSync(p,{mode:0o700});
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||
    (s.mode&0o777)!==0o700)deny('ROOT_DIRECTORY_REQUIRED');
}
function privateKey(p){
 const s=fs.lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.uid!==0||
    (s.mode&0o777)!==0o600)deny('ROOT_KEY_REQUIRED');
 const k=fs.readFileSync(p,'utf8').trim();
 if(!/^[A-Za-z0-9_-]{43}$/.test(k)||
    Buffer.from(k,'base64url').length!==32||
    Buffer.from(k,'base64url').toString('base64url')!==k)
  deny('KEY_FORMAT');
 return k;
}
function run(){
 if(process.getuid?.()!==0)deny('ROOT_ONLY');
 privateDir(ROOT);
 privateDir(RECEIPTS);
 if(process.argv[2]==='init'){
  if(!fs.existsSync(SERVER)){
   fs.writeFileSync(SERVER,randomBytes(32).toString('base64url')+'\n',
      {flag:'wx',mode:0o600});
  }
  privateKey(SERVER);
  console.log('B00106_VPS_SERVER_REVIEW_KEY_CUSTODY=PASS');
 }else if(process.argv[2]==='check'){
  const a=privateKey(SERVER),b=privateKey(GATEWAY);
  if(a===b)deny('DISTINCT_KEYS_REQUIRED');
  // SHA256 is for comparing an already high-entropy 256-bit random key
  // across the existing host-key-verified SSH channel; never print raw key.
  console.log('B00106_GATEWAY_KEY_SHA256='+createHash('sha256').update(b,'utf8').digest('hex'));
  console.log('B00106_VPS_DISTINCT_ROOT_KEYS=PASS');
 }else{deny('EXACT_SUBCOMMAND_REQUIRED')}
}
try{run()}catch{
 console.log('B00106_VPS_KEY_CUSTODY=NO_GO');process.exitCode=2;
}
