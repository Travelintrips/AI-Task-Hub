// CST-DEV-only direct PostgreSQL observer driver. No claim, receipt,
// result or ACK. Credentials are obtained ONLY from a root-owned systemd
// LoadCredentialEncrypted mount and never serialized or logged.
import {readFile,lstat,open,realpath} from 'node:fs/promises';
import {constants as FS} from 'node:fs';
import {join,posix,dirname} from 'node:path';
import {createRequire} from 'node:module';
import {createHash,X509Certificate} from 'node:crypto';
import {TLSSocket,checkServerIdentity} from 'node:tls';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {readB00106PostnativeDbFacts} from '../../artifacts/api-server/src/lib/b00106-postnative-independent-db-reader.mjs';
import {inspectB00106PreclaimState} from './b00106-postnative-preclaim-reader.mjs';
import {readB00106RenewedProducerApproval} from './b00106-postnative-approval-reader.mjs';
import {readB00106V2Status} from '../../artifacts/api-server/src/lib/b00106-postnative-v2-reader.mjs';
import {B00106_POSTNATIVE_READER_ROLE,requireB00106DedicatedReaderPrincipal}
 from '../../artifacts/api-server/src/lib/b00106-postnative-reader-principal.mjs';

const DENY=x=>{throw Error('B00106_POSTNATIVE_DIRECT_READER_'+x)};
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const CREDENTIAL='ai-task-b00106-observer-dev-dsn';
const ROOT_CA='/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt';
const IDLE_SQL='SELECT current_database()::text AS database_name';
const requireApi=createRequire(new URL('../../artifacts/api-server/package.json',import.meta.url));

