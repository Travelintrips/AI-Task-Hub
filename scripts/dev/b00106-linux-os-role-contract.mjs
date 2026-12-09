// Fixed B001-06 role protocol. Only the owned Python coordinator launches this.
// No generic signing input, DB connection, runtime route or authority flag.
import {constants,openSync,closeSync,fstatSync,lstatSync,realpathSync,readSync,readFileSync,
 writeFileSync,chmodSync,mkdirSync} from 'node:fs';
import {dirname,basename,join,resolve} from 'node:path';
import {hostname} from 'node:os';
import {createHash,createPublicKey,createPrivateKey,sign,verify} from 'node:crypto';
import {createConnection} from 'node:net';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE as JOB} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {V2_CUSTODIAN_EVENT_ID as EVENT} from '../../artifacts/api-server/src/lib/b00106-postnative-v2-contract.mjs';
import {prepareB00106UnsignedEvent13Source} from '../../artifacts/api-server/src/lib/b00106-v2-event13-source-prep.mjs';
import {b00106V2ConsentSigningBytes} from '../../artifacts/api-server/src/lib/b00106-postnative-v2-signed-consent.mjs';
import {prepareB00106V2PublicTrustCandidate} from '../../artifacts/api-server/src/lib/b00106-v2-public-trust-candidate.mjs';
import {loadB00106V2LinuxEnrollment,loadB00106V2ConsentPublicSnapshot}
 from '../../artifacts/api-server/src/lib/b00106-v2-linux-enrollment.mjs';
import {inspectB00106SignedCustodianEvent13Admission}
 from '../../artifacts/api-server/src/lib/b00106-v2-event13-signed-admission.mjs';
import {B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN as DOMAIN,
 B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE as PURPOSE}
 from '../../artifacts/api-server/src/lib/b00106-v2-linux-custody-attestation.mjs';
import {prepareB00106V2LinuxEnrolledEvent13Source}
 from '../../artifacts/api-server/src/lib/b00106-v2-linux-enrolled-source.mjs';

