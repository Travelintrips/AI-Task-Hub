// CST-DEV B001-06: default-OFF root-only, one-shot signed ACK handoff.
// This is an explicit internal systemd command, NOT an HTTP route, timer,
// producer claim, model call or Owner PASS. Requires separately provisioned
// trusted DELL signatures, three public pins, two distinct direct-TLS logins.
// No credentials, keys, or installation are created here.
import {constants} from 'node:fs';
import {lstat,open,readFile,mkdir,readdir,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {canonicalJson,b006Admission} from
 '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from
 '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from
 '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {recordB00106SignedAckOnce} from
 '../../artifacts/api-server/src/lib/b00106-postnative-ack-once.mjs';
import {loadB00106PostnativeReceiverTrust} from
 '../../artifacts/api-server/src/lib/b00106-postnative-receiver-trust.mjs';
import {B00106_ACK_ORIGIN_ROOT} from
 '../../artifacts/api-server/src/lib/b00106-postnative-ack-origin-custody.mjs';
import {parsePinnedReaderDsn} from './b00106-postnative-direct-reader.mjs';

const DENY=x=>{throw Error('B00106_POSTNATIVE_ACK_HOST_'+x)};
export const B00106_ACK_HOST_TRANSFER='/etc/ai-task/b00106-postnative-ack-transfer';
export const B00106_ACK_HOST_JOURNAL='/etc/ai-task/b00106-postnative-ack-journal';
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const CA='/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt';
const READER_CRED='ai-task-b00106-observer-dev-dsn';
const WRITER_CRED='ai-task-b00106-ack-writer-dev-dsn';
const ROLE='ai_task_b00106_ack_writer_dev';
const requireApi=createRequire(new URL('../../artifacts/api-server/package.json',import.meta.url));
const sha=x=>createHash('sha256').update(x).digest('hex');
const exact=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const uuid=x=>typeof x==='string'&&
 /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
function pinnedWriterDsn(dsn){
 let url;try{url=new URL(dsn)}catch{DENY('ACK_WRITER_DSN_INVALID')}
 if(!['postgresql:','postgres:'].includes(url.protocol)||
   url.hostname!==HOST||url.port!=='5432'||url.pathname!=='/postgres'||
   decodeURIComponent(url.username)!==ROLE||
   url.password.length<1||url.hash||
   url.searchParams.size!==2||
   url.searchParams.get('sslmode')!=='verify-full'||
   url.searchParams.get('sslrootcert')!==CA)
  DENY('ACK_WRITER_CREDENTIAL_SCOPE_OR_TLS_INVALID');
 return Object.freeze({host:HOST,port:5432,database:'postgres',
  user:ROLE,password:decodeURIComponent(url.password)});
}
export {pinnedWriterDsn as parsePinnedB00106AckWriterDsn};
export function checkB00106AckHostBundle(bundle,now=Date.now()){
 if(!exact(bundle,['kind','version','environment','bridgeJobId',
  'sourceCommit','receiver','receivedAt','observed',
  'observerAttestation','receiverAttestation'])||
   bundle.kind!=='B00106_SIGNED_ACK_HOST_TRANSFER'||bundle.version!==1||
   bundle.environment!=='CST-DEV'||bundle.bridgeJobId!==B006_RECLAIM_BRIDGE||
   bundle.sourceCommit!==POSTNATIVE_SOURCE||
   typeof bundle.receiver!=='string'||!(/^[a-z0-9_.:-]{3,120}$/i).test(bundle.receiver)||
   ['gpt02-dev','gpt02-dev-recovery','OWNER','postgres','supabase_admin'].includes(bundle.receiver)||
   typeof bundle.receivedAt!=='string'||!Number.isSafeInteger(now)||
   !Number.isFinite(Date.parse(bundle.receivedAt))||
   new Date(bundle.receivedAt).toISOString()!==bundle.receivedAt||
   Date.parse(bundle.receivedAt)>now+5000||
   now-Date.parse(bundle.receivedAt)>30000||
   !exact(bundle.observed,['solve','execute'])||
   !exact(bundle.observerAttestation,['claims','signature'])||
   !exact(bundle.receiverAttestation,['claims','signature'])||
   bundle.observerAttestation.claims?.receiver!==bundle.receiver||
   bundle.receiverAttestation.claims?.receiver!==bundle.receiver||
   bundle.observerAttestation.claims?.resultReceiptId!==
    bundle.receiverAttestation.claims?.resultReceiptId||
   !uuid(bundle.observerAttestation.claims?.resultReceiptId))
  DENY('BUNDLE_SCOPE_OR_FRESHNESS_INVALID');
 return Object.freeze({receiver:bundle.receiver,
  observed:structuredClone(bundle.observed),
  observerAttestation:structuredClone(bundle.observerAttestation),
  receiverAttestation:structuredClone(bundle.receiverAttestation),
  receivedAt:bundle.receivedAt});
}
function liveEnabled(){
 const e=process.env;
 return process.platform==='linux'&&process.geteuid?.()===0&&
  e.NODE_ENV==='development'&&e.APP_ENV==='development'&&
  e.AI_TASK_DEV_B00106_POSTNATIVE_ACK_HOST_EXECUTE==='true'&&
  e.AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED==='true'&&
  e.AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED==='true'&&
  e.AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED==='true'&&
  e.AI_TASK_DEV_B00106_POSTNATIVE_ORIGIN_ENABLED==='true'&&
  b006Admission(e)?.sourceCommit===POSTNATIVE_SOURCE;
}
async function strictDir(path,uid=0){
 let st;try{st=await lstat(path)}catch{DENY('DIRECTORY_NOT_PROVISIONED')}
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==uid||
    (st.mode&0o7777)!==0o700||await realpath(path)!==path)
   DENY('UNTRUSTED_DIRECTORY');
}
async function strictFile(path,uid=0,max=524288,publicFile=false){
 let fd;try{fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW)}
 catch{DENY('PROTECTED_FILE_MISSING')}
 try{
  const st=await fd.stat();
  if(!st.isFile()||st.nlink!==1||st.uid!==uid||
    (!publicFile&&![0o400,0o600].includes(st.mode&0o7777))||
    (publicFile&&(st.mode&0o022)!==0)||
    st.size<2||st.size>max)
   DENY('UNTRUSTED_FILE');
  const b=await fd.readFile();
  const after=await fd.stat();
  if(after.ino!==st.ino||after.size!==st.size||after.mtimeMs!==st.mtimeMs||
    b.length!==st.size)
   DENY('FILE_CHANGED_DURING_READ');
  return b;
 }finally{await fd.close()}
}
async function readBundle(){
 await strictDir(B00106_ACK_HOST_TRANSFER);
 const items=await readdir(B00106_ACK_HOST_TRANSFER);
 if(items.length!==1||items[0]!=='signed-ack-input.json')
  DENY('EXACT_SIGNED_TRANSFER_FILE_REQUIRED');
 const b=await strictFile(join(B00106_ACK_HOST_TRANSFER,'signed-ack-input.json'));
 let value;try{value=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(b))}
 catch{DENY('BUNDLE_JSON_INVALID')}
 if(!b.equals(Buffer.from(canonicalJson(value)+'\n','utf8')))
  DENY('BUNDLE_NOT_CANONICAL');
 return value;
}
async function originPreflight(){
 // Refuse a one-shot attempt when the independent public trust and signed
 // DELL evidence have not even been provisioned. This does NOT authorize
 // the origin; the real signer/DB comparison is performed inside the writer.
 const trust=loadB00106PostnativeReceiverTrust();
 if(trust?.source!=='root-owned-fixed-receiver-manifest'||
    trust.environment!=='CST-DEV'||trust.keysArePublicOnly!==true||
    trust.releaseDecision!=='NO_GO')
  DENY('INDEPENDENT_RECEIVER_TRUST_NOT_INSTALLED');
 await strictDir(B00106_ACK_ORIGIN_ROOT);
 const names=(await readdir(B00106_ACK_ORIGIN_ROOT)).sort();
 if(names.join('|')!==[
   'origin-fingerprints.json','origin-public.pem','sealed-origin.json'
  ].sort().join('|'))
  DENY('INDEPENDENT_ORIGIN_CUSTODY_NOT_INSTALLED');
 for(const name of names)
  await strictFile(join(B00106_ACK_ORIGIN_ROOT,name),0,16384);
}
async function credentials(){
 const root=process.env.CREDENTIALS_DIRECTORY;
 if(typeof root!=='string'||!root.startsWith('/run/credentials/')||
   root.includes('..')||await realpath(root)!==root)
  DENY('ROOT_SYSTEMD_CREDENTIALS_REQUIRED');
 const rawWriter=(await strictFile(join(root,WRITER_CRED),0,32768)).toString('utf8').trim();
 const rawReader=(await strictFile(join(root,READER_CRED),0,32768)).toString('utf8').trim();
 const writer=pinnedWriterDsn(rawWriter),reader=parsePinnedReaderDsn(rawReader);
 const ca=(await strictFile(CA,0,32768,true)).toString('utf8');
 if(!ca.includes('-----BEGIN CERTIFICATE-----'))DENY('PINNED_CA_INVALID');
 return {writer,reader,ca};
}
async function openClients(){
 const {writer,reader,ca}=await credentials();
 const {Client}=requireApi('pg');
 const make=cfg=>new Client({...cfg,
   ssl:{ca,rejectUnauthorized:true,servername:HOST},
   connectionTimeoutMillis:5000,query_timeout:7000});
 const w=make(writer),r=make(reader);
 try{await w.connect();await r.connect();return {writerClient:w,readerClient:r}}
 catch{
  await w.end().catch(()=>{});await r.end().catch(()=>{});
  DENY('DIRECT_TWO_ROLE_TLS_CONNECT_FAILED');
 }
}
async function writeIntent(parent,uid,bundle){
 await strictDir(parent,uid);
 const path=join(parent,B006_RECLAIM_BRIDGE);
 try{await mkdir(path,{mode:0o700})}
 catch(e){if(e?.code==='EEXIST')DENY('ONCE_ALREADY_ATTEMPTED_MANUAL_RECONCILE');throw e}
 await strictDir(path,uid);
 const intent=Buffer.from(canonicalJson({
  kind:'B00106_SIGNED_ACK_ONE_SHOT_INTENT',version:1,
  environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,
  signedBundleSha256:sha(Buffer.from(canonicalJson(bundle)+'\n','utf8')),
  startedAt:new Date().toISOString(),releaseDecision:'NO_GO',
  grantsAck:false,grantsClaim:false,grantsExecution:false
 })+'\n','utf8');
 const fd=await open(join(path,'intent.json'),constants.O_WRONLY|
  constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{await fd.writeFile(intent);await fd.sync()}finally{await fd.close()}
 for(const dir of [path,parent]){
  const handle=await open(dir,constants.O_DIRECTORY|constants.O_RDONLY|constants.O_NOFOLLOW);
  try{await handle.sync()}finally{await handle.close()}
 }
 return sha(intent);
}
/** Single explicit attempt. A lost COMMIT remains UNKNOWN, never auto-retry. */
export async function executeB00106SignedAckHostOnce({testHooks}={}){
 const synthetic=!!testHooks;
 if(synthetic&&process.env.NODE_TEST_CONTEXT!=='child-v8')
  DENY('TEST_HOOKS_DENIED');
 if(!synthetic&&!liveEnabled())DENY('HOST_ACK_DEFAULT_OFF');
 const now=testHooks?.now??Date.now();
 const load=testHooks?.loadBundle??readBundle;
 const bundle=await load();
 const verified=checkB00106AckHostBundle(bundle,now);
 const trust=testHooks?.preflightTrust??originPreflight;
 await trust();
 const opener=testHooks?.openClients??openClients;
 const clients=await opener();
 let result;
 try{
  if(!clients||clients.writerClient===clients.readerClient||
     typeof clients.writerClient?.query!=='function'||
     typeof clients.readerClient?.query!=='function')
   DENY('TWO_SEPARATE_WRITER_READER_CLIENTS_REQUIRED');
  const root=testHooks?.journalRoot??B00106_ACK_HOST_JOURNAL;
  const uid=synthetic?process.getuid():0;
  await writeIntent(root,uid,bundle);
  const commit=testHooks?.record??recordB00106SignedAckOnce;
  result=await commit({
   client:clients.writerClient,readerClient:clients.readerClient,
   receiver:verified.receiver,observed:verified.observed,
   observerAttestation:verified.observerAttestation,
   receiverAttestation:verified.receiverAttestation,
   now
  });
  if(result?.kind!=='B00106_POSTNATIVE_SIGNED_ACK_RECORDED'||
     !uuid(result.ackReceiptId)||!uuid(result.resultReceiptId)||
     result.bridgeStatus!=='COMPLETED'||
     result.batchStatusUnchanged!=='FAILED'||
     result.ownerAccepted!==false||result.releaseDecision!=='NO_GO'||
     result.grantsExecution!==false)
   DENY('UNVERIFIED_RESULT_RECONCILE_REQUIRED');
  return Object.freeze({
   kind:'B00106_SIGNED_ACK_HOST_RECEIPT',
   bridgeJobId:B006_RECLAIM_BRIDGE,ackReceiptId:result.ackReceiptId,
   resultReceiptId:result.resultReceiptId,bridgeStatus:'COMPLETED',
   batchStatusUnchanged:'FAILED',ownerAccepted:false,
   ackAttempts:1,replayAllowed:false,
   grantsClaim:false,grantsExecution:false,grantsResult:false,
   releaseDecision:'NO_GO'
  });
 }finally{
  await clients?.writerClient?.end?.().catch(()=>{});
  await clients?.readerClient?.end?.().catch(()=>{});
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==3||process.argv[2]!=='ack-once')
   DENY('EXPLICIT_ACK_ONCE_MODE_REQUIRED');
  const out=await executeB00106SignedAckHostOnce();
  console.log(JSON.stringify(out));
 }catch(e){
  const x=e?.message??'';
  console.error(JSON.stringify({kind:'B00106_SIGNED_ACK_HOST_NO_GO',
   reason:/^B00106_[A-Z0-9_]+$/.test(x)?x:'RECONCILIATION_REQUIRED',
   noRetry:true}));
  process.exitCode=2;
 }
}