export function parsePinnedReaderDsn(dsn){
 let u;try{u=new URL(dsn)}catch{DENY('BAD_DSN')}
 if(!['postgresql:','postgres:'].includes(u.protocol)||
   u.hostname!==HOST||u.port!=='5432'||u.pathname!=='/postgres'||
   decodeURIComponent(u.username)!==B00106_POSTNATIVE_READER_ROLE||
   !u.password||u.searchParams.size!==2||
   u.searchParams.get('sslmode')!=='verify-full'||
   u.searchParams.get('sslrootcert')!==ROOT_CA||
   u.hash||u.username.includes('@'))
   DENY('NOT_EXACT_CST_DEV_DIRECT_TLS_READER');
 return Object.freeze({host:HOST,port:5432,
   user:B00106_POSTNATIVE_READER_ROLE,database:'postgres',
   password:decodeURIComponent(u.password)});
}
async function rootProtectedRead(path,{allowPublic=false}={}){
 const s=await lstat(path);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.uid!==0||
   (!allowPublic && (s.mode&0o777)!==0o400 &&
    (s.mode&0o777)!==0o600)||
   (allowPublic&&(s.mode&0o022)!==0)||
   s.size<1||s.size>32768)DENY('UNSAFE_CREDENTIAL_OR_CA');
 return await readFile(path);
}
// The new idle export additionally protects every ancestor and reads through
// a no-follow descriptor. The existing legacy wrapper keeps its prior policy.
async function strictRootProtectedRead(path,{allowPublic=false}={}){
 if(posix.normalize(path)!==path||await realpath(path)!==path)
  DENY('NONCANONICAL_CREDENTIAL_OR_CA');
 for(let parent=dirname(path);;parent=dirname(parent)){
  const s=await lstat(parent);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0||
     await realpath(parent)!==parent)DENY('UNSAFE_ROOT_CONTROLLED_ANCESTOR');
  if(parent==='/')break;
 }
 const valid=s=>s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.uid===0&&
  (allowPublic?(s.mode&0o022)===0:[0o400,0o600].includes(s.mode&0o777))&&
  s.size>=1&&s.size<=32768;
 const same=(a,b)=>['dev','ino','size','mtimeMs','ctimeMs'].every(key=>a[key]===b[key]);
 const before=await lstat(path);
 if(!valid(before))DENY('UNSAFE_CREDENTIAL_OR_CA');
 let handle,failure;
 try{
  handle=await open(path,FS.O_RDONLY|FS.O_NOFOLLOW);
  const initial=await handle.stat();
  if(!valid(initial)||!same(before,initial))DENY('CREDENTIAL_OR_CA_CHANGED');
  const buffer=Buffer.alloc(32769);let used=0;
  while(used<buffer.length){
   const {bytesRead}=await handle.read(buffer,used,buffer.length-used,used);
   if(!Number.isInteger(bytesRead)||bytesRead<0||bytesRead>buffer.length-used)
    DENY('BOUNDED_CREDENTIAL_READ_REQUIRED');
   if(bytesRead===0)break;
   used+=bytesRead;
  }
  const after=await handle.stat(),current=await lstat(path);
  if(used!==initial.size||!valid(after)||!valid(current)||!same(initial,after)||
     !same(initial,current)||await realpath(path)!==path)DENY('CREDENTIAL_OR_CA_CHANGED');
  return buffer.subarray(0,used);
 }catch(error){failure=error;throw error}
 finally{
  if(handle)try{await handle.close()}catch{
   if(failure)failure.credentialDescriptorCloseFailed=true;
   else DENY('CREDENTIAL_DESCRIPTOR_CLOSE_FAILED');
  }
 }
}
// The existing connector retains its one requireApi('pg') / new Client site.
// Stronger CA/peer admission applies only to the new idle-client export.
async function createObserverClient({
 credentialsDirectory=process.env.CREDENTIALS_DIRECTORY,now=Date.now()
}={},strict=false){
 if(process.platform!=='linux'||process.geteuid?.()!==0||
    typeof credentialsDirectory!=='string'||
    !credentialsDirectory.startsWith('/run/credentials/')||
    !Number.isFinite(now))DENY('ROOT_SYSTEMD_CREDENTIAL_REQUIRED');
 if(strict&&(credentialsDirectory==='/run/credentials/'||
    posix.normalize(credentialsDirectory)!==credentialsDirectory))
  DENY('ROOT_SYSTEMD_CREDENTIAL_REQUIRED');
 const protectedRead=strict?strictRootProtectedRead:rootProtectedRead;
 const raw=await protectedRead(join(credentialsDirectory,CREDENTIAL));
 const {host,port,user,password,database}=parsePinnedReaderDsn(raw.toString('utf8').trim());
 const ca=(await protectedRead(ROOT_CA,{allowPublic:true})).toString('utf8');
 if(!ca.includes('-----BEGIN CERTIFICATE-----'))DENY('INVALID_CA');
 let trust;
 if(strict){
  // Reuse the independently pinned public CA and peer-chain verifier. This
  // import cannot create a writer: its connect function is never called here.
  trust=await import('../../artifacts/api-server/src/lib/b00106-v2-event13-tls-client.mjs');
  let cert;try{cert=new X509Certificate(ca)}catch{DENY('INDEPENDENT_PINNED_CA_REQUIRED')}
  if((ca.match(/-----BEGIN CERTIFICATE-----/g)||[]).length!==1||
     (ca.match(/-----END CERTIFICATE-----/g)||[]).length!==1||
     createHash('sha256').update(cert.raw).digest('hex')!==trust.B00106_DEV_SUPABASE_ROOT_CA_DER_SHA256||
     !cert.ca||!cert.checkIssued(cert)||!cert.verify(cert.publicKey)||
     !Number.isFinite(Date.parse(cert.validFrom))||Date.parse(cert.validFrom)>Date.now()||
     !Number.isFinite(Date.parse(cert.validTo))||Date.parse(cert.validTo)<=Date.now())
   DENY('INDEPENDENT_PINNED_CA_REQUIRED');
 }
 const {Client}=requireApi('pg');
 const client=new Client({host,port,user,password,database,
  ssl:{ca,rejectUnauthorized:true,servername:host,...(strict?{minVersion:'TLSv1.2'}:{})},
  connectionTimeoutMillis:5000,query_timeout:5000});
 return {client,trust};
}
function requireObserverTls(client,trust){
 const p=client.connectionParameters,s=client.connection?.stream;
 if(!p||p.host!==HOST||p.port!==5432||p.database!=='postgres'||
    p.user!==B00106_POSTNATIVE_READER_ROLE||p.ssl?.rejectUnauthorized!==true||
    p.ssl.servername!==HOST||p.ssl.checkServerIdentity!==undefined||
    !(s instanceof TLSSocket)||s.encrypted!==true||s.authorized!==true||
    s.destroyed===true||!['TLSv1.2','TLSv1.3'].includes(s.getProtocol())||
    !s.getPeerCertificate()?.raw||checkServerIdentity(HOST,s.getPeerCertificate())!==undefined||
    !trust.hasB00106PinnedDevPeerChain(s.getPeerCertificate(true)))
  DENY('AUTHENTICATED_PINNED_TLS_REQUIRED');
}
async function queryWithStatus(client,sql,command,expectedStatus){
 const connection=client.connection;
 if(typeof connection?.on!=='function'||typeof connection.removeListener!=='function')
  DENY('BACKEND_STATUS_REQUIRED');
 let status;const listener=message=>{status=message?.status};
 connection.on('readyForQuery',listener);
 let result;try{result=await client.query(sql)}
 finally{connection.removeListener('readyForQuery',listener)}
 if(result?.command!==command||status!==expectedStatus)DENY('TRANSACTION_STATE_NOT_CONFIRMED');
 return result;
}
function requireNewClientOptions(options){
 if(!options||typeof options!=='object'||Array.isArray(options)||
    ![Object.prototype,null].includes(Object.getPrototypeOf(options))||
    Object.keys(options).some(key=>key!=='credentialsDirectory')||
    !Object.values(Object.getOwnPropertyDescriptors(options)).every(d=>'value' in d))
  DENY('EXACT_OBSERVER_OPTIONS_REQUIRED');
}
async function closeFailedObserver(client,error){
 let timer;
 const ended=Promise.resolve().then(()=>client.end()).then(()=>true,()=>false);
 const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve('timeout'),1000)});
 let outcome;try{outcome=await Promise.race([ended,deadline])}finally{clearTimeout(timer)}
 if(outcome===true)return;
 error.observerCloseFailed=true;
 if(outcome==='timeout')error.observerCloseTimedOut=true;
 const stream=client.connection?.stream;
 if(typeof stream?.destroy==='function'){
  error.observerConnectionDestroyRequested=true;
  try{stream.destroy();error.observerConnectionDestroyed=stream.destroyed===true}
  catch{error.observerConnectionDestroyFailed=true}
 }
}
/**
 * Default-OFF, fresh dedicated observer client for the fixed event13 adapter.
 * A short READ ONLY principal check is rolled back and protocol status I is
 * required before handoff. The adapter owns all later transactions and checks.
 * The caller MUST exclusively own this client, observe its standard error
 * event, and end it in finally. This creates no snapshot or live authority.
 * There is no public client/query/filesystem injection option.
 */
