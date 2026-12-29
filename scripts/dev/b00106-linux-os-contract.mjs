// LOCAL Linux OS fixture only. No production signer, key path option, DB or grant.
// The Python harness owns root-controlled inputs and launches each role once.
import {constants,openSync,fstatSync,readFileSync,closeSync,lstatSync,realpathSync,
 mkdirSync,writeFileSync,chmodSync} from 'node:fs';
import {join,dirname,basename,resolve} from 'node:path';
import {hostname} from 'node:os';
import {createHash,createPrivateKey,createPublicKey,sign,verify,generateKeyPairSync} from 'node:crypto';
import {createConnection,Socket} from 'node:net';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,B006_RECLAIM_INSTRUCTION_SHA}
 from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_REFRESH_CUSTODIAN,
 POSTNATIVE_REFRESH_OWNER,POSTNATIVE_RUN,POSTNATIVE_SOURCE,POSTNATIVE_IMMUTABLE}
 from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {V2_CUSTODIAN_EVENT_ID} from '../../artifacts/api-server/src/lib/b00106-postnative-v2-contract.mjs';
import {prepareB00106UnsignedEvent13Source}
 from '../../artifacts/api-server/src/lib/b00106-v2-event13-source-prep.mjs';
import {b00106V2ConsentSigningBytes}
 from '../../artifacts/api-server/src/lib/b00106-postnative-v2-signed-consent.mjs';
import {prepareB00106V2PublicTrustCandidate}
 from '../../artifacts/api-server/src/lib/b00106-v2-public-trust-candidate.mjs';
import {b00106V2LinuxEnrollmentSha256,loadB00106V2LinuxEnrollment}
 from '../../artifacts/api-server/src/lib/b00106-v2-linux-enrollment.mjs';
import {inspectB00106SignedCustodianEvent13Admission}
 from '../../artifacts/api-server/src/lib/b00106-v2-event13-signed-admission.mjs';
import {B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN as DOMAIN,
 B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE as PURPOSE,inspectB00106LinuxCustodyAttestation}
 from '../../artifacts/api-server/src/lib/b00106-v2-linux-custody-attestation.mjs';
import {prepareB00106V2LinuxEnrolledEvent13Source}
 from '../../artifacts/api-server/src/lib/b00106-v2-linux-enrolled-source.mjs';