const MAX=131072,OPTIN='DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY';
const ROOT='/var/lib/cst-b00106-linux-custody-pending';
const PROOF_DOMAIN='CST_DEV_B00106_LINUX_OS_BOUND_POSSESSION_V1\n';
const OWNER='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAYoRVy3d/34yNz/ms88XrlFwbKE3fC1lDrOBxzgn7dG4=\n-----END PUBLIC KEY-----\n';
const fail=x=>{throw Error('B00106_LINUX_OS_BOUND_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const fixtureEnv=()=>process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'&&
 process.env.NODE_TEST_CONTEXT==='child-v8'&&process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED===OPTIN;

function protectedRoot(path){
 for(let p=path;;p=dirname(p)){
  const s=lstatSync(p),sticky=['/tmp','/var/tmp'].includes(p)&&(s.mode&0o1000);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||s.gid!==0||
    ((s.mode&0o022)!==0&&!sticky)||realpathSync(p)!==p)fail('UNSAFE_ROOT_ANCESTOR');
  if(dirname(p)===p)break;
 }
}
function bytes(path,uid=0,mode=0o444,max=MAX){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC);
 try{
  const s=fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||s.uid!==uid||s.gid!==uid||(mode===null?(s.mode&0o022)!==0:(s.mode&0o777)!==mode)||
    s.size<1||s.size>max||lstatSync(path).isSymbolicLink()||realpathSync(path)!==path)
   fail('UNSAFE_FILE');
  const b=Buffer.alloc(max+1);let n=0,r;
  while(n<b.length&&(r=readSync(fd,b,n,b.length-n,null))>0)n+=r;
  const after=fstatSync(fd);
  if(n!==s.size||after.size!==s.size||s.ino!==after.ino||s.dev!==after.dev||n>max)
   fail('FILE_CHANGED_OR_OVERSIZED');
  return b.subarray(0,n);
 }finally{closeSync(fd)}
}
function json(root,name){return JSON.parse(bytes(join(root,'public',name)).toString('utf8'))}
function write(root,name,value){
 const p=join(root,name);writeFileSync(p,typeof value==='string'?value:canonicalJson(value)+'\n',
  {flag:'wx',mode:0o444});chmodSync(p,0o444);
}
function config(root){
 if(process.platform!=='linux'||resolve(root)!==root)fail('LINUX_ROOT_REQUIRED');
 const fixture=dirname(root)==='/tmp'&&/^b00106-linux-bound-fixture-[a-z0-9_]{6,32}$/.test(basename(root));
 if(fixture?!fixtureEnv():dirname(root)!=='/run/ai-task-b00106'||
  !/^os-[a-f0-9-]{36}$/.test(basename(root))||process.env.NODE_TEST_CONTEXT!==undefined||
  process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED!==undefined||process.env.NODE_ENV==='test'||
  process.env.APP_ENV!=='development'||process.env.B00106_LINUX_OS_ADMISSION_ENABLED!=='true')
  fail('FIXED_OPERATION_OR_NATURAL_TEST_CONTEXT_REQUIRED');
 protectedRoot(root);
 const s=lstatSync(root);if((s.mode&0o777)!==0o711)fail('OPERATION_DIRECTORY_MODE');
 protectedRoot(join(root,'public'));
 const c=json(root,'config.json');
 if(!exact(c,['kind','version','fixtureOnly','requestSha256','contextSha256','snapshotSha256',
  'sourceManifestSha256','hostIdentitySha256','eventNonce','custodian','verifier'])||
  c.kind!=='B00106_LINUX_OS_BOUND_CONFIG'||c.version!==1||c.fixtureOnly!==fixture||
  !['requestSha256','contextSha256','snapshotSha256','sourceManifestSha256','hostIdentitySha256'].every(k=>hex(c[k])))
  fail('EXACT_CONFIGURATION_REQUIRED');
 for(const role of ['custodian','verifier']){
  const r=c[role];
  if(!exact(r,['pid','uid','gid'])||![r.pid,r.uid,r.gid].every(Number.isSafeInteger)||
   r.pid<2||r.uid<=0||r.uid>=4294967295||r.gid!==r.uid||
   (!fixture&&r.uid!==(role==='custodian'?974:973)))fail('FIXED_DISTINCT_IDENTITY_REQUIRED');
 }
 if(c.custodian.pid===c.verifier.pid||c.custodian.uid===c.verifier.uid)fail('FIXED_DISTINCT_IDENTITY_REQUIRED');
 if(!fixture&&hostname()!=='srv1792369')fail('HOSTNAME_MISMATCH');
 protectedRoot('/etc');
 const machine=bytes('/etc/machine-id',0,null,128).toString('utf8').trim();
 if(!/^[a-f0-9]{32}$/.test(machine))fail('MACHINE_ID_REQUIRED');
 const host=sha('CST_DEV_B00106_LINUX_PENDING_HOST_IDENTITY_V1\n'+hostname()+'\n'+machine+'\n');
 if(c.hostIdentitySha256!==host)fail('ACTUAL_HOST_MISMATCH');
 return c;
}
function request(root,c){
 const raw=bytes(join(root,'public/request.json')),r=JSON.parse(raw.toString('utf8'));
 if(sha(raw)!==c.requestSha256||raw.toString()!==canonicalJson(r)+'\n'||
  !exact(r,['kind','version','context','snapshot'])||r.kind!=='B00106_LINUX_OS_BOUND_REQUEST'||r.version!==1||
  !exact(r.snapshot,['row','previousEvents','nowMs'])||!Number.isSafeInteger(r.snapshot.nowMs)||
  !exact(r.context,['operationId','notBefore','expiresAt','credentialDeadline'])||
  !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(r.context.operationId)||
  !['notBefore','expiresAt','credentialDeadline'].every(k=>iso(r.context[k]))||
  sha(canonicalJson(r.context))!==c.contextSha256||sha(canonicalJson(r.snapshot))!==c.snapshotSha256)
  fail('SEALED_REQUEST_MISMATCH');
 const start=Date.parse(r.context.notBefore),end=Date.parse(r.context.expiresAt),now=Date.now();
 if(end<=start||end-start>120000||Date.parse(r.context.credentialDeadline)<end||
  now<start||now>=end||r.snapshot.nowMs>now+5000||now-r.snapshot.nowMs>120000||
  r.snapshot.row?.id!==JOB||r.snapshot.previousEvents?.length!==12)
  fail('BOUNDED_FRESH_SNAPSHOT_CONTEXT_REQUIRED');
 return r;
}
function identity(c,role){
 const raw=readFileSync('/proc/self/status','utf8');
 const field=k=>raw.match(new RegExp('^'+k+':[\\t ]*([^\\n]*)','m'))?.[1].trim();
 const r=c[role],id=role==='custodian'?process.pid:process.ppid;
 if(id!==r.pid||field('Uid')?.split(/\s+/).some(x=>Number(x)!==r.uid)||
  field('Gid')?.split(/\s+/).some(x=>Number(x)!==r.gid)||field('Groups')!==''||
  field('NoNewPrivs')!=='1'||!['CapInh','CapPrm','CapEff','CapAmb'].every(k=>/^0+$/.test(field(k)??'')))
  fail('ACTUAL_KERNEL_ROLE_REQUIRED');
}
function roots(root,c){
 return c.fixtureOnly?{root:join(root,'enrollment'),ownerUid:0,trustRoot:join(root,'trust'),trustOwnerUid:0}:{};
}
function loaded(root,c){
 const e=loadB00106V2LinuxEnrollment(roots(root,c));
 if(e.fixtureMode!==c.fixtureOnly||e.enrollment.uid!==c.custodian.uid||
  e.enrollment.verifierUid!==c.verifier.uid||e.enrollment.hostIdentitySha256!==c.hostIdentitySha256||
  (!c.fixtureOnly&&(e.enrollment.principal!=='cst-b00106-custodian'||
   e.enrollment.verifierPrincipal!=='cst-b00106-verifier')))fail('ACTIVE_ENROLLMENT_IDENTITY_REQUIRED');
 return e;
}
function binding(root,c){
 const b=json(root,'binding.json'),e=loaded(root,c);
 if(b.enrollmentSha256!==e.enrollmentSha256||b.trustManifestSha256!==e.trustManifestSha256||
  b.enrollmentFileSha256!==e.enrollmentFileSha256||b.trustManifestFileSha256!==e.trustManifestFileSha256||
  b.verifierPublicPemFileSha256!==e.verifierPublicPemFileSha256)fail('ACTIVE_TRUST_ENROLLMENT_CHANGED');
 return e;
}
function cross(root,c,role){
 const base=c.fixtureOnly?join(root,'private'):ROOT,other=role==='custodian'?'verifier':'custodian';
 try{const fd=openSync(join(base,other,'private-key.pem'),constants.O_RDONLY|constants.O_NOFOLLOW);closeSync(fd);fail('CROSS_PRIVATE_OPEN_ALLOWED')}
 catch(e){if(e.code!=='EACCES')throw e}
}
function key(root,c,role,e){
 const base=c.fixtureOnly?join(root,'private'):ROOT,d=join(base,role),s=lstatSync(d),uid=c[role].uid;
 protectedRoot(base);
 if(!s.isDirectory()||s.isSymbolicLink()||realpathSync(d)!==d||s.uid!==uid||s.gid!==uid||
  (s.mode&0o777)!==0o700)fail('PRIVATE_DIRECTORY_CUSTODY_REQUIRED');
 const privateKey=createPrivateKey(bytes(join(d,'private-key.pem'),uid,0o600,4096));
 const pin=sha(createPublicKey(privateKey).export({type:'spki',format:'der'}));
 if(privateKey.asymmetricKeyType!=='ed25519'||pin!==e.enrollment[role==='custodian'?'custodianKeySha256':'verifierKeySha256'])
  fail('ACTIVE_PRIVATE_PUBLIC_PIN_MISMATCH');
 return privateKey;
}
function prepare(root,c){
 if(process.getuid()!==0||process.geteuid()!==0)fail('ROOT_PREPARATION_REQUIRED');
 request(root,c);
 if(c.fixtureOnly){
  const custodian=bytes(join(root,'public/custodian-public.pem'),0,0o444,2048).toString();
  const verifier=bytes(join(root,'public/verifier-public.pem'),0,0o444,2048).toString();
  const target=prepareB00106V2PublicTrustCandidate({custodianPublicPem:custodian,ownerIssuerPublicPem:OWNER});
  for(const name of ['trust','enrollment'])mkdirSync(join(root,name),{mode:0o555});
  write(join(root,'trust'),'manifest.json',target.manifestJson);
  write(join(root,'trust'),'custodian-public.pem',custodian);write(join(root,'trust'),'owner-issuer-public.pem',OWNER);
  write(join(root,'enrollment'),'verifier-public.pem',verifier);
  write(join(root,'enrollment'),'enrollment.json',{kind:'B00106_V2_LINUX_CUSTODY_ENROLLMENT',version:1,
   environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',platform:'linux',bridgeJobId:JOB,eventId:EVENT,
   sourceCommit:POSTNATIVE_SOURCE,hostIdentitySha256:c.hostIdentitySha256,principal:'cst_fixture_custodian',
   uid:c.custodian.uid,verifierPrincipal:'cst_fixture_verifier',verifierUid:c.verifier.uid,
   custodianKeySha256:target.manifest.spkiSha256.custodian,
   verifierKeySha256:sha(createPublicKey(verifier).export({type:'spki',format:'der'})),
   ownerIssuerKeySha256:target.manifest.spkiSha256.ownerIssuer});
 }
 const e=loaded(root,c);
 write(join(root,'public'),'binding.json',{enrollmentSha256:e.enrollmentSha256,trustManifestSha256:e.trustManifestSha256,
  enrollmentFileSha256:e.enrollmentFileSha256,trustManifestFileSha256:e.trustManifestFileSha256,
  verifierPublicPemFileSha256:e.verifierPublicPemFileSha256});
 return {prepared:true};
}
function source(root,c,ch){
 const r=request(root,c);
 if(!exact(ch,['kind','version','requestSha256','nonce','observedAt'])||
  ch.kind!=='B00106_LINUX_OS_BOUND_CHALLENGE'||ch.version!==1||ch.requestSha256!==c.requestSha256||
  !iso(ch.observedAt)||Date.now()-Date.parse(ch.observedAt)>10000||Date.parse(ch.observedAt)>Date.now()+1000||
  typeof ch.nonce!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(ch.nonce)||
  Buffer.from(ch.nonce,'base64url').toString('base64url')!==ch.nonce||ch.nonce===c.eventNonce)
  fail('FRESH_KERNEL_OBSERVATION_CHALLENGE_REQUIRED');
 const made=prepareB00106UnsignedEvent13Source({row:r.snapshot.row,events:r.snapshot.previousEvents,
  nowMs:Date.parse(ch.observedAt),nonceBase64url:c.eventNonce,deviceObservedAt:ch.observedAt});
 if(Date.parse(made.unsignedEvent.payload.authProof.expiresAt)>Date.parse(r.context.expiresAt))
  fail('EVENT_EXCEEDS_OPERATION_CONTEXT');
 return {r,made};
}
function possession(c,ch,made,e){
 return Buffer.from(PROOF_DOMAIN+canonicalJson({version:1,environment:'CST-DEV',jobId:JOB,eventId:EVENT,
  requestSha256:c.requestSha256,contextSha256:c.contextSha256,snapshotSha256:c.snapshotSha256,
  sourceManifestSha256:c.sourceManifestSha256,hostIdentitySha256:c.hostIdentitySha256,
  enrollmentSha256:e.enrollmentSha256,payloadSha256:made.signingPayloadSha256,
  custodian:c.custodian,verifier:c.verifier,nonce:ch.nonce,observedAt:ch.observedAt})+'\n');
}
function signature(value){
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(value)||
  Buffer.from(value,'base64url').toString('base64url')!==value)fail('CANONICAL_SIGNATURE_REQUIRED');
 return Buffer.from(value,'base64url');
}
async function line(socket){
 return await new Promise((ok,bad)=>{
  let raw=Buffer.alloc(0);
  socket.once('error',bad);socket.once('end',()=>bad(Error('B00106_LINUX_OS_BOUND_EARLY_EOF')));
  socket.on('data',chunk=>{raw=Buffer.concat([raw,chunk]);if(raw.length>MAX){socket.destroy();bad(Error('B00106_LINUX_OS_BOUND_OVERSIZE'));return}
   const at=raw.indexOf(10);if(at>=0){socket.removeAllListeners('data');
    if(at!==raw.length-1){bad(Error('B00106_LINUX_OS_BOUND_EXTRA_MESSAGE'));return}
    try{ok(JSON.parse(raw.subarray(0,at).toString('utf8')))}catch{bad(Error('B00106_LINUX_OS_BOUND_JSON_REQUIRED'))}}});
 });
}
async function signer(root,c){
 identity(c,'custodian');request(root,c);const e=binding(root,c);cross(root,c,'custodian');
 const socket=createConnection(join(root,'socket/channel.sock'));socket.setTimeout(3000,()=>socket.destroy(Error('B00106_LINUX_OS_BOUND_TIMEOUT')));
 await new Promise((ok,bad)=>{socket.once('connect',ok);socket.once('error',bad)});
 try{
  const ch=await line(socket),{made}=source(root,c,ch),privateKey=key(root,c,'custodian',e);
  const out={kind:'B00106_LINUX_OS_BOUND_SIGNER_RESPONSE',version:1,requestSha256:c.requestSha256,
   claimedPid:process.pid,claimedUid:process.getuid(),claimedGid:process.getgid(),
   eventSignature:sign(null,b00106V2ConsentSigningBytes('custodian',made.unsignedEvent),privateKey).toString('base64url'),
   possessionSignature:sign(null,possession(c,ch,made,e),privateKey).toString('base64url')};
  await new Promise((ok,bad)=>{socket.once('error',bad);socket.end(canonicalJson(out)+'\n',ok)});
 }finally{socket.destroy()}
}
function verifyRole(root,c,input){
 identity(c,'verifier');const e=binding(root,c);
 if(!exact(input,['response','challenge','witness']))fail('FIXED_WITNESS_INPUT_REQUIRED');
 const {response:s,challenge:ch,witness:w}=input,{r,made}=source(root,c,ch);
 if(!exact(w,['custodian','verifier','observedAt'])||canonicalJson(w.custodian)!==canonicalJson(c.custodian)||
  canonicalJson(w.verifier)!==canonicalJson(c.verifier)||w.observedAt!==ch.observedAt||
  !exact(s,['kind','version','requestSha256','claimedPid','claimedUid','claimedGid','eventSignature','possessionSignature'])||
  s.kind!=='B00106_LINUX_OS_BOUND_SIGNER_RESPONSE'||s.version!==1||s.requestSha256!==c.requestSha256||
  s.claimedPid!==c.custodian.pid||s.claimedUid!==c.custodian.uid||s.claimedGid!==c.custodian.gid)
  fail('KERNEL_PEER_IDENTITY_MISMATCH');
 const pub=loadB00106V2ConsentPublicSnapshot(c.fixtureOnly?{trustRoot:join(root,'trust'),trustOwnerUid:0}:{});
 if(pub.manifestSha256!==e.trustManifestSha256)fail('MIXED_TRUST_SNAPSHOT');
 const publicKey=createPublicKey(pub.custodianPublicPem);
 if(!verify(null,possession(c,ch,made,e),publicKey,signature(s.possessionSignature)))fail('POSSESSION_SIGNATURE_INVALID');
 const signedEvent=structuredClone(made.unsignedEvent);signedEvent.payload.authProof.signature=s.eventSignature;
 const checked=inspectB00106SignedCustodianEvent13Admission({row:r.snapshot.row,previousEvents:r.snapshot.previousEvents,
  signedEvent,nowMs:Date.now(),...(c.fixtureOnly?{trustRoot:join(root,'trust'),trustOwnerUid:0}:{})});
 if(checked.trustManifestSha256!==e.trustManifestSha256||checked.pinnedCustodianKeySha256!==e.enrollment.custodianKeySha256)
  fail('MIXED_TRUST_SNAPSHOT');
 const a={version:2,environment:'CST-DEV',platform:'linux',principal:e.enrollment.principal,uid:e.enrollment.uid,
  jobId:JOB,eventId:'B00106_V2_CUSTODIAN_EVENT13',purpose:PURPOSE,sourceSha256:sha(POSTNATIVE_SOURCE),
  payloadSha256:checked.custodianSigningPayloadSha256,custodianKeySha256:e.enrollment.custodianKeySha256,
  nonce:ch.nonce,observedAt:ch.observedAt,expiresAt:new Date(Math.min(Date.parse(ch.observedAt)+45000,
   Date.parse(r.context.expiresAt),Date.parse(signedEvent.payload.authProof.expiresAt))).toISOString(),
  hostIdentitySha256:e.enrollment.hostIdentitySha256,enrollmentSha256:e.enrollmentSha256};
 cross(root,c,'verifier');
 return {proof:{signedEvent,attestation:a,signature:sign(null,Buffer.from(DOMAIN+canonicalJson(a)+'\n'),
  key(root,c,'verifier',e)).toString('base64url')},witness:w};
}
function final(root,c,bundle){
 if(process.getuid()!==0||process.geteuid()!==0||!exact(bundle,['proof','witness']))fail('ROOT_FINAL_REQUIRED');
 const r=request(root,c),e=binding(root,c),w=bundle.witness;
 if(canonicalJson(w.custodian)!==canonicalJson(c.custodian)||canonicalJson(w.verifier)!==canonicalJson(c.verifier)||
  w.observedAt!==bundle.proof.attestation.observedAt)fail('FINAL_PEER_BINDING_MISMATCH');
 const options=c.fixtureOnly?{enrollmentRoot:join(root,'enrollment'),enrollmentOwnerUid:0,trustRoot:join(root,'trust'),trustOwnerUid:0}:{};
 const out=prepareB00106V2LinuxEnrolledEvent13Source({...bundle.proof,row:r.snapshot.row,
  previousEvents:r.snapshot.previousEvents,nowMs:Date.now(),...options});
 if(out.fixtureMode!==c.fixtureOnly||out.enrollmentSha256!==e.enrollmentSha256||
  out.trustManifestSha256!==e.trustManifestSha256||out.writesPerformed!==0||
  ['hostIdentityAuthenticated','signerOsPrincipalAuthenticated','privateKeyCustodyAuthenticated',
   'actualEvent13Recorded','grantsClaim','grantsWorker','grantsAck'].some(k=>out[k]!==false))
  fail('SOURCE_BOUNDARY_CHANGED');
 const result={kind:'B00106_LINUX_OS_BOUND_RESULT',version:1,requestSha256:c.requestSha256,
  contextSha256:c.contextSha256,snapshotSha256:c.snapshotSha256,proof:bundle.proof,
  osEvidence:{hostIdentitySha256:c.hostIdentitySha256,enrollmentSha256:e.enrollmentSha256,
   trustManifestSha256:e.trustManifestSha256,custodian:c.custodian,verifier:c.verifier,
   observedAt:w.observedAt,sourceManifestSha256:c.sourceManifestSha256},
  fixtureOnly:c.fixtureOnly,writesPerformed:0};
 if(c.fixtureOnly){
  const pub=loadB00106V2ConsentPublicSnapshot({trustRoot:join(root,'trust'),trustOwnerUid:0});
  result.fixturePublicConfiguration={enrollment:e.enrollment,trustManifest:pub.manifest,
   custodianPublicPem:pub.custodianPublicPem,verifierPublicPem:e.verifierPublicPem,ownerIssuerPublicPem:pub.ownerIssuerPublicPem};
 }
 return result;
}
async function input(){
 const chunks=[];let n=0;
 for await(const c of process.stdin){n+=c.length;if(n>MAX)fail('INPUT_TOO_LARGE');chunks.push(c)}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
try{
 const [mode,root,...extra]=process.argv.slice(2);
 if(extra.length||!['prepare','signer','verify','final'].includes(mode))fail('FIXED_ROLE_COMMAND_REQUIRED');
 const c=config(root);
 if(mode==='signer')await signer(root,c);
 else process.stdout.write(canonicalJson(mode==='prepare'?prepare(root,c):
  mode==='verify'?verifyRole(root,c,await input()):final(root,c,await input()))+'\n');
}catch(error){
 const safe=String(error?.message??'').match(/^B00106_[A-Z0-9_]+$/)?.[0]??'B00106_LINUX_OS_BOUND_REJECTED';
 process.stderr.write(safe+'\n');process.exitCode=2;
}