export async function connectAuthenticatedB00106ObserverClient(options={}){
 if(process.env.APP_ENV!=='development'||
    process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')
  DENY('IDLE_CLIENT_DEFAULT_OFF');
 if(process.env.NODE_ENV==='test'||process.env.NODE_TEST_CONTEXT!==undefined||
    process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED!==undefined||
    process.env.B00106_LINUX_OS_FIXTURE_ENABLED!==undefined)
  DENY('LIVE_OBSERVER_FIXTURE_CONTEXT_FORBIDDEN');
 requireNewClientOptions(options);
 let client,begun=false,firstIdleError,idleFailed=false;
 const rememberError=error=>{if(!idleFailed){idleFailed=true;firstIdleError=error instanceof Error?
  error:Error('B00106_POSTNATIVE_DIRECT_READER_IDLE_CONNECTION_FAILED')}};
 const requireHealthy=()=>{if(idleFailed)throw firstIdleError};
 try{
  let trust;({client,trust}=await createObserverClient(options,true));
  if(typeof client.connect!=='function'||typeof client.query!=='function'||
     typeof client.end!=='function'||typeof client.on!=='function')
   DENY('OBSERVER_CLIENT_INTERFACE_REQUIRED');
  // Retain the first idle error through handoff; other standard error listeners
  // still receive the same event. Never print credentials or driver errors here.
  client.on('error',rememberError);
  await client.connect();requireHealthy();requireObserverTls(client,trust);
  const idle=await queryWithStatus(client,IDLE_SQL,'SELECT','I');requireHealthy();
  if(idle.rowCount!==1||idle.rows?.length!==1||idle.rows[0].database_name!=='postgres')
   DENY('EXACT_IDLE_DATABASE_REQUIRED');
  await queryWithStatus(client,'BEGIN TRANSACTION READ ONLY','BEGIN','T');begun=true;requireHealthy();
  const principal=await requireB00106DedicatedReaderPrincipal(client);requireHealthy();
  if(principal.role!==B00106_POSTNATIVE_READER_ROLE||principal.readOnly!==true||
     principal.tlsVerified!==true||principal.tableAccessVerified!==true||
     principal.dbEventProofVerified!==false||principal.releaseDecision!=='NO_GO'||
     ['grantsClaim','grantsExecution','grantsResult','grantsAck'].some(key=>principal[key]!==false))
   DENY('OBSERVER_PRINCIPAL_GUARD_UNEXPECTED');
  await queryWithStatus(client,'ROLLBACK','ROLLBACK','I');begun=false;requireHealthy();
  requireObserverTls(client,trust);
  return client;
 }catch(cause){
  const error=Error('B00106_POSTNATIVE_DIRECT_READER_AUTHENTICATED_OBSERVER_NOT_READY',{cause});
  if(client){
   if(begun)try{await queryWithStatus(client,'ROLLBACK','ROLLBACK','I')}
    catch{error.observerRollbackFailed=true}
   if(typeof client.end==='function')await closeFailedObserver(client,error);
  }
  throw error;
 }
}
/**
 * Legacy readers retain their existing read-only transaction and byte result.
 * They do not use the stronger idle-client export or its activation gate.
 */
async function runVerifiedReadOnly(reader,{
 credentialsDirectory=process.env.CREDENTIALS_DIRECTORY,now=Date.now()
}={}){
 const {client:c}=await createObserverClient({credentialsDirectory,now});
 let begun=false;
 try{
  await c.connect();
  await c.query('BEGIN TRANSACTION READ ONLY');
  begun=true;
  const facts=await reader(c,{now});
  return canonicalBytes(facts);
 }finally{
  if(begun)await c.query('ROLLBACK').catch(()=>{});
  await c.end().catch(()=>{});
 }
}

export async function readAuthenticatedB00106DbFacts(options={}){
 return runVerifiedReadOnly(readB00106PostnativeDbFacts,options);
}
export async function readAuthenticatedB00106PreclaimState(options={}){
 return runVerifiedReadOnly(inspectB00106PreclaimState,options);
}
export async function readAuthenticatedB00106RenewedProducerApproval(options={}){
 return runVerifiedReadOnly(readB00106RenewedProducerApproval,options);
}
// CST-DEV v2 is status-only. No receipt, claim or approval is produced.
export async function readAuthenticatedB00106V2Status(options={}){
 return runVerifiedReadOnly(readB00106V2Status,options);
}
