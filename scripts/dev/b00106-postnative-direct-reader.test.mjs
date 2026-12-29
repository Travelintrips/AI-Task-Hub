import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {EventEmitter} from 'node:events';
import {readFileSync,constants as FS} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {TLSSocket,rootCertificates} from 'node:tls';
import {createHash,X509Certificate} from 'node:crypto';

const good='postgresql://ai_task_b00106_observer_dev:secret@db.xssrfshdrtdfupgqwfdw.supabase.co:5432/postgres?sslmode=verify-full&sslrootcert=/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt';
const CHILD='READ_ONLY_OBSERVER_PROTOCOL_MOCKS_NO_NETWORK';
const childMode=process.env.B00106_OBSERVER_PROTOCOL_UNIT_CHILD;
if(childMode!==undefined){
 assert.equal(childMode,CHILD);
 assert.ok(process.execArgv.includes('--experimental-test-module-mocks'));
 // All credential reads, driver construction and SQL below are module mocks.
 // No callback/client override is exported by production code. This is not a
 // real systemd credential, TLS handshake or database-authentication proof.
 const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
 const ROLE='ai_task_b00106_observer_dev';
 const CREDENTIAL='/run/credentials/b00106-unit/ai-task-b00106-observer-dev-dsn';
 const CA='/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt';
 const ca=readFileSync(new URL('../../artifacts/api-server/src/lib/b00106-v2-event13-ca.fixture.pem',import.meta.url),'utf8');
 const hash=x=>createHash('sha256').update(x).digest('hex');
 const cert=new X509Certificate(ca);
 const rogue=rootCertificates.find(x=>{try{return hash(new X509Certificate(x).raw)!==hash(cert.raw)}catch{return false}});
 assert.ok(rogue);
 const {B00106_POSTNATIVE_READER_PRINCIPAL_SQL:PRINCIPAL_SQL}=
  await import('../../artifacts/api-server/src/lib/b00106-postnative-reader-principal.mjs');
 const realFs=await import('node:fs/promises');
 const requireApi=createRequire(new URL('../../artifacts/api-server/package.json',import.meta.url));
 const pgPath=requireApi.resolve('pg');
 const platformDescriptor=Object.getOwnPropertyDescriptor(process,'platform');
 const oldEuid=process.geteuid;
 let change={},instances=[],reads=[],lastOptions,readCount=0,openedDescriptors=0,closedDescriptors=0;
 let original=Error('SYNTHETIC_ORIGINAL_IDLE_CONNECTION_FAILURE');
 function roleRow(){
  const r={current_role:ROLE,login_role:ROLE,transaction_read_only:'on',
   rolcanlogin:true,tls_active:true,public_usage:true,bridge_usage:true,
   rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false,
   rolreplication:false,public_create:false,bridge_create:false,has_role_membership:false};
  for(const table of ['batches','batch_jobs','bridge_jobs','events']){
   for(const key of ['select','rls','scoped_policy'])r[table+'_'+key]=true;
   for(const key of ['insert','update','delete','truncate','references','trigger',
    'maintain','column_insert','column_update','column_references'])r[table+'_'+key]=false;
  }
  return {...r,...change.principal};
 }
 function reset(next={}){
  change=next;instances=[];reads=[];lastOptions=undefined;openedDescriptors=0;closedDescriptors=0;
  original=Error('SYNTHETIC_ORIGINAL_IDLE_CONNECTION_FAILURE');
  Object.defineProperty(process,'platform',{...platformDescriptor,value:'linux'});
  process.geteuid=()=>0;
  process.env.NODE_ENV='development';process.env.APP_ENV='development';
  process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED='true';
  process.env.CREDENTIALS_DIRECTORY='/run/credentials/b00106-unit';
  for(const key of ['NODE_TEST_CONTEXT','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED','B00106_LINUX_OS_FIXTURE_ENABLED'])
   delete process.env[key];
 }
 function contents(path){
  if(path===CREDENTIAL)return Buffer.from(change.dsn??good);
  if(path===CA)return Buffer.from(change.ca??ca);
  throw Error('UNEXPECTED_MOCK_FILESYSTEM_READ');
 }
 const directories=new Set(['/','/run','/run/credentials','/run/credentials/b00106-unit',
  '/etc','/etc/ai-task','/etc/ai-task/dev-public-ca']);
 function metadata(path){
  if(directories.has(path))return {isDirectory:()=>true,isFile:()=>false,
   isSymbolicLink:()=>change.parentSymlink&&path==='/run/credentials',
   uid:change.parentUid&&path==='/run/credentials'?1000:0,
   mode:change.parentWritable&&path==='/run/credentials'?0o777:0o755};
  const data=contents(path);
  return {isDirectory:()=>false,isFile:()=>true,isSymbolicLink:()=>!!change.symlink,
   nlink:change.nlink??1,uid:change.uid??0,
   mode:path===CA?(change.caMode??0o444):(change.credentialMode??0o400),
   size:change.size??data.length,dev:1,ino:path===CA?20:10,mtimeMs:100,ctimeMs:100};
 }
 mock.module('node:fs/promises',{cache:true,exports:{...realFs,
  lstat:async path=>{reads.push('metadata');return metadata(path)},
  realpath:async path=>change.parentAlias&&path==='/run/credentials'?'/tmp/untrusted':path,
  readFile:async path=>{reads.push('bytes');readCount++;return contents(path)},
  open:async(path,flags)=>{
   assert.ok((flags&FS.O_NOFOLLOW)!==0);
   assert.equal(flags&(FS.O_WRONLY|FS.O_RDWR|FS.O_CREAT|FS.O_TRUNC),0);
   const data=contents(path);openedDescriptors++;let read=false;
   return {
    stat:async()=>({...metadata(path),
     ...(change.fdInodeChanged?{ino:999}:{}),
     ...(read&&change.changedAfterRead?{mtimeMs:101}:{})}),
    read:async(buffer,offset,length,position)=>{
     if(change.readFailure)throw original;
     read=true;readCount++;const bytesRead=Math.min(length,Math.max(0,data.length-position));
     data.copy(buffer,offset,position,position+bytesRead);return {buffer,bytesRead};
    },
    close:async()=>{closedDescriptors++;if(change.descriptorCloseFailure)throw Error('SYNTHETIC_FD_CLOSE_FAILURE')}
   };
  }
 }});
 class FakeClient extends EventEmitter{
  constructor(options){
   super();lastOptions=options;this.connectionParameters={...options,...change.parameters};
   this.calls=[];this.ended=0;this.connected=0;this.connection=new EventEmitter();
   this.socket=new TLSSocket();
   this.socket.authorized=change.authorized??true;
   this.socket.getProtocol=()=>change.protocol??'TLSv1.3';
   const root={raw:cert.raw};root.issuerCertificate=root;
   const leaf={raw:Buffer.from('PUBLIC_SYNTHETIC_LEAF_ONLY'),
    subjectaltname:'DNS:'+(change.peerHost??HOST),
    issuerCertificate:change.badPeer?{raw:Buffer.from('UNRELATED_PUBLIC_ROOT')}:root};
   this.socket.getPeerCertificate=()=>leaf;
   this.connection.stream=change.plainSocket?{encrypted:true,authorized:true}:this.socket;
   instances.push(this);
  }
  async connect(){
   this.connected++;if(change.connectFailure)throw original;
   if(change.idleErrorDuring==='connect')this.emit('error',original);
  }
  async query(sql){
   this.calls.push(sql);
   const ready=status=>this.connection.emit('readyForQuery',{status});
   if(sql==='SELECT current_database()::text AS database_name'){
    ready(change.initialStatus??'I');
    return {command:'SELECT',rowCount:1,rows:[{database_name:change.database??'postgres'}]};
   }
   if(sql==='BEGIN TRANSACTION READ ONLY'){
    if(change.beginFailure)throw original;
    ready('T');return {command:change.beginTag??'BEGIN'};
   }
   if(sql===PRINCIPAL_SQL){
    if(change.queryFailure)throw original;
    if(change.idleErrorDuring==='principal')this.emit('error',original);
    ready('T');return {command:'SELECT',rowCount:1,rows:[roleRow()]};
   }
   if(sql==='ROLLBACK'){
    if(change.rollbackFailure)throw Error('SYNTHETIC_ROLLBACK_FAILURE');
    if(change.idleErrorDuring==='rollback')this.emit('error',original);
    ready(change.finalStatus??'I');return {command:change.rollbackTag??'ROLLBACK'};
   }
   throw Error('UNEXPECTED_MOCK_SQL');
  }
  async end(){
   this.ended++;if(change.endNever)return new Promise(()=>{});
   this.socket.destroy();if(change.endFailure)throw Error('SYNTHETIC_END_FAILURE');
  }
 }
 mock.module(pgPath,{cache:true,defaultExport:{Client:FakeClient},namedExports:{Client:FakeClient}});
 assert.equal(requireApi('pg').Client,FakeClient,'the CJS driver must be replaced before any connector call');
 mock.module(new URL('../../artifacts/api-server/src/lib/b00106-postnative-independent-db-reader.mjs',import.meta.url),
  {cache:true,exports:{readB00106PostnativeDbFacts:async(client,{now})=>{
   assert.equal(client.calls.at(-1),'BEGIN TRANSACTION READ ONLY');
   if(change.legacyFailure)throw original;
   return {kind:'PUBLIC_PROTOCOL_FIXTURE_ONLY',now};
  }}});
 const api=await import('./b00106-postnative-direct-reader.mjs');
 const cases=[];
 async function scenario(name,fn){
  reset();
  try{await fn();cases.push({name,passed:true})}
  catch(error){cases.push({name,passed:false,error:String(error.message)})}
  finally{for(const client of instances)if(client.ended===0)await client.end().catch(()=>{})}
 }
 const causeMatches=pattern=>error=>{
  assert.match(error.message,/AUTHENTICATED_OBSERVER_NOT_READY/);
  assert.match(error.cause?.message??'',pattern);return true;
 };
 await scenario('default OFF rejects before credential reads or client construction',async()=>{
  delete process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED;
  await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),/IDLE_CLIENT_DEFAULT_OFF/);
  assert.equal(reads.length,0);assert.equal(instances.length,0);
 });
 await scenario('PROD and fixture/test contexts cannot use the live observer export',async()=>{
  for(const [key,value]of [['APP_ENV','production'],['NODE_ENV','test'],['NODE_TEST_CONTEXT','child-v8'],
   ['B00106_LINUX_FIXED_DB_FIXTURE_ENABLED','DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY']]){
   reset();process.env[key]=value;
   await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),/DEFAULT_OFF|FIXTURE_CONTEXT/);
   assert.equal(reads.length,0);assert.equal(instances.length,0);
  }
 });
 await scenario('callbacks, clients, DSNs, CA overrides and accessors are not accepted',async()=>{
  for(const options of [{createClient:()=>{}},{client:{}},{dsn:good},{caPem:ca},
   {get credentialsDirectory(){throw Error('ACCESSOR_EXECUTED')}}]){
   reset();await assert.rejects(api.connectAuthenticatedB00106ObserverClient(options),/EXACT_OBSERVER_OPTIONS/);
   assert.equal(reads.length,0);assert.equal(instances.length,0);
  }
 });
 await scenario('Linux root and systemd credential mount are required',async()=>{
  for(const kind of ['platform','uid','directory','traversal']){
   reset();
   if(kind==='platform')Object.defineProperty(process,'platform',{...platformDescriptor,value:'win32'});
   if(kind==='uid')process.geteuid=()=>1000;
   const options=kind==='directory'?{credentialsDirectory:'/tmp/untrusted'}:
    kind==='traversal'?{credentialsDirectory:'/run/credentials/unit/../../tmp'}:{};
   await assert.rejects(api.connectAuthenticatedB00106ObserverClient(options),causeMatches(/ROOT_SYSTEMD_CREDENTIAL/));
   assert.equal(reads.length,0);assert.equal(instances.length,0);
  }
 });
 await scenario('unsafe credential/CA metadata is rejected before driver construction',async()=>{
  for(const delta of [{symlink:true},{nlink:2},{uid:1000},{credentialMode:0o644},{caMode:0o666},{size:32769}]){
   reset(delta);await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),causeMatches(/UNSAFE_CREDENTIAL_OR_CA/));
   assert.equal(instances.length,0);
  }
 });
 await scenario('wrong observer DSN and alternate valid root CA fail before connect',async()=>{
  for(const delta of [{dsn:good.replace('ai_task_b00106_observer_dev','postgres')},{ca:rogue}]){
   reset(delta);await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),
    causeMatches(/NOT_EXACT_CST_DEV_DIRECT_TLS_READER|INDEPENDENT_PINNED_CA/));
   assert.equal(instances.length,0);
  }
 });
 await scenario('fresh idle handoff reuses the exact observer TLS settings and existing principal guard',async()=>{
  const client=await api.connectAuthenticatedB00106ObserverClient();
  assert.equal(client,instances[0]);assert.equal(client.connected,1);assert.equal(client.ended,0);
  assert.deepEqual(client.calls,['SELECT current_database()::text AS database_name',
   'BEGIN TRANSACTION READ ONLY',PRINCIPAL_SQL,'ROLLBACK']);
  assert.equal(client.connection.listenerCount('readyForQuery'),0);
  assert.equal(lastOptions.host,HOST);assert.equal(lastOptions.port,5432);
  assert.equal(lastOptions.user,ROLE);assert.equal(lastOptions.database,'postgres');
  assert.equal(lastOptions.ssl.rejectUnauthorized,true);assert.equal(lastOptions.ssl.servername,HOST);
  assert.equal(lastOptions.ssl.minVersion,'TLSv1.2');
  assert.equal(lastOptions.connectionTimeoutMillis,5000);assert.equal(lastOptions.query_timeout,5000);
  await client.end();assert.equal(client.ended,1);
 });
 await scenario('a second observer handoff creates a distinct exclusive client',async()=>{
  const first=await api.connectAuthenticatedB00106ObserverClient();
  await first.end();
  const second=await api.connectAuthenticatedB00106ObserverClient();
  assert.notEqual(first,second);assert.equal(instances.length,2);
  assert.equal(second.ended,0);await second.end();
 });
 await scenario('real TLSSocket type, authorized TLS, hostname and pinned peer chain are all required',async()=>{
  for(const delta of [{plainSocket:true},{authorized:false},{protocol:'TLSv1.1'},
   {peerHost:'wrong.example.com'},{badPeer:true},{parameters:{user:'postgres'}}]){
   reset(delta);await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),causeMatches(/AUTHENTICATED_PINNED_TLS/));
   assert.equal(instances[0].calls.length,0);assert.equal(instances[0].ended,1);
  }
 });
 await scenario('preexisting or unconfirmed transaction state never returns a client',async()=>{
  for(const delta of [{initialStatus:'T'},{initialStatus:'E'},{database:'template1'},
   {beginTag:'ROLLBACK'},{rollbackTag:'COMMIT'},{finalStatus:'T'}]){
   reset(delta);await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),
    causeMatches(/TRANSACTION_STATE_NOT_CONFIRMED|EXACT_IDLE_DATABASE/));
   assert.equal(instances[0].ended,1);
  }
 });
 await scenario('impersonated login, broad privileges or non-read-only principal cannot be handed off',async()=>{
  for(const delta of [{login_role:'postgres'},{rolbypassrls:true},{transaction_read_only:'off'}]){
   reset({principal:delta});
   await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),
    causeMatches(/DEDICATED_LOGIN|EXCESS_DATABASE_PRIVILEGE|READ_ONLY_TRANSACTION/));
   assert.equal(instances[0].calls.at(-1),'ROLLBACK');assert.equal(instances[0].ended,1);
  }
 });
 await scenario('connect, BEGIN and principal errors preserve the original cause and close',async()=>{
  for(const key of ['connectFailure','beginFailure','queryFailure']){
   reset({[key]:true});
   await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),error=>{
    assert.equal(error.cause,original);return true;
   });
   assert.equal(instances[0].ended,1);
  }
 });
 await scenario('idle errors before handoff are remembered and deny the returned client',async()=>{
  for(const when of ['connect','principal','rollback']){
   reset({idleErrorDuring:when});
   await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),error=>{
    assert.equal(error.cause,original);return true;
   });
   assert.equal(instances[0].ended,1);
  }
 });
 await scenario('idle error after handoff remains observable to the owner and is not an uncaught event',async()=>{
  const client=await api.connectAuthenticatedB00106ObserverClient();
  let observed;client.once('error',error=>{observed=error});
  client.emit('error',original);assert.equal(observed,original);
  await client.end();assert.equal(client.ended,1);
 });
 await scenario('rollback and end failures retain the principal error and expose cleanup failure',async()=>{
  reset({principal:{login_role:'postgres'},rollbackFailure:true,endFailure:true});
  await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),error=>{
   assert.match(error.cause?.message,/DEDICATED_LOGIN/);
   assert.equal(error.observerRollbackFailed,true);assert.equal(error.observerCloseFailed,true);return true;
  });
  assert.equal(instances[0].ended,1);
 });
 await scenario('strict observer rejects writable, non-root, symlink or alias credential ancestors',async()=>{
  for(const delta of [{parentWritable:true},{parentUid:true},{parentSymlink:true},{parentAlias:true}]){
   reset(delta);await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),
    causeMatches(/UNSAFE_ROOT_CONTROLLED_ANCESTOR/));
   assert.equal(openedDescriptors,0);assert.equal(instances.length,0);
  }
 });
 await scenario('no-follow descriptors reject changed identity or contents and are always closed',async()=>{
  for(const delta of [{fdInodeChanged:true},{changedAfterRead:true},{readFailure:true}]){
   reset(delta);
   await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),error=>{
    assert.match(error.cause?.message,/CREDENTIAL_OR_CA_CHANGED|SYNTHETIC_ORIGINAL_IDLE_CONNECTION_FAILURE/);
    return true;
   });
   assert.equal(openedDescriptors,1);assert.equal(closedDescriptors,1);assert.equal(instances.length,0);
  }
  reset({readFailure:true,descriptorCloseFailure:true});
  await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),error=>{
   assert.equal(error.cause,original);assert.equal(error.cause.credentialDescriptorCloseFailed,true);return true;
  });
  assert.equal(closedDescriptors,1);
 });
 await scenario('failed connection cleanup has a bounded end wait and destroys the owned socket',async()=>{
  reset({queryFailure:true,endNever:true});
  const started=performance.now();
  await assert.rejects(api.connectAuthenticatedB00106ObserverClient(),error=>{
   assert.equal(error.cause,original);assert.equal(error.observerCloseFailed,true);
   assert.equal(error.observerCloseTimedOut,true);
   assert.equal(error.observerConnectionDestroyRequested,true);
   assert.equal(error.observerConnectionDestroyed,true);return true;
  });
  assert.ok(performance.now()-started>=900);
  assert.equal(instances[0].ended,1);assert.equal(instances[0].socket.destroyed,true);
 });
 await scenario('legacy wrapper keeps its own transaction, canonical bytes, now value and close',async()=>{
  delete process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED;
  const result=await api.readAuthenticatedB00106DbFacts({now:123456});
  assert.equal(result.toString(),'{"kind":"PUBLIC_PROTOCOL_FIXTURE_ONLY","now":123456}\n');
  assert.deepEqual(instances[0].calls,['BEGIN TRANSACTION READ ONLY','ROLLBACK']);
  assert.equal(instances[0].ended,1);assert.equal(lastOptions.ssl.minVersion,undefined);
 });
 await scenario('legacy wrapper still rolls back and ends when its reader throws',async()=>{
  reset({legacyFailure:true});delete process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED;
  await assert.rejects(api.readAuthenticatedB00106DbFacts({now:123456}),error=>error===original);
  assert.deepEqual(instances[0].calls,['BEGIN TRANSACTION READ ONLY','ROLLBACK']);
  assert.equal(instances[0].ended,1);
 });
 await scenario('legacy reader does not acquire the new strict CA-pin admission silently',async()=>{
  reset({ca:rogue});delete process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED;
  await api.readAuthenticatedB00106DbFacts({now:123456});
  assert.equal(instances[0].ended,1);assert.equal(lastOptions.ssl.ca,rogue);
 });
 Object.defineProperty(process,'platform',platformDescriptor);
 if(oldEuid===undefined)delete process.geteuid;else process.geteuid=oldEuid;
 mock.reset();
 process.stdout.write(JSON.stringify({kind:'B00106_OBSERVER_PROTOCOL_MOCK_REPORT',cases,
  realNetworkConnections:0,liveCredentialReads:0,syntheticCredentialAndCaReads:readCount})+'\n');
}else{
 const {parsePinnedReaderDsn,readAuthenticatedB00106DbFacts}=
  await import('./b00106-postnative-direct-reader.mjs');
 test('pins direct CST-DEV role and strict server certificate',()=>{
  const x=parsePinnedReaderDsn(good);
  assert.equal(x.host,'db.xssrfshdrtdfupgqwfdw.supabase.co');
  assert.equal(x.port,5432);assert.equal(x.user,'ai_task_b00106_observer_dev');
 });
 for(const [name,dsn]of [
  ['wrong project',good.replace('xssrfshdrtdfupgqwfdw','nzdweipzckfszczzqtuw')],
  ['wrong user',good.replace('ai_task_b00106_observer_dev','postgres')],
  ['pooler',good.replace('db.xssrfshdrtdfupgqwfdw.supabase.co','aws-1-ap-southeast-2.pooler.supabase.com')],
  ['TLS off',good.replace('sslmode=verify-full','sslmode=disable')],
  ['TLS relaxed',good.replace('verify-full','require')],
  ['wrong port',good.replace(':5432/',':6543/')],
  ['wrong database',good.replace('/postgres?','/template1?')],
  ['untrusted CA path',good.replace('supabase-root-ca-2021.crt','untrusted-ca.crt')],
  ['missing pinned CA',good.replace('&sslrootcert=/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt','')],
  ['extra DSN options',good+'&application_name=other'],
  ['missing password',good.replace('observer_dev:secret@','observer_dev@')],
  ['invalid url','not-an-url']
 ])test('rejects '+name,()=>assert.throws(()=>parsePinnedReaderDsn(dsn),/DIRECT_READER_/));
 test('rejects direct read without encrypted mounted systemd credential',async()=>{
  await assert.rejects(readAuthenticatedB00106DbFacts({credentialsDirectory:'/tmp/fake'}),
   /ROOT_SYSTEMD_CREDENTIAL_REQUIRED/);
 });
 test('idle observer protocol and legacy lifecycle in an isolated module-mock child',{timeout:30000},async t=>{
  const env={...process.env,B00106_OBSERVER_PROTOCOL_UNIT_CHILD:CHILD};
  delete env.NODE_OPTIONS;delete env.NODE_TEST_CONTEXT;
  const child=spawnSync(process.execPath,['--experimental-test-module-mocks',fileURLToPath(import.meta.url)],
   {env,encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
  assert.equal(child.status,0,child.stderr||String(child.error));
  const result=JSON.parse(child.stdout);
  assert.equal(result.kind,'B00106_OBSERVER_PROTOCOL_MOCK_REPORT');
  assert.equal(result.realNetworkConnections,0);assert.equal(result.liveCredentialReads,0);
  assert.equal(result.cases.length,21);
  for(const entry of result.cases)await t.test(entry.name,()=>assert.equal(entry.passed,true,entry.error));
 });
}
