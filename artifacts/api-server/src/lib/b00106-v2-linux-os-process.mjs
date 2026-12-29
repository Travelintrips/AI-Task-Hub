// Dormant B001-06 OS boundary. Only its owned, fixed coordinator supplies evidence.
// No pg client, installation, credential loader, service, or caller-witness mint.
import {constants,openSync,closeSync,fstatSync,lstatSync,readFileSync,realpathSync,
 mkdtempSync,mkdirSync,writeFileSync,chmodSync,rmSync} from 'node:fs';
import {dirname,join,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {hostname} from 'node:os';
import {createHash,createPublicKey} from 'node:crypto';
import {spawn} from 'node:child_process';
import {canonicalJson} from './b00106-openai-solution.mjs';

const SELF=fileURLToPath(import.meta.url);
const REPO=fileURLToPath(new URL('../../../../',import.meta.url));
const ROLE='scripts/dev/b00106-linux-os-role-contract.mjs';
const COORDINATOR='scripts/dev/b00106-linux-os-oneshot.py';
const FIXTURE='scripts/dev/b00106-linux-os-bound-fixture.py';
const OPTIN='DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY';
const MAX_INPUT=131072,MAX_OUTPUT=262144;
const sha=x=>createHash('sha256').update(x).digest('hex');
const fail=x=>{throw Error('B00106_LINUX_OS_PROCESS_'+x)};
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
function exact(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value)||
  Object.getPrototypeOf(value)!==Object.prototype||Object.getOwnPropertySymbols(value).length||
  Object.keys(value).sort().join('|')!==keys.slice().sort().join('|')||
  !Object.values(Object.getOwnPropertyDescriptors(value)).every(d=>'value' in d))
  fail('EXACT_OPTIONS_REQUIRED');
 return value;
}
function jsonData(value,depth=0,budget={nodes:0}){
 if(++budget.nodes>12000||depth>28)fail('BOUNDED_JSON_REQUIRED');
 if(value===null||typeof value==='boolean')return;
 if(typeof value==='string'){if(Buffer.byteLength(value)>MAX_INPUT)fail('BOUNDED_JSON_REQUIRED');return}
 if(typeof value==='number'){if(!Number.isFinite(value))fail('FINITE_JSON_REQUIRED');return}
 if(!value||typeof value!=='object'||Object.getOwnPropertySymbols(value).length||
  (!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype)||
  !Object.values(Object.getOwnPropertyDescriptors(value)).every(d=>'value' in d))
  fail('PLAIN_JSON_REQUIRED');
 for(const v of Object.values(value))jsonData(v,depth+1,budget);
}
function freeze(value){
 if(value&&typeof value==='object'){for(const v of Object.values(value))freeze(v);Object.freeze(value)}
 return value;
}
function mode(){
 if(process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED!==undefined){
  if(process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED!==OPTIN||
   process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development'||
   process.env.NODE_TEST_CONTEXT!=='child-v8')fail('EXACT_DISPOSABLE_TEST_CONTEXT_REQUIRED');
  return true;
 }
 if(process.env.APP_ENV!=='development'||process.env.B00106_LINUX_OS_ADMISSION_ENABLED!=='true')
  fail('INERT_DEFAULT_OFF');
 if(process.env.NODE_ENV==='test'||process.env.NODE_TEST_CONTEXT!==undefined||
  process.env.B00106_LINUX_OS_FIXTURE_ENABLED!==undefined)
  fail('LIVE_FIXTURE_CONTEXT_FORBIDDEN');
 return false;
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
 if(!directory&&lstatSync(path).nlink!==1)fail('NO_HARDLINK_FILE_REQUIRED');
}
function publicFile(path,max=MAX_INPUT){
 protectedPath(path);
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC);
 try{
  const before=fstatSync(fd);
  if(!before.isFile()||before.uid!==0||before.gid!==0||before.nlink!==1||
   (before.mode&0o022)!==0||before.size<1||before.size>max)fail('SAFE_FILE_REQUIRED');
  const raw=readFileSync(fd),after=fstatSync(fd);
  if(raw.length!==before.size||after.size!==before.size||after.ino!==before.ino||
   after.dev!==before.dev||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)
   fail('SOURCE_CHANGED_DURING_READ');
  return raw;
 }finally{closeSync(fd)}
}
function sourceManifest(fixture){
 const found={},pending=[ROLE];
 while(pending.length){
  const name=pending.pop();if(Object.hasOwn(found,name))continue;
  const path=join(REPO,name),raw=publicFile(path);
  found[name]=sha(raw);
  for(const [,spec] of raw.toString('utf8').matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)){
   if(spec.startsWith('node:'))continue;
   if(!spec.startsWith('.'))fail('UNEXPECTED_SOURCE_IMPORT');
   const dependency=resolve(dirname(path),spec),part=relative(REPO,dependency);
   if(part.startsWith('..')||part.startsWith('/')||!part.endsWith('.mjs'))
    fail('SOURCE_OUTSIDE_FIXED_PACKAGE');
   pending.push(part.split(sep).join('/'));
  }
 }
 for(const name of fixture?[COORDINATOR,FIXTURE]:[COORDINATOR])found[name]=sha(publicFile(join(REPO,name)));
 return sha(canonicalJson(found));
}
function boundRequest(input){
 const {snapshot,context}=exact(input,['snapshot','context']);
 exact(snapshot,['row','previousEvents','nowMs']);
 exact(context,['operationId','notBefore','expiresAt','credentialDeadline']);
 jsonData(input);
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(context.operationId)||
  !['notBefore','expiresAt','credentialDeadline'].every(k=>iso(context[k]))||
  Date.parse(context.expiresAt)<=Date.parse(context.notBefore)||
  Date.parse(context.expiresAt)-Date.parse(context.notBefore)>120000||
  Date.parse(context.credentialDeadline)<Date.parse(context.expiresAt)||
  !Number.isSafeInteger(snapshot.nowMs)||!Array.isArray(snapshot.previousEvents)||
  snapshot.previousEvents.length!==12)fail('BOUNDED_SNAPSHOT_CONTEXT_REQUIRED');
 const value=JSON.parse(canonicalJson({kind:'B00106_LINUX_OS_BOUND_REQUEST',version:1,context,snapshot}));
 const raw=Buffer.from(canonicalJson(value)+'\n');
 if(raw.length>MAX_INPUT)fail('REQUEST_TOO_LARGE');
 return {value,raw,requestSha256:sha(raw),contextSha256:sha(canonicalJson(value.context)),
  snapshotSha256:sha(canonicalJson(value.snapshot))};
}
function ownProcess(python,entry,arg,raw,fixture){
 const env={PATH:'/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8',APP_ENV:'development',
  B00106_LINUX_OS_NODE_EXECUTABLE:process.execPath};
 if(fixture)Object.assign(env,{NODE_ENV:'test',NODE_TEST_CONTEXT:'child-v8',
  B00106_LINUX_FIXED_DB_FIXTURE_ENABLED:OPTIN});
 else Object.assign(env,{NODE_ENV:'development',B00106_LINUX_OS_ADMISSION_ENABLED:'true'});
 return new Promise((ok,bad)=>{
  let child,closed=false,rejected,bytes=0,errBytes=0,parts=[],errors=[],killTimer;
  const stop=code=>{
   if(!rejected)rejected=code;
   if(child?.pid&&!closed){
    try{process.kill(-child.pid,'SIGTERM')}catch{}
    if(!killTimer)killTimer=setTimeout(()=>{if(!closed){try{process.kill(-child.pid,'SIGKILL')}catch{}}},2000);
   }
  };
  const timer=setTimeout(()=>stop('COORDINATOR_TIMEOUT'),30000);
  try{
   child=spawn(python,['-I','-S','-B',entry,arg],
    {env,cwd:REPO,shell:false,detached:true,stdio:['pipe','pipe','pipe']});
  }catch{clearTimeout(timer);fail('COORDINATOR_SPAWN_FAILED')}
  child.on('error',()=>stop('COORDINATOR_SPAWN_FAILED'));
  child.stdin.on('error',()=>stop('COORDINATOR_INPUT_FAILED'));
  child.stdout.on('data',chunk=>{
   bytes+=chunk.length;
   if(bytes>MAX_OUTPUT)stop('COORDINATOR_OUTPUT_TOO_LARGE');else parts.push(chunk);
  });
  child.stderr.on('data',chunk=>{
   errBytes+=chunk.length;
   if(errBytes>8192)stop('COORDINATOR_ERROR_TOO_LARGE');else errors.push(chunk);
  });
  child.on('close',(code,signal)=>{
   closed=true;clearTimeout(timer);if(killTimer)clearTimeout(killTimer);
   if(rejected)return bad(Error('B00106_LINUX_OS_PROCESS_'+rejected));
   if(code!==0||signal){
    const reason=Buffer.concat(errors).toString('utf8').trim();
    return bad(Error(/^B00106_[A-Z0-9_]+$/.test(reason)?reason:'B00106_LINUX_OS_PROCESS_COORDINATOR_REJECTED'));
   }
   if(errBytes!==0||bytes===0)return bad(Error('B00106_LINUX_OS_PROCESS_EXACT_OUTPUT_REQUIRED'));
   try{
    const output=Buffer.concat(parts).toString('utf8'),value=JSON.parse(output);
    if(canonicalJson(value)+'\n'!==output)throw Error();
    ok(value);
   }catch{bad(Error('B00106_LINUX_OS_PROCESS_CANONICAL_OUTPUT_REQUIRED'))}
  });
  child.stdin.end(raw);
 });
}
function publicKey(value){
 if(typeof value!=='string'||Buffer.byteLength(value)>2048||value.includes('PRIVATE')||
  !value.startsWith('-----BEGIN PUBLIC KEY-----\n'))fail('PUBLIC_ED25519_REQUIRED');
 let key;try{key=createPublicKey(value)}catch{fail('PUBLIC_ED25519_REQUIRED')}
 if(key.asymmetricKeyType!=='ed25519')fail('PUBLIC_ED25519_REQUIRED');
 return sha(key.export({type:'spki',format:'der'}));
}
function publicFixtureRoots(config,evidence){
 exact(config,['enrollment','trustManifest','custodianPublicPem','verifierPublicPem','ownerIssuerPublicPem']);
 jsonData(config);
 const e=config.enrollment,m=config.trustManifest;
 if(!e||!m||publicKey(config.custodianPublicPem)!==e.custodianKeySha256||
  publicKey(config.verifierPublicPem)!==e.verifierKeySha256||
  publicKey(config.ownerIssuerPublicPem)!==e.ownerIssuerKeySha256||
  m.spkiSha256?.custodian!==e.custodianKeySha256||m.spkiSha256?.ownerIssuer!==e.ownerIssuerKeySha256||
  sha(canonicalJson(m))!==evidence.trustManifestSha256)fail('FIXTURE_PUBLIC_PIN_MISMATCH');
 protectedPath('/tmp',true);
 const root=mkdtempSync('/tmp/b00106-linux-bound-public-');chmodSync(root,0o711);
 let done=false;
 const dispose=()=>{
  if(done)return;
  protectedPath(root,true);
  rmSync(root,{recursive:true,force:false});done=true;
 };
 try{
  for(const name of ['trust','enrollment'])mkdirSync(join(root,name),{mode:0o755});
  const files=[
   ['trust','manifest.json',canonicalJson(m)+'\n'],
   ['trust','custodian-public.pem',config.custodianPublicPem],
   ['trust','owner-issuer-public.pem',config.ownerIssuerPublicPem],
   ['enrollment','enrollment.json',canonicalJson(e)+'\n'],
   ['enrollment','verifier-public.pem',config.verifierPublicPem]
  ];
  for(const [dir,name,data]of files){
   const path=join(root,dir,name);
   writeFileSync(path,data,{flag:'wx',mode:0o444});chmodSync(path,0o444);
  }
  for(const name of ['trust','enrollment'])chmodSync(join(root,name),0o555);
  return {options:{trustRoot:join(root,'trust'),trustOwnerUid:0,
   enrollmentRoot:join(root,'enrollment'),enrollmentOwnerUid:0},dispose};
 }catch(error){try{dispose()}catch{error.osFixtureCleanupFailed=true}throw error}
}
function validateResult(output,request,fixture,sourceHash){
 exact(output,['kind','version','requestSha256','contextSha256','snapshotSha256','proof',
  'osEvidence','fixtureOnly','writesPerformed',...(fixture?['fixturePublicConfiguration']:[])]);
 jsonData(output);
 if(output.kind!=='B00106_LINUX_OS_BOUND_RESULT'||output.version!==1||output.fixtureOnly!==fixture||
  output.writesPerformed!==0||['requestSha256','contextSha256','snapshotSha256'].some(k=>output[k]!==request[k]))
  fail('PROCESS_RESULT_BINDING_MISMATCH');
 exact(output.proof,['signedEvent','attestation','signature']);
 const e=exact(output.osEvidence,['hostIdentitySha256','enrollmentSha256','trustManifestSha256',
  'custodian','verifier','observedAt','sourceManifestSha256']);
 if(!['hostIdentitySha256','enrollmentSha256','trustManifestSha256','sourceManifestSha256'].every(k=>digest(e[k]))||
  e.sourceManifestSha256!==sourceHash||!iso(e.observedAt)||
  Date.parse(e.observedAt)<Date.parse(request.value.context.notBefore)||
  Date.parse(e.observedAt)>=Date.parse(request.value.context.expiresAt))fail('EXACT_PROCESS_EVIDENCE_REQUIRED');
 for(const role of ['custodian','verifier']){
  const who=exact(e[role],['pid','uid','gid']);
  if(!['pid','uid','gid'].every(k=>Number.isSafeInteger(who[k]))||who.pid<=1||
   who.uid<=0||who.uid>=4294967295||who.uid!==who.gid)fail('NONROOT_PROCESS_IDENTITY_REQUIRED');
 }
 if(e.custodian.pid===e.verifier.pid||e.custodian.uid===e.verifier.uid)
  fail('DISTINCT_PROCESS_IDENTITIES_REQUIRED');
 if(!fixture){
  if(e.custodian.uid!==974||e.verifier.uid!==973)fail('FIXED_LIVE_IDENTITIES_REQUIRED');
  const machine=publicFile('/etc/machine-id',128).toString('utf8').trim();
  if(!/^[a-f0-9]{32}$/.test(machine)||
   sha('CST_DEV_B00106_LINUX_PENDING_HOST_IDENTITY_V1\n'+hostname()+'\n'+machine+'\n')!==e.hostIdentitySha256)
   fail('OBSERVED_HOST_CONFIGURATION_MISMATCH');
 }
}
/** Called only after DB verifies its private snapshot brand. This boundary owns
 * the process and cannot accept injected executors, paths or witness objects.
 * A returned public fixture directory must be disposed by the DB lifecycle.
 */