const OPTIN='DISPOSABLE_LOCAL_LINUX_OS_ONLY';
const PROOF_DOMAIN='CST_DEV_B00106_LINUX_OS_FIXTURE_POSSESSION_V1\n';
const MAX=32768;
const fail=code=>{throw Error('B00106_LINUX_OS_FIXTURE_'+code)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const stamp=x=>new Date(x).toISOString();
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const orig='abcdefab-1234-4000-8000-abcdefabcdef',second=id(102),third=id(103);
const sender='cst-dev-independent-source-verifier';
const OWNER_PUBLIC='-----BEGIN PUBLIC KEY-----\n'+
 'MCowBQYDK2VwAyEAYoRVy3d/34yNz/ms88XrlFwbKE3fC1lDrOBxzgn7dG4=\n'+
 '-----END PUBLIC KEY-----\n';
const CASES=['positive','wrong_uid','root_uid','shared_uid','forged_uid','forged_pid',
 'inherited_root_socket','changed_request','changed_payload','changed_domain','changed_key','oversized_message','timeout'];

function secureFile(path,uid,mode,max=MAX){
 const parent=lstatSync(dirname(path));
 if(!parent.isDirectory()||parent.isSymbolicLink()||realpathSync(dirname(path))!==dirname(path)||
   (parent.mode&0o022)!==0)fail('UNSAFE_PARENT');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_CLOEXEC);
 try{
  const s=fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||s.uid!==uid||(s.mode&0o777)!==mode||
    s.size<1||s.size>max)fail('UNSAFE_FILE');
  const b=readFileSync(fd);
  if(b.length!==s.size)fail('FILE_SIZE_CHANGED');
  return b;
 }finally{closeSync(fd)}
}
function publicJson(root,name){return JSON.parse(secureFile(join(root,'public',name),0,0o444).toString('utf8'))}
function config(root){
 if(process.platform!=='linux'||process.env.B00106_LINUX_OS_FIXTURE_ENABLED!==OPTIN||
   process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development')
  fail('EXPLICIT_LOCAL_FIXTURE_ONLY');
 if(typeof root!=='string'||dirname(root)!=='/tmp'||
   !/^b00106-linux-os-[a-z0-9_]{6,32}$/.test(basename(root))||resolve(root)!==root)
  fail('DISPOSABLE_TEMP_ROOT_REQUIRED');
 const s=lstatSync(root);
 if(!s.isDirectory()||s.isSymbolicLink()||realpathSync(root)!==root||s.uid!==0||
   (s.mode&0o777)!==0o711)fail('ROOT_CONTROLLED_FIXTURE_REQUIRED');
 const c=publicJson(root,'config.json');
 if(!exact(c,['kind','version','runId','case','custodian','verifier','hostIdentitySha256',
   'observedAt','eventNonce','nodePath'])||c.kind!=='B00106_LINUX_OS_DISPOSABLE_CONFIGURATION'||
   c.version!==1||!CASES.includes(c.case)||!/^[a-f0-9]{32}$/.test(c.runId)||
   c.nodePath!==process.execPath||realpathSync(c.nodePath)!==c.nodePath)
  fail('EXACT_CONFIGURATION_REQUIRED');
 for(const role of ['custodian','verifier']){
  const r=c[role];
  if(!exact(r,['uid','gid','pid'])||![r.uid,r.gid,r.pid].every(Number.isSafeInteger)||
    r.uid<=0||r.gid<=0||r.uid>=4294967295||r.gid>=4294967295||r.pid<=1)
   fail('NONROOT_IDENTITIES_REQUIRED');
 }
 if(c.custodian.uid===c.verifier.uid||c.custodian.gid===c.verifier.gid||
   c.custodian.pid===c.verifier.pid)fail('DISTINCT_IDENTITIES_REQUIRED');
 const localHost=sha('CST_DEV_B00106_LINUX_OS_FIXTURE_HOST_V1\n'+hostname()+'\n'+
   readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()+'\n'+c.runId+'\n');
 if(localHost!==c.hostIdentitySha256)fail('HOST_OBSERVATION_MISMATCH');
 return c;
}
function status(){
 const s=readFileSync('/proc/self/status','utf8');
 const n=key=>s.match(new RegExp('^'+key+':[ \\t]*(\\S+)','m'))?.[1];
 const groupLine=s.match(/^Groups:[\t ]*([^\n]*)$/m);
 if(!groupLine)fail('KERNEL_GROUPS_REQUIRED');
 return {pid:process.pid,uid:process.getuid(),euid:process.geteuid(),gid:process.getgid(),
  egid:process.getegid(),groups:groupLine[1].trim()?groupLine[1].trim().split(/\s+/).map(Number):[],
  noNewPrivileges:n('NoNewPrivs')==='1',
  capsEmpty:['CapInh','CapPrm','CapEff','CapAmb'].every(k=>/^0+$/.test(n(k)??''))};
}
function identity(c,role){
 const s=status(),r=c[role];
 if(s.uid!==r.uid||s.euid!==r.uid||s.gid!==r.gid||s.egid!==r.gid||
   s.groups.length!==0||!s.noNewPrivileges||!s.capsEmpty||
   (role==='custodian'?s.pid!==r.pid:process.ppid!==r.pid))
  fail('ACTUAL_ROLE_IDENTITY_REQUIRED');
 return s;
}
function privateKey(root,c,role){
 const d=join(root,role+'-private'),s=lstatSync(d),r=c[role];
 if(!s.isDirectory()||s.isSymbolicLink()||realpathSync(d)!==d||
   s.uid!==r.uid||s.gid!==r.gid||(s.mode&0o777)!==0o700)
  fail('PRIVATE_DIRECTORY_CUSTODY_REQUIRED');
 const key=createPrivateKey(secureFile(join(d,'key.pem'),r.uid,0o600,4096));
 if(key.asymmetricKeyType!=='ed25519')fail('ED25519_FIXTURE_REQUIRED');
 const pem=secureFile(join(root,'public',role+'-public.pem'),0,0o444,2048).toString('utf8');
 if(sha(createPublicKey(key).export({type:'spki',format:'der'}))!==
   sha(createPublicKey(pem).export({type:'spki',format:'der'})))fail('PRIVATE_PUBLIC_PIN_MISMATCH');
 return key;
}
function crossAccessDenied(root,role){
 const other=role==='custodian'?'verifier':'custodian';
 try{readFileSync(join(root,other+'-private','key.pem'));fail('CROSS_PRIVATE_ACCESS_ALLOWED')}
 catch(e){if(e.code!=='EACCES')throw e}
 return true;
}
function writePublic(dir,name,content){
 const path=join(dir,name);
 writeFileSync(path,content,{flag:'wx',mode:0o444});chmodSync(path,0o444);
}

function legacy(nowMs){
 const at=nowMs-620000;
 const row={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,source:'OPENCLAW',external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',expected_callback_id:B006_RECLAIM_CALLBACK,batch_status:'PENDING',bridge_status:'RUNNING',owner:'gpt02-dev',callback_id:null,callback_received_at:null,result_verified_at:null,evidence:[],lease_token:third,lease_until:stamp(at-1800000)};
 const ev=[
  {id:id(1),kind:'JOB_CREATED',sender:'OPENCLAW',event_id:'created:'+B006_RECLAIM_BRIDGE,payload:{}},
  {id:id(2),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+orig,payload:{}},
  {id:id(3),kind:'B00106_NO_EFFECT_VERIFIED',sender,event_id:'verify-original',payload:{originalClaimReceiptId:id(2),originalFenceSha256:sha(orig),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,evidenceSha256:'a'.repeat(64)}},
  {id:id(4),kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',event_id:'owner-original',payload:{originalClaimReceiptId:id(2),custodianReceiptId:id(3),evidenceSha256:'a'.repeat(64)}},
  {id:id(5),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+second,payload:{b006NoEffectReclaim:true,originalClaimReceiptId:id(2),custodianReceiptId:id(3),ownerReceiptId:id(4),evidenceSha256:'a'.repeat(64)}},
  {id:id(6),kind:'B00106_NO_EFFECT_RETRY1_VERIFIED',sender,event_id:'verify-retry1',payload:{originalClaimReceiptId:id(2),currentClaimReceiptId:id(5),currentFenceSha256:sha(second),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256,evidenceSha256:'b'.repeat(64)}},
  {id:id(7),kind:'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED',sender:'OWNER',event_id:'owner-retry1',payload:{currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:'b'.repeat(64)}},
  {id:id(8),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+third,payload:{b006NoEffectRetry1:true,currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7),evidenceSha256:'b'.repeat(64),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256}}
 ];
 const body={thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,...POSTNATIVE_IMMUTABLE,evidenceSha256:'c'.repeat(64),deviceObservedAt:stamp(at-30000)};
 ev.push({id:id(9),kind:POSTNATIVE_CUSTODIAN,sender,event_id:'b00106-postnative-verified:'+B006_RECLAIM_BRIDGE,received_at:stamp(at-25000),payload:body});
 ev.push({id:id(10),kind:POSTNATIVE_OWNER,sender:'OWNER',event_id:'b00106-postnative-owner-approved:'+B006_RECLAIM_BRIDGE,received_at:stamp(at-10000),payload:{thirdClaimReceiptId:id(8),custodianReceiptId:id(9),evidenceSha256:body.evidenceSha256,ownerId:'synthetic-old-owner'}});
 ev.push({id:id(11),kind:POSTNATIVE_REFRESH_CUSTODIAN,sender,event_id:'refreshed-custodian-once',received_at:stamp(at+285000),payload:{...POSTNATIVE_IMMUTABLE,previousCustodianReceiptId:id(9),previousOwnerReceiptId:id(10),thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,evidenceSha256:body.evidenceSha256,deviceObservedAt:stamp(at+280000)}});
 ev.push({id:id(12),kind:POSTNATIVE_REFRESH_OWNER,sender:'OWNER',event_id:'refreshed-owner-once',received_at:stamp(at+300000),payload:{thirdClaimReceiptId:id(8),previousOwnerReceiptId:id(10),custodianReceiptId:id(11),evidenceSha256:body.evidenceSha256,ownerId:'synthetic-renewed-owner'}});
 return {row,events:ev};
}

function prepare(root,c){
 if(process.getuid()!==0||process.geteuid()!==0)fail('PREPARE_ROOT_ONLY');
 const custodianPem=secureFile(join(root,'public','custodian-public.pem'),0,0o444,2048).toString('utf8');
 const verifierPem=secureFile(join(root,'public','verifier-public.pem'),0,0o444,2048).toString('utf8');
 const target=prepareB00106V2PublicTrustCandidate({custodianPublicPem:custodianPem,ownerIssuerPublicPem:OWNER_PUBLIC});
 const trust=join(root,'trust'),enrollmentRoot=join(root,'enrollment');
 mkdirSync(trust,{mode:0o555});mkdirSync(enrollmentRoot,{mode:0o555});
 for(const [name,value] of [['manifest.json',target.manifestJson],
  ['custodian-public.pem',custodianPem],['owner-issuer-public.pem',OWNER_PUBLIC]])
  writePublic(trust,name,value);
 const enrollment={kind:'B00106_V2_LINUX_CUSTODY_ENROLLMENT',version:1,environment:'CST-DEV',
  projectRef:'xssrfshdrtdfupgqwfdw',platform:'linux',bridgeJobId:B006_RECLAIM_BRIDGE,
  eventId:V2_CUSTODIAN_EVENT_ID,sourceCommit:POSTNATIVE_SOURCE,hostIdentitySha256:c.hostIdentitySha256,
  principal:'cst_fixture_custodian',uid:c.custodian.uid,verifierPrincipal:'cst_fixture_verifier',
  verifierUid:c.verifier.uid,custodianKeySha256:target.manifest.spkiSha256.custodian,
  verifierKeySha256:sha(createPublicKey(verifierPem).export({type:'spki',format:'der'})),
  ownerIssuerKeySha256:target.manifest.spkiSha256.ownerIssuer};
 writePublic(enrollmentRoot,'enrollment.json',canonicalJson(enrollment)+'\n');
 writePublic(enrollmentRoot,'verifier-public.pem',verifierPem);
 const nowMs=Date.now(),{row,events}=legacy(nowMs);
 const made=prepareB00106UnsignedEvent13Source({row,events,nowMs,
  nonceBase64url:c.eventNonce,deviceObservedAt:c.observedAt});
 const request={kind:'B00106_LINUX_OS_FIXED_EVENT13_FIXTURE',version:1,runId:c.runId,
  row,events,nowMs,nonceBase64url:c.eventNonce,deviceObservedAt:c.observedAt,
  unsignedEvent:made.unsignedEvent,signingPayloadSha256:made.signingPayloadSha256};
 const text=canonicalJson(request)+'\n';
 writePublic(join(root,'public'),'request.json',text);
 writePublic(join(root,'public'),'seal.json',canonicalJson({
  kind:'B00106_LINUX_OS_ROOT_REQUEST_SEAL',configSha256:sha(secureFile(join(root,'public','config.json'),0,0o444)),
  requestSha256:sha(text)})+'\n');
 return {requestSha256:sha(text),enrollmentSha256:b00106V2LinuxEnrollmentSha256(enrollment)};
}
function request(root,c){
 const seal=publicJson(root,'seal.json');
 const bytes=secureFile(join(root,'public','request.json'),0,0o444);
 if(!exact(seal,['kind','configSha256','requestSha256'])||
   seal.kind!=='B00106_LINUX_OS_ROOT_REQUEST_SEAL'||
   seal.configSha256!==sha(secureFile(join(root,'public','config.json'),0,0o444))||
   seal.requestSha256!==sha(bytes))fail('ROOT_REQUEST_SEAL_MISMATCH');
 const r=JSON.parse(bytes.toString('utf8'));
 if(!exact(r,['kind','version','runId','row','events','nowMs','nonceBase64url',
  'deviceObservedAt','unsignedEvent','signingPayloadSha256'])||
  r.kind!=='B00106_LINUX_OS_FIXED_EVENT13_FIXTURE'||r.version!==1||r.runId!==c.runId)
  fail('EXACT_STRUCTURED_REQUEST_REQUIRED');
 const made=prepareB00106UnsignedEvent13Source({row:r.row,events:r.events,nowMs:r.nowMs,
  nonceBase64url:r.nonceBase64url,deviceObservedAt:r.deviceObservedAt});
 if(canonicalJson(made.unsignedEvent)!==canonicalJson(r.unsignedEvent)||
   made.signingPayloadSha256!==r.signingPayloadSha256||
   Date.now()>=Date.parse(r.unsignedEvent.payload.authProof.expiresAt))
  fail('STRUCTURED_REQUEST_CHANGED_OR_EXPIRED');
 return {...r,requestSha256:seal.requestSha256,signingBytes:made.signingBytes};
}
function loaded(root){
 return loadB00106V2LinuxEnrollment({root:join(root,'enrollment'),ownerUid:0,
  trustRoot:join(root,'trust'),trustOwnerUid:0});
}
function proofBytes(c,r,ch,loadedConfig){
 if(!exact(ch,['kind','version','requestSha256','nonce','observedAt'])||
   ch.kind!=='B00106_LINUX_OS_FRESH_POSSESSION_CHALLENGE'||ch.version!==1||
   ch.requestSha256!==r.requestSha256||typeof ch.nonce!=='string'||
   !/^[A-Za-z0-9_-]{43}$/.test(ch.nonce)||Buffer.from(ch.nonce,'base64url').length!==32||
   Buffer.from(ch.nonce,'base64url').toString('base64url')!==ch.nonce||
   ch.nonce===r.nonceBase64url||!Number.isFinite(Date.parse(ch.observedAt))||
   Date.now()-Date.parse(ch.observedAt)>10000||Date.parse(ch.observedAt)>Date.now()+1000)
  fail('FRESH_FIXED_CHALLENGE_REQUIRED');
 return Buffer.from(PROOF_DOMAIN+canonicalJson({
  version:1,environment:'CST-DEV',jobId:B006_RECLAIM_BRIDGE,eventId:V2_CUSTODIAN_EVENT_ID,
  runId:c.runId,requestSha256:r.requestSha256,payloadSha256:r.signingPayloadSha256,
  nonce:ch.nonce,observedAt:ch.observedAt,custodianPid:c.custodian.pid,
  custodianUid:c.custodian.uid,custodianGid:c.custodian.gid,
  hostIdentitySha256:c.hostIdentitySha256,enrollmentSha256:loadedConfig.enrollmentSha256
 })+'\n','utf8');
}
function line(socket){
 return new Promise((resolveLine,reject)=>{
  let b=Buffer.alloc(0);
  const bad=()=>reject(Error('B00106_LINUX_OS_FIXTURE_SOCKET_CLOSED'));
  socket.once('error',reject);socket.once('end',bad);
  socket.on('data',chunk=>{
   b=Buffer.concat([b,chunk]);
   if(b.length>MAX){socket.destroy();reject(Error('B00106_LINUX_OS_FIXTURE_MESSAGE_TOO_LARGE'));return}
   const pos=b.indexOf(10);
   if(pos>=0){
    if(pos!==b.length-1){socket.destroy();reject(Error('B00106_LINUX_OS_FIXTURE_EXTRA_MESSAGE'));return}
    socket.removeAllListeners('data');socket.removeListener('end',bad);
    try{resolveLine(JSON.parse(b.subarray(0,pos).toString('utf8')))}catch{reject(Error('B00106_LINUX_OS_FIXTURE_JSON_REQUIRED'))}
   }
  });
 });
}
async function signer(root,c){
 const actual=identity(c,'custodian'),r=request(root,c),enrolled=loaded(root);
 const denied=crossAccessDenied(root,'custodian');
 let socket;
 if(c.case==='inherited_root_socket'){
  const fd=Number(process.env.B00106_LINUX_OS_INHERITED_SOCKET_FD);
  if(!Number.isInteger(fd)||fd<3)fail('FIXED_INHERITED_SOCKET_TEST_REQUIRED');
  socket=new Socket({fd,readable:true,writable:true});
 }else{
  socket=createConnection(join(root,'socket','channel.sock'));
  await new Promise((ok,bad)=>{socket.once('connect',ok);socket.once('error',bad)});
 }
 socket.setTimeout(2500,()=>socket.destroy(Error('B00106_LINUX_OS_FIXTURE_SOCKET_TIMEOUT')));
 try{
  const ch=await line(socket);
  if(c.case==='oversized_message'){
   await new Promise((ok,bad)=>{socket.once('error',bad);socket.end('x'.repeat(MAX+1)+'\n',ok)});
   return;
  }
  if(c.case==='timeout'){await new Promise(resolveDelay=>setTimeout(resolveDelay,4000));fail('TIMEOUT_TEST_MUST_NOT_COMPLETE')}
  let proof=proofBytes(c,r,ch,enrolled),eventBytes=b00106V2ConsentSigningBytes('custodian',r.unsignedEvent);
  let key=privateKey(root,c,'custodian');
  // Closed fault vocabulary exists only inside this disposable fixture.
  if(c.case==='changed_payload'){
   const altered=structuredClone(r.unsignedEvent);altered.payload.evidenceSha256='f'.repeat(64);
   eventBytes=b00106V2ConsentSigningBytes('custodian',altered);
  }
  if(c.case==='changed_domain')proof=Buffer.concat([Buffer.from('WRONG_FIXTURE_DOMAIN\n'),proof]);
  if(c.case==='changed_key')key=generateKeyPairSync('ed25519').privateKey;
  const response={kind:'B00106_LINUX_OS_FIXED_SIGNER_RESPONSE',version:1,runId:c.runId,
   requestSha256:r.requestSha256,claimedPid:actual.pid,claimedUid:actual.uid,claimedGid:actual.gid,
   eventSignature:sign(null,eventBytes,key).toString('base64url'),
   possessionSignature:sign(null,proof,key).toString('base64url'),crossPrivateAccessDenied:denied};
  if(c.case==='forged_uid')response.claimedUid++;
  if(c.case==='forged_pid')response.claimedPid++;
  await new Promise((ok,bad)=>{socket.once('error',bad);socket.end(JSON.stringify(response)+'\n',ok)});
 }finally{socket.destroy()}
}
function signature(s){
 if(typeof s!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(s)||
   Buffer.from(s,'base64url').toString('base64url')!==s)fail('CANONICAL_SIGNATURE_REQUIRED');
 return Buffer.from(s,'base64url');
}
async function stdinJson(){
 let text='';for await(const chunk of process.stdin){text+=chunk;if(Buffer.byteLength(text)>MAX)fail('INPUT_TOO_LARGE')}
 try{return JSON.parse(text)}catch{fail('JSON_INPUT_REQUIRED')}
}
function verifyAndAttest(root,c,input){
 identity(c,'verifier');
 const r=request(root,c),enrolled=loaded(root);
 if(!exact(input,['response','challenge','witness']))fail('EXACT_WITNESS_INPUT_REQUIRED');
 const {response:s,challenge:ch,witness:w}=input;
 if(!exact(w,['pid','uid','gid','observedAt','verifierPid','verifierUid','verifierGid',
   'verifierNoNewPrivileges','verifierGroupsEmpty','signerNoNewPrivileges','signerGroupsEmpty',
   'signerCapabilitiesEmpty','verifierCapabilitiesEmpty'])||
   w.pid!==c.custodian.pid||w.uid!==c.custodian.uid||w.gid!==c.custodian.gid||
   w.verifierPid!==c.verifier.pid||w.verifierUid!==c.verifier.uid||
   w.verifierGid!==c.verifier.gid||w.verifierNoNewPrivileges!==true||
   w.verifierGroupsEmpty!==true||w.signerNoNewPrivileges!==true||w.signerGroupsEmpty!==true||
   w.signerCapabilitiesEmpty!==true||w.verifierCapabilitiesEmpty!==true||w.observedAt!==ch.observedAt)fail('KERNEL_WITNESS_MISMATCH');
 if(!exact(s,['kind','version','runId','requestSha256','claimedPid','claimedUid','claimedGid',
   'eventSignature','possessionSignature','crossPrivateAccessDenied'])||
   s.kind!=='B00106_LINUX_OS_FIXED_SIGNER_RESPONSE'||s.version!==1||s.runId!==c.runId||
   s.requestSha256!==r.requestSha256||s.claimedPid!==w.pid||s.claimedUid!==w.uid||
   s.claimedGid!==w.gid||s.crossPrivateAccessDenied!==true)fail('CLAIMED_PEER_IDENTITY_MISMATCH');
 const publicKey=createPublicKey(secureFile(join(root,'public','custodian-public.pem'),0,0o444,2048));
 if(!verify(null,proofBytes(c,r,ch,enrolled),publicKey,signature(s.possessionSignature)))
  fail('FRESH_POSSESSION_SIGNATURE_INVALID');
 const signedEvent=structuredClone(r.unsignedEvent);signedEvent.payload.authProof.signature=s.eventSignature;
 const nowMs=Date.now();
 const checked=inspectB00106SignedCustodianEvent13Admission({row:r.row,previousEvents:r.events,
  signedEvent,nowMs,trustRoot:join(root,'trust'),trustOwnerUid:0});
 const e=enrolled.enrollment;
 const attestation={version:2,environment:'CST-DEV',platform:'linux',principal:e.principal,uid:e.uid,
  jobId:B006_RECLAIM_BRIDGE,eventId:'B00106_V2_CUSTODIAN_EVENT13',purpose:PURPOSE,
  sourceSha256:sha(POSTNATIVE_SOURCE),payloadSha256:checked.custodianSigningPayloadSha256,
  custodianKeySha256:e.custodianKeySha256,nonce:ch.nonce,observedAt:w.observedAt,
  expiresAt:stamp(Math.min(Date.parse(w.observedAt)+45000,Date.parse(signedEvent.payload.authProof.expiresAt))),
  hostIdentitySha256:e.hostIdentitySha256,enrollmentSha256:enrolled.enrollmentSha256};
 const denied=crossAccessDenied(root,'verifier');
 const sig=sign(null,Buffer.from(DOMAIN+canonicalJson(attestation)+'\n','utf8'),
  privateKey(root,c,'verifier')).toString('base64url');
 inspectB00106LinuxCustodyAttestation({attestation,signature:sig,verifierPublicPem:enrolled.verifierPublicPem,
  expectedVerifierKeySha256:e.verifierKeySha256,expectedCustodianKeySha256:e.custodianKeySha256,
  expectedPayloadSha256:checked.custodianSigningPayloadSha256,expectedSourceSha256:sha(POSTNATIVE_SOURCE),
  expectedPrincipal:e.principal,expectedUid:e.uid,expectedHostIdentitySha256:e.hostIdentitySha256,
  expectedEnrollmentSha256:enrolled.enrollmentSha256,nowMs});
 return {kind:'B00106_LINUX_OS_VERIFIER_FIXTURE_RESULT',signedEvent,attestation,signature:sig,
  witness:w,signerCrossPrivateAccessDenied:true,verifierCrossPrivateAccessDenied:denied};
}
function final(root,c,bundle){
 if(process.getuid()!==0||process.geteuid()!==0)fail('FINAL_ROOT_ONLY');
 const r=request(root,c);
 if(bundle?.kind!=='B00106_LINUX_OS_VERIFIER_FIXTURE_RESULT')fail('VERIFIER_RESULT_REQUIRED');
 const out=prepareB00106V2LinuxEnrolledEvent13Source({row:r.row,previousEvents:r.events,
  signedEvent:bundle.signedEvent,attestation:bundle.attestation,signature:bundle.signature,
  nowMs:Date.now(),enrollmentRoot:join(root,'enrollment'),enrollmentOwnerUid:0,
  trustRoot:join(root,'trust'),trustOwnerUid:0});
 const falseFields=['hostIdentityAuthenticated','signerOsPrincipalAuthenticated','privateKeyCustodyAuthenticated',
  'noncePersisted','directTlsWriterAuthenticated','independentPostCommitReaderAuthenticated',
  'actualEvent13Recorded','ownerApprovalRecorded','grantsClaim','grantsLease','grantsWorker','grantsResult','grantsAck'];
 if(out.writesPerformed!==0||falseFields.some(k=>out[k]!==false))fail('SOURCE_AUTHORITY_MUST_STAY_FALSE');
 return {kind:'B00106_LINUX_OS_DISPOSABLE_CUSTODY_EVIDENCE',fixtureOnly:true,
  kernelPeer:bundle.witness,signerCrossPrivateAccessDenied:bundle.signerCrossPrivateAccessDenied,
  verifierCrossPrivateAccessDenied:bundle.verifierCrossPrivateAccessDenied,
  twoEd25519SignaturesVerified:out.separateEd25519SourceSignaturesChecked,
  enrollmentSha256:out.enrollmentSha256,attestationSha256:out.linuxAttestationSha256,
  event13SignedPayloadSha256:out.event13SignedPayloadSha256,
  sourceFlags:Object.fromEntries(falseFields.map(k=>[k,out[k]])),writesPerformed:0,
  releaseDecision:'NO_GO_LOCAL_OS_FIXTURE_IS_NOT_LIVE_ENROLLMENT'};
}
try{
 const [mode,root,...extra]=process.argv.slice(2);
 if(extra.length||!['prepare','signer','verify','final'].includes(mode))fail('EXACT_FIXTURE_COMMAND_REQUIRED');
 const c=config(root);
 if(mode==='prepare')process.stdout.write(JSON.stringify(prepare(root,c))+'\n');
 else if(mode==='signer')await signer(root,c);
 else if(mode==='verify')process.stdout.write(JSON.stringify(verifyAndAttest(root,c,await stdinJson()))+'\n');
 else process.stdout.write(JSON.stringify(final(root,c,await stdinJson()))+'\n');
}catch(e){
 const safe=String(e?.message??'').match(/^B00106_[A-Z0-9_]+$/)?.[0]??('B00106_LINUX_OS_FIXTURE_REJECTED_'+String(e?.code??e?.name??'UNKNOWN').replace(/[^A-Za-z0-9_]/g,'').toUpperCase());
 process.stderr.write(safe+'\n');process.exitCode=2;
}
