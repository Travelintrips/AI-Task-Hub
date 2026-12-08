// CST-DEV root-only, zero-write preflight BEFORE any paid/OpenClaw call.
// Verify host checkout's actual pg dependency, separate signing keys,
// pinned CA, scoped nonce role and live authenticated direct-TLS readiness.
import fs from 'node:fs';
import {createHash,X509Certificate} from 'node:crypto';
import {TLSSocket} from 'node:tls';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {preflightB00106OwnerReviewManifestPublication}
 from '../../artifacts/api-server/src/lib/b00106-owner-review-host-manifest.mjs';
const REPO='/root/apps/ai-task/development';
const TRUST='/etc/ai-task/b00106-openclaw-review';
const CUSTODY='/etc/ai-task/b00106-owner-db-credentials';
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const ROLE='ai_task_b00106_openclaw_review_login_dev';
const ROOT_CA='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa';
const deny=s=>{throw Error('B00106_HOST_READINESS_'+s)};
function protectedDir(p){
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||
  (s.mode&0o777)!==0o700)deny('PRIVATE_DIRECTORY_REQUIRED');
}
function privateFile(p){
 const s=fs.lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.uid!==0||
  (s.mode&0o777)!==0o600)deny('PRIVATE_FILE_REQUIRED');
 return fs.readFileSync(p,'utf8').trim();
}
async function main(){
 if(process.getuid?.()!==0||process.argv.length!==3||
   !/^[a-f0-9]{40}$/.test(process.argv[2]))
  deny('ROOT_AND_EXACT_SHA_REQUIRED');
 const current=execFileSync('git',['rev-parse','HEAD'],
  {cwd:REPO,encoding:'utf8',timeout:5000}).trim();
 if(current!==process.argv[2])deny('STALE_SOURCE_SHA');
 const dirty=execFileSync('git',['status','--porcelain=v1','--untracked-files=all'],
  {cwd:REPO,encoding:'utf8',timeout:5000});
 if(dirty.trim())deny('DIRTY_WORKTREE');
 // Host-side, not just the Docker image, must have the pinned lockfile's pg.
 const fromApi=createRequire(REPO+'/artifacts/api-server/package.json');
 const pgMeta=fromApi('pg/package.json');
 if(pgMeta.version!=='8.20.0')deny('LOCKED_PG_PACKAGE_NOT_INSTALLED');
 const pg=fromApi('pg');
 if(typeof pg.Client!=='function')deny('PG_CLIENT_UNAVAILABLE');
 const modulePath=REPO+'/artifacts/api-server/src/lib/b00106-single-review-tls-connector.mjs';
 const linked=await import(pathToFileURL(modulePath).href);
 if(typeof linked.createB00106SingleReviewTlsNonceConsumer!=='function')
  deny('SOURCE_CONNECTOR_NOT_LOADABLE');
 protectedDir(TRUST);protectedDir(TRUST+'/receipts');
 protectedDir(CUSTODY);
 const gateway=privateFile(TRUST+'/gateway-hmac.key');
 const server=privateFile(TRUST+'/server-review-hmac.key');
 const validKey=s=>/^[A-Za-z0-9_-]{43}$/.test(s)&&
  Buffer.from(s,'base64url').length===32&&
  Buffer.from(s,'base64url').toString('base64url')===s;
 if(gateway===server||!validKey(gateway)||!validKey(server))
  deny('INDEPENDENT_SIGNING_KEYS_REQUIRED');
 // Explicit active-review publication must have correct root custody and
 // matching server/OTP HMAC BEFORE the one OpenClaw model invocation.
 if(process.env.B00106_PUBLISH_OWNER_REVIEW_ENABLED==='true')
  preflightB00106OwnerReviewManifestPublication({
   serverReviewSecretBase64url:server});
 const cfg=JSON.parse(privateFile(CUSTODY+'/b00106-nonce-login.json'));
 if(cfg.project!=='xssrfshdrtdfupgqwfdw'||cfg.role!==ROLE||
    cfg.host!==HOST||cfg.port!==5432||cfg.database!=='postgres'||
    typeof cfg.password!=='string'||cfg.password.length<16)
  deny('DEDICATED_DB_LOGIN_CUSTODY_REQUIRED');
 const caPem=fs.readFileSync('/etc/ssl/certs/cst-dev-supabase-root.crt','utf8');
 const cert=new X509Certificate(caPem);
 if(createHash('sha256').update(cert.raw).digest('hex')!==ROOT_CA)
  deny('SUPABASE_CA_PIN');
 const client=new pg.Client({host:HOST,port:5432,database:'postgres',
  user:ROLE,password:cfg.password,
  ssl:{ca:caPem,rejectUnauthorized:true,servername:HOST,minVersion:'TLSv1.2'},
  connectionTimeoutMillis:6000,query_timeout:7000,
  application_name:'b00106-ssh-gateway-preflight-readonly'});
 try{
  await client.connect();
  const socket=client.connection?.stream;
  if(!(socket instanceof TLSSocket)||!socket.authorized||!socket.encrypted||
     socket.destroyed)deny('AUTHENTICATED_TLS_REQUIRED');
  const row=(await client.query(
   "SELECT current_user AS actor,session_user AS login,"+
   "(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,"+
   "has_any_column_privilege(current_user,"+
   "'ai_task_bridge.b00106_openclaw_review_consumptions','INSERT') AS ins,"+
   "has_table_privilege(current_user,"+
   "'ai_task_bridge.b00106_openclaw_review_consumptions','SELECT') AS sel")).rows[0];
  if(row?.actor!==ROLE||row?.login!==ROLE||row?.tls!==true||
    row?.ins!==true||row?.sel!==false)
   deny('DEDICATED_ROLE_GRANTS_REQUIRED');
 }finally{await client.end().catch(()=>{})}
 console.log('B00106_VPS_HOST_DEPENDENCIES_AND_TLS=PASS');
 console.log('NO_NONCE_INSERT_NO_OTP_NO_WORKER=TRUE');
}
main().catch(()=>{
 console.log('B00106_VPS_HOST_DEPENDENCIES_AND_TLS=NO_GO');
 process.exitCode=2;
});
