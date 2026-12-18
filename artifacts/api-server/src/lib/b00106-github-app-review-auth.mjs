// Optional CST-DEV-only GitHub App installation auth. No review evidence is
// cached here; only a narrowly scoped short-lived bearer credential.
import fs from 'node:fs/promises';
import {constants as FS} from 'node:fs';
import {createPrivateKey,sign} from 'node:crypto';

const API='https://api.github.com';
const REPO='Travelintrips/AI-Task-Hub';
const KEY_NAME='b00106-github-review-app-key';
const PERMISSIONS=Object.freeze({pull_requests:'read',checks:'read',metadata:'read'});
const fail=x=>{throw Error('B00106_RECOVERY_GITHUB_'+x)};
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,19}$/.test(x);
let cached,pending;

function config(){
 const e=process.env;
 const mode=e.B00106_GITHUB_APP_REVIEW_AUTH_ENABLED;
 if(mode===undefined||mode==='false')return null;
 if(mode!=='true'||e.APP_ENV!=='development'||e.NODE_ENV!=='development'||
  !id(e.B00106_GITHUB_APP_ID)||!id(e.B00106_GITHUB_APP_INSTALLATION_ID))
  fail('APP_CONFIG_DENIED');
 // The app container uses the fixed private mount; the root checkpoint uses
 // its systemd credential directory. No caller-selected arbitrary file.
 const dir=e.CREDENTIALS_DIRECTORY??'/run/credentials';
 if(!/^\/run\/credentials(?:\/[A-Za-z0-9_.@:-]{1,160})?$/.test(dir)||
    dir.endsWith('/.')||dir.endsWith('/..'))fail('APP_CONFIG_DENIED');
 return {appId:e.B00106_GITHUB_APP_ID,installationId:e.B00106_GITHUB_APP_INSTALLATION_ID,
  path:dir+'/'+KEY_NAME};
}
function identity(c){return JSON.stringify(c)}
async function jwt(c,now){
 let f,raw;
 try{
  f=await fs.open(c.path,FS.O_RDONLY|FS.O_NOFOLLOW);
  const st=await f.stat();
  if(!st.isFile()||st.uid!==process.geteuid?.()||st.nlink!==1||(st.mode&0o077)!==0||
     st.size<256||st.size>32768)fail('APP_KEY_CUSTODY_DENIED');
  raw=await f.readFile();
  if(raw.length!==st.size)fail('APP_KEY_CUSTODY_DENIED');
  const key=createPrivateKey(raw);
  if(key.asymmetricKeyType!=='rsa'||(key.asymmetricKeyDetails?.modulusLength??0)<2048)
   fail('APP_KEY_DENIED');
  const sec=Math.floor(now/1000);
  const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const input=b64({alg:'RS256',typ:'JWT'})+'.'+b64({iat:sec-60,exp:sec+540,iss:c.appId});
  return input+'.'+sign('RSA-SHA256',Buffer.from(input),key).toString('base64url');
 }catch(e){
  if(/^B00106_RECOVERY_GITHUB_APP_KEY_[A-Z_]+$/.test(e?.message??''))throw e;
  fail('APP_KEY_UNAVAILABLE');
 }finally{raw?.fill(0);if(f)await f.close().catch(()=>{})}
}
async function mint(c){
 const now=Date.now(),assertion=await jwt(c,now);
 let res;
 try{
  res=await fetch(API+'/app/installations/'+c.installationId+'/access_tokens',{
   method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
   headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
    'Content-Type':'application/json',Authorization:'Bearer '+assertion},
   body:JSON.stringify({repositories:['AI-Task-Hub'],permissions:PERMISSIONS})});
 }catch{fail('APP_TOKEN_UNAVAILABLE')}
 if(!res.ok)fail('APP_TOKEN_UNAVAILABLE');
 let x;
 try{const raw=await res.text();if(raw.length>262144)fail('APP_TOKEN_INVALID');x=JSON.parse(raw)}
 catch{fail('APP_TOKEN_INVALID')}
 const expiry=Date.parse(x?.expires_at),p=x?.permissions;
 if(typeof x?.token!=='string'||x.token.length<20||x.token.length>8192||
  !/^[A-Za-z0-9_.-]+$/.test(x.token)||
  !Number.isFinite(expiry)||expiry<=Date.now()+120000||expiry>now+3700000||
  !p||typeof p!=='object'||Array.isArray(p)||
  p.pull_requests!=='read'||p.checks!=='read'||
  Object.entries(p).some(([k,v])=>!Object.hasOwn(PERMISSIONS,k)||v!=='read')||
  !Array.isArray(x.repositories)||x.repositories.length!==1||x.repositories[0]?.full_name!==REPO)
  fail('APP_TOKEN_SCOPE_DENIED');
 return {token:x.token,expiry,identity:identity(c)};
}
export async function readB00106GithubAppReviewToken(){
 const c=config();
 if(!c){cached=undefined;return undefined;}
 const key=identity(c);
 if(cached?.identity===key&&cached.expiry>Date.now()+120000)return cached.token;
 if(pending?.identity===key){
  const value=await pending.promise;
  if(identity(config())!==key)fail('APP_CONFIG_CHANGED');
  return value.token;
 }
 const slot={identity:key,promise:mint(c)};
 pending=slot;
 try{
  const value=await slot.promise;
  if(identity(config())!==key)fail('APP_CONFIG_CHANGED');
  cached=value;
  return value.token;
 }finally{if(pending===slot)pending=undefined}
}
