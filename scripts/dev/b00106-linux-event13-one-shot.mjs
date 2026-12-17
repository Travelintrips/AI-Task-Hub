#!/usr/bin/env node
// Dormant, fixed B001-06 caller. No pg connector, signing implementation,
// installation, role activation, OTP, worker, or automatic retry is provided here.
// A trusted systemd launcher must use LoadCredentialEncrypted. The decrypted
// mount metadata cannot itself prove which encryption directive the launcher used.
import {constants,openSync,closeSync,fstatSync,lstatSync,readFileSync,realpathSync,
 readdirSync,existsSync} from 'node:fs';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire,isBuiltin} from 'node:module';
import {createHash,randomUUID} from 'node:crypto';
import {hostname} from 'node:os';

const SELF=fileURLToPath(import.meta.url),REPO=resolve(dirname(SELF),'../..');
const LIB='artifacts/api-server/src/lib/';
const READER='scripts/dev/b00106-postnative-direct-reader.mjs';
const WRITER=LIB+'b00106-v2-event13-tls-client.mjs';
const ADAPTER=LIB+'b00106-v2-linux-fixed-db-adapter.mjs';
const ENROLLMENT=LIB+'b00106-v2-linux-enrollment.mjs';
const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
const WRITER_ROLE='ai_task_b00106_v2_custodian_event_writer_dev';
// Proposed new credential ID; this source does not install or provision it.
const WRITER_CREDENTIAL='ai-task-b00106-v2-event13-writer-settings';
const FIXTURE_OPTIN='DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY';
const PORTS=['connectObserver','connectWriter','preflight','admit','execute','readback','discard'];
const fail=reason=>{throw Error('B00106_EVENT13_ONESHOT_'+reason)};
const sha=value=>createHash('sha256').update(value).digest('hex');
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&
 new Date(value).toISOString()===value;