export async function runB00106LinuxOsProcess(input={}){
 const fixture=mode(),request=boundRequest(input);
 if(process.platform!=='linux'||process.getuid?.()!==0||process.geteuid?.()!==0||
  process.getgid?.()!==0||process.getegid?.()!==0)fail('LINUX_ROOT_RUNNER_REQUIRED');
 if(!/^24\./.test(process.versions.node))fail('NODE24_REQUIRED');
 if(!fixture&&hostname()!=='srv1792369')fail('FIXED_LIVE_HOST_REQUIRED');
 protectedPath(REPO.replace(/\/$/,''),true);publicFile(SELF);publicFile(join(dirname(SELF),'b00106-openai-solution.mjs'));
 protectedPath(process.execPath);
 const python=realpathSync('/usr/bin/python3');protectedPath(python);
 const entry=join(REPO,fixture?FIXTURE:COORDINATOR),sourceHash=sourceManifest(fixture);
 const output=await ownProcess(python,entry,fixture?'--run-bound-fixture':'--run-one-event13',request.raw,fixture);
 validateResult(output,request,fixture,sourceHash);
 // Root is trusted; the second hash rejects drift, it is not a reviewed-commit signature.
 if(sourceManifest(fixture)!==sourceHash)fail('SOURCE_CHANGED_DURING_OPERATION');
 let roots;
 try{
  if(fixture)roots=publicFixtureRoots(output.fixturePublicConfiguration,output.osEvidence);
  const proof=freeze({...output.proof,...(roots?.options??{})});
  return Object.freeze({kind:output.kind,version:output.version,requestSha256:output.requestSha256,
   contextSha256:output.contextSha256,snapshotSha256:output.snapshotSha256,proof,
   osEvidence:freeze(output.osEvidence),fixtureOnly:fixture,writesPerformed:0,
   dispose:roots?.dispose??(()=>{})});
 }catch(error){try{roots?.dispose()}catch{error.osFixtureCleanupFailed=true}throw error}
}
