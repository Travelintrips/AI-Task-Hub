// CST-DEV-only direct PostgreSQL observer driver. No claim, receipt,
 // result or ACK. Credentials are obtained ONLY from a root-owned systemd
 // LoadCredentialEncrypted mount and never serialized or logged.
import {readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {readB00106PostnativeDbFacts} from '../../artifacts/api-server/src/lib/b00106-postnative-independent-db-reader.mjs';
import {inspectB00106PreclaimState} from './b00106-postnative-preclaim-reader.mjs';
import {readB00106RenewedProducerApproval} from './b00106-postnative-approval-reader.mjs';
import {readB00106V2Status} from '../../artifacts/api-server/src/lib/b00106-postnative-v2-reader.mjs';
import {B00106_POSTNATIVE_READER_ROLE} from '../../artifacts/api-server/src/lib/b00106-postnative-reader-principal.mjs';

const DENY=x=>{throw Error('B00106_POSTNATIVE_DIRECT_READER_'+x)};
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const CREDENTIAL='ai-task-b00106-observer-dev-dsn';
const ROOT_CA='/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt';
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
/**
 * No injectable query callbacks: the production function creates its own
 * pg Client using the pinned direct hostname, SSL CA and rejectUnauthorized.
 * All reader queries execute in one BEGIN TRANSACTION READ ONLY and ROLLBACK.
 */
async function runVerifiedReadOnly(reader,{
 credentialsDirectory=process.env.CREDENTIALS_DIRECTORY,
 now=Date.now()
}={}){
 if(process.platform!=='linux'||process.geteuid?.()!==0||
    typeof credentialsDirectory!=='string'||
    !credentialsDirectory.startsWith('/run/credentials/')||
    !Number.isFinite(now))DENY('ROOT_SYSTEMD_CREDENTIAL_REQUIRED');
 const raw=await rootProtectedRead(join(credentialsDirectory,CREDENTIAL));
 const {host,port,user,password,database}=parsePinnedReaderDsn(raw.toString('utf8').trim());
 const ca=(await rootProtectedRead(ROOT_CA,{allowPublic:true})).toString('utf8');
 if(!ca.includes('-----BEGIN CERTIFICATE-----'))DENY('INVALID_CA');
 const {Client}=requireApi('pg');
 const c=new Client({host,port,user,password,database,
  ssl:{ca,rejectUnauthorized:true,servername:host},connectionTimeoutMillis:5000,
  query_timeout:5000});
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