function exact(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value)||
  Object.getPrototypeOf(value)!==Object.prototype||Object.getOwnPropertySymbols(value).length||
  Object.keys(value).sort().join('|')!==keys.slice().sort().join('|')||
  !Object.values(Object.getOwnPropertyDescriptors(value)).every(d=>'value' in d))fail('EXACT_OPTIONS_REQUIRED');
 return value;
}
function contextOf(credentialDeadline){
 const start=Date.now()-1000;
 if(!iso(credentialDeadline)||Date.parse(credentialDeadline)<start+120000)
  fail('FINITE_CREDENTIAL_DEADLINE_REQUIRED');
 return Object.freeze({operationId:randomUUID(),notBefore:new Date(start).toISOString(),
  expiresAt:new Date(start+120000).toISOString(),credentialDeadline});
}
function productionGate(args){
 if(args.length!==3||args[0]!=='--run-one-event13'||args[1]!=='--credential-deadline')
  fail('EXACT_COMMAND_REQUIRED');
 if(process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development'||
  ['B00106_EVENT13_WRITER_CONNECT_ENABLED','B00106_LINUX_FIXED_DB_ADAPTER_ENABLED',
   'B00106_LINUX_OS_ADMISSION_ENABLED'].some(k=>process.env[k]!=='true'))fail('INERT_DEFAULT_OFF');
 if(process.env.NODE_TEST_CONTEXT!==undefined||process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED!==undefined||
  process.env.B00106_LINUX_OS_FIXTURE_ENABLED!==undefined)fail('LIVE_FIXTURE_CONTEXT_FORBIDDEN');
 if(process.platform!=='linux'||process.getuid?.()!==0||process.geteuid?.()!==0||
  process.getgid?.()!==0||process.getegid?.()!==0||hostname()!=='srv1792369')fail('FIXED_ROOT_HOST_REQUIRED');
 if(!/^24\./.test(process.versions.node))fail('NODE24_REQUIRED');
 // The launcher is trusted. These checks reject inherited loader settings;
 // they cannot undo arbitrary code already preloaded before this module began.
 if(process.execArgv.length||Object.keys(process.env).some(k=>
  /^(?:NODE_OPTIONS|NODE_PATH|NODE_PG_|PG|LD_|DYLD_|PYTHONPATH$|PYTHONHOME$)/.test(k)))
  fail('STERILE_LAUNCH_REQUIRED');
 contextOf(args[2]);
 return args[2];
}
function protectedPath(path,directory=false){
 if(!path.startsWith('/')||realpathSync(path)!==path)fail('ROOT_CONTROLLED_PATH_REQUIRED');
 for(let current=path;;current=dirname(current)){
  const s=lstatSync(current),sticky=['/tmp','/var/tmp'].includes(current)&&(s.mode&0o1000)!==0;
  if(s.uid!==0||s.gid!==0||s.isSymbolicLink()||
   (current!==path||directory?!s.isDirectory():!s.isFile())||
   ((s.mode&0o022)!==0&&!sticky))fail('ROOT_CONTROLLED_ANCESTOR_REQUIRED');
  if(current==='/')break;
 }
 if(!directory&&lstatSync(path).nlink!==1)fail('SINGLE_LINK_FILE_REQUIRED');
}
function checkedBytes(path,max=1048576,secret=false){
 protectedPath(path);
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC);
 try{
  const before=fstatSync(fd);
  if(!before.isFile()||before.uid!==0||before.gid!==0||before.nlink!==1||
   (before.mode&0o022)!==0||before.size<1||before.size>max||
   (secret&&![0o400,0o600].includes(before.mode&0o777)))fail('SAFE_FILE_REQUIRED');
  const raw=readFileSync(fd),after=fstatSync(fd);
  if(raw.length!==before.size||after.ino!==before.ino||after.dev!==before.dev||
   after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)
   fail('FILE_CHANGED_DURING_READ');
  return raw;
 }finally{closeSync(fd)}
}
function verifySourceBeforeImport(){
 protectedPath(REPO,true);protectedPath(process.execPath);
 const seen=new Set(),packages=new Set();let fileCount=0,total=0;
 const inspect=path=>{
  const raw=checkedBytes(path);total+=raw.length;
  if(++fileCount>4000||total>33554432)fail('BOUNDED_SOURCE_CLOSURE_REQUIRED');
  return raw;
 };
 const packageFor=(specifier,from)=>{
  const resolver=createRequire(from),entry=realpathSync(resolver.resolve(specifier));
  protectedPath(entry);let root=dirname(entry);
  while(!existsSync(join(root,'package.json'))){
   if(dirname(root)===root)fail('DEPENDENCY_PACKAGE_REQUIRED');root=dirname(root);
  }
  if(packages.has(root))return;
  packages.add(root);if(packages.size>64)fail('BOUNDED_DEPENDENCY_GRAPH_REQUIRED');
  const metadata=JSON.parse(inspect(join(root,'package.json')).toString('utf8'));
  const walk=directory=>{
   protectedPath(directory,true);
   for(const item of readdirSync(directory,{withFileTypes:true})){
    if(item.name==='node_modules')continue;
    const path=join(directory,item.name);
    if(item.isSymbolicLink()||(!item.isDirectory()&&!item.isFile()))fail('SAFE_DEPENDENCY_TREE_REQUIRED');
    if(item.isDirectory())walk(path);else if(item.name!=='package.json'||directory!==root)inspect(path);
   }
  };
  walk(root);
  for(const name of Object.keys(metadata.dependencies??{}))packageFor(name,join(root,'package.json'));
  for(const name of Object.keys(metadata.optionalDependencies??{})){
   try{resolverFrom(root).resolve(name)}catch(error){if(error.code==='MODULE_NOT_FOUND')continue;throw error}
   packageFor(name,join(root,'package.json'));
  }
 };
 const resolverFrom=root=>createRequire(join(root,'package.json'));
 const source=path=>{
  path=resolve(path);
  if(!path.startsWith(REPO+sep)||seen.has(path))return;
  seen.add(path);const text=inspect(path).toString('utf8');
  const patterns=[/(?:\bfrom\s*|\bimport\s*)['"]([^'"]+)['"]/g,
   /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]/g];
  for(const pattern of patterns)for(const match of text.matchAll(pattern)){
   const specifier=match[1];if(isBuiltin(specifier))continue;
   if(specifier.startsWith('.')){
    const target=resolve(dirname(path),specifier);
    if(!target.startsWith(REPO+sep)||!target.endsWith('.mjs'))fail('FIXED_RELATIVE_SOURCE_REQUIRED');
    source(target);
   }else packageFor(specifier,path);
  }
 };
 for(const entry of [SELF,READER,WRITER,ADAPTER,ENROLLMENT])source(entry===SELF?entry:join(REPO,entry));
 // Match the existing observer's actual createRequire anchor. The staged
 // installation keeps pg under artifacts/api-server/node_modules, not scripts.
 const apiPackage=join(REPO,'artifacts/api-server/package.json');inspect(apiPackage);
 packageFor('pg',apiPackage);
 return Object.freeze({sourceFiles:seen.size,dependencyPackages:packages.size});
}
function writerSettings(){
 const directory=process.env.CREDENTIALS_DIRECTORY;
 if(typeof directory!=='string'||!/^\/run\/credentials\/[A-Za-z0-9_.:@-]+$/.test(directory))
  fail('SYSTEMD_CREDENTIAL_MOUNT_REQUIRED');
 protectedPath(directory,true);
 const raw=checkedBytes(join(directory,WRITER_CREDENTIAL),32768,true);
 let value;try{value=JSON.parse(raw.toString('utf8'))}finally{raw.fill(0)}
 exact(value,['host','port','database','user','password','caPem','caSha256','tlsServerName']);
 if(value.host!==HOST||value.port!==5432||value.database!=='postgres'||value.user!==WRITER_ROLE||
  value.tlsServerName!==HOST||typeof value.password!=='string'||value.password.length<24||
  value.password.length>4096||typeof value.caPem!=='string'||typeof value.caSha256!=='string'||
  sha(value.caPem)!==value.caSha256)fail('EXACT_WRITER_CREDENTIAL_REQUIRED');
 return value;
}
async function boundedClose(client){
 let timer;
 try{
  await Promise.race([Promise.resolve().then(()=>client.end()),new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('CLOSE_DEADLINE')),6000);
  })]);return true;
 }catch{try{client.connection?.stream?.destroy()}catch{}return false}
 finally{clearTimeout(timer)}
}
function publicReadback(value,fixture){
 if(!value||value.fixtureOnly!==fixture||value.databaseReaderAuthenticated!==true||
  value.osProcessBindingVerified!==true||value.rowContentsMatch!==true||
  typeof value.freshAtReadback!=='boolean'||
  ['liveEvent13Authorized','ownerApprovalRecorded','grantsClaim','grantsWorker','grantsAck']
   .some(k=>value[k]!==false))fail('EXACT_INDEPENDENT_READBACK_REQUIRED');
 return {verified:true,fresh:value.freshAtReadback};
}
async function runProtocol(ports,credentialDeadline,fixture){
 const context=contextOf(credentialDeadline),seen=new Set(),warnings=[];
 let stage='PREFLIGHT',admission,attempt,commit='NOT_ATTEMPTED',initialCommitUnknown=false;
 let transactionAttempts=0,readback,failedStage=null,cleanupComplete=true,closedClients=0;
 let transactionOutcomeUnknown=false,clientErrorObserved=false;
 const recordCleanupError=error=>{
  if(error?.osFixtureCleanupFailed===true){cleanupComplete=false;warnings.push('ADMISSION_CLEANUP_FAILED')}
  if(['observerCloseFailed','observerCloseTimedOut','observerConnectionDestroyFailed'].some(name=>error?.[name]===true)){
   cleanupComplete=false;warnings.push('OBSERVER_FACTORY_CLEANUP_FAILED');
  }
 };
 const session=async(kind,body)=>{
  const client=await ports[kind]();
  if(!client||typeof client.end!=='function'||typeof client.on!=='function'||seen.has(client))
   fail('FRESH_EXCLUSIVE_CLIENT_REQUIRED');
  seen.add(client);let asynchronousError;
  client.on('error',error=>{asynchronousError??=error;clientErrorObserved=true});
  try{
   if(asynchronousError)fail('CLIENT_ERROR_BEFORE_USE');
   return await body(client);
  }finally{
   if(await boundedClose(client))closedClients++;
   else{cleanupComplete=false;warnings.push('CLIENT_CLOSE_FAILED')}
   if(asynchronousError)warnings.push('CLIENT_ERROR_OBSERVED');
  }
 };
 try{
  const snapshot=await session('connectObserver',client=>ports.preflight({client,context}));
  if(!cleanupComplete||clientErrorObserved)fail('PREFLIGHT_CLIENT_CLOSE_FAILED');
  if(snapshot?.fixtureOnly!==fixture)fail('SNAPSHOT_MODE_MISMATCH');
  stage='OS_ADMISSION';admission=await ports.admit({snapshot,context});
  if(admission?.fixtureOnly!==fixture)fail('ADMISSION_MODE_MISMATCH');
  stage='TRANSACTION';
  try{
   const result=await session('connectWriter',async client=>{
    transactionAttempts++;return ports.execute({client,snapshot,context,hostAdmission:admission});
   });
   if(result?.fixtureOnly!==fixture||!result.attempt){
    // The executor already ran; an invalid result cannot prove no COMMIT.
    commit='UNKNOWN';warnings.push('TRANSACTION_RESULT_UNTRUSTED');
    throw Object.assign(Error('B00106_EVENT13_ONESHOT_EXACT_TRANSACTION_RESULT_REQUIRED'),
     {transactionOutcomeUnknown:true,retryAllowed:false});
   }
   attempt=result.attempt;commit='CONFIRMED';
  }catch(error){
   failedStage=stage;
   if(error.commitOutcomeUnknown===true){initialCommitUnknown=true;commit='UNKNOWN'}
   else if(error.transactionCommitted===true)commit='CONFIRMED';
   transactionOutcomeUnknown=error.transactionOutcomeUnknown===true||error.rollbackOutcomeUnknown===true;
   recordCleanupError(error);
   if(error.reconciliation)attempt=error.reconciliation;
   if(!attempt)throw error;
  }
  stage='POSTCOMMIT_READBACK';
  readback=publicReadback(await session('connectObserver',client=>ports.readback({client,attempt,context})),fixture);
 }catch(error){
  failedStage=stage;
  recordCleanupError(error);
 }
 finally{
  if(admission)try{await ports.discard({hostAdmission:admission})}
  catch(error){
   if(error?.message!=='B00106_LINUX_FIXED_DB_UNUSED_OS_ADMISSION_REQUIRED'){
    cleanupComplete=false;warnings.push('ADMISSION_CLEANUP_FAILED');
   }
  }
 }
 let status,exitCode=2;
 if(readback?.verified&&readback.fresh&&cleanupComplete&&!clientErrorObserved&&!initialCommitUnknown){
  status=fixture?'FIXTURE_EVENT13_RECORDED_NO_LIVE_AUTHORITY':'EVENT13_RECORDED_OWNER_RECEIPT_REQUIRED';exitCode=0;
 }else if(readback?.verified&&initialCommitUnknown)status='COMMIT_ACK_UNKNOWN_RECONCILED';
 else if(readback?.verified&&!readback.fresh)status='EVENT13_RECORDED_PROOF_EXPIRED';
 else if(readback?.verified&&clientErrorObserved)status='EVENT13_RECORDED_CLIENT_ERROR';
 else if(transactionOutcomeUnknown)status='TRANSACTION_OUTCOME_UNKNOWN_NO_RETRY';
 else if(commit==='UNKNOWN')status='COMMIT_OUTCOME_UNKNOWN_NO_RETRY';
 else if(commit==='CONFIRMED')status='COMMITTED_READBACK_OR_CLEANUP_INCOMPLETE';
 else{status=transactionAttempts?'TRANSACTION_REJECTED_NO_RETRY':'REJECTED_BEFORE_TRANSACTION';exitCode=1}
 if(!cleanupComplete)exitCode=2;
 return Object.freeze({kind:'B00106_LINUX_EVENT13_ONESHOT_RECEIPT',version:1,context,fixtureOnly:fixture,
  status,exitCode,failedStage,commitAcknowledgment:commit,commitOutcomeInitiallyUnknown:initialCommitUnknown,
  transactionOutcomeUnknown,transactionAttempts,clientErrorObserved,independentReadbackVerified:readback?.verified===true,
  freshAtReadback:readback?.fresh===true,actualEvent13Recorded:!fixture&&readback?.verified===true,
  syntheticEvent13Observed:fixture&&readback?.verified===true,
  clientAndAdmissionCleanupComplete:cleanupComplete,closedClients,warnings:Object.freeze([...new Set(warnings)]),
  independentReconciliationRequired:(!readback?.verified&&(commit!=='NOT_ATTEMPTED'||transactionOutcomeUnknown)),
  retryAllowed:false,liveEvent13Authorized:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false});
}
/** Test-only lifecycle ports. They cannot be selected by the production CLI.
 * Protocol mocks and actual loopback adapters use this same lifecycle. A natural
 * test worker plus the existing exact disposable opt-in is mandatory. */
export async function runB00106LinuxEvent13OneShotFixture(input={}){
 if(process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development'||
  process.env.NODE_TEST_CONTEXT!=='child-v8'||process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED!==FIXTURE_OPTIN)
  fail('EXACT_DISPOSABLE_TEST_CONTEXT_REQUIRED');
 exact(input,['credentialDeadline','ports']);exact(input.ports,PORTS);
 if(PORTS.some(k=>typeof input.ports[k]!=='function'))fail('EXACT_FIXTURE_PORTS_REQUIRED');
 return runProtocol(input.ports,input.credentialDeadline,true);
}
async function main(){
 const deadline=productionGate(process.argv.slice(2));
 verifySourceBeforeImport();
 const [reader,writer,adapter,enrollment]=await Promise.all([
  import(new URL('./b00106-postnative-direct-reader.mjs',import.meta.url)),
  import(new URL('../../'+WRITER,import.meta.url)),
  import(new URL('../../'+ADAPTER,import.meta.url)),
  import(new URL('../../'+ENROLLMENT,import.meta.url))
 ]);
 if(typeof reader.connectAuthenticatedB00106ObserverClient!=='function')fail('EXISTING_OBSERVER_BINDING_REQUIRED');
 const loaded=enrollment.loadB00106V2LinuxEnrollment();
 if(loaded.fixtureMode!==false||loaded.enrollment.principal!=='cst-b00106-custodian'||
  loaded.enrollment.uid!==974||loaded.enrollment.verifierPrincipal!=='cst-b00106-verifier'||
  loaded.enrollment.verifierUid!==973)fail('FIXED_ACTIVE_ENROLLMENT_REQUIRED');
 let settings=writerSettings();
 try{
  return await runProtocol({connectObserver:()=>reader.connectAuthenticatedB00106ObserverClient(),
   connectWriter:()=>writer.connectB00106V2Event13Writer({settings}),
   preflight:adapter.readB00106V2LinuxFixedPreflight,admit:adapter.runB00106V2LinuxFixedOsAdmission,
   execute:adapter.executeB00106V2LinuxFixedTransaction,readback:adapter.readB00106V2LinuxFixedPostCommit,
   discard:adapter.discardB00106V2LinuxFixedOsAdmission},deadline,false);
 }catch{
  // An unexpected lifecycle exception cannot erase a possible write outcome.
  return Object.freeze({kind:'B00106_LINUX_EVENT13_ONESHOT_RECEIPT',version:1,fixtureOnly:false,
   status:'OPERATION_OUTCOME_UNKNOWN_NO_RETRY',exitCode:2,transactionAttempts:null,
   independentReconciliationRequired:true,retryAllowed:false,liveEvent13Authorized:false,
   ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,grantsAck:false});
 }finally{settings=null}
}
if(process.argv[1]&&resolve(process.argv[1])===SELF){
 main().then(result=>{process.stdout.write(JSON.stringify(result)+'\n');process.exitCode=result.exitCode})
 .catch(()=>{
  process.stdout.write(JSON.stringify({kind:'B00106_LINUX_EVENT13_ONESHOT_RECEIPT',version:1,
   status:'REJECTED_BEFORE_OPERATION',exitCode:1,transactionAttempts:0,retryAllowed:false,
   liveEvent13Authorized:false,ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,grantsAck:false})+'\n');
  process.exitCode=1;
 });
}
