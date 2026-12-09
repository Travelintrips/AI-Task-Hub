// B001-06 CST-DEV: public Linux enrollment configuration, SOURCE ONLY.
// Loading root-owned public configuration does not authenticate a host,
// signer process, private-key possession, nonce consumption or database write.
import {constants,openSync,closeSync,readSync,fstatSync,lstatSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {V2_CUSTODIAN_EVENT_ID} from './b00106-postnative-v2-contract.mjs';
import {B00106_V2_CONSENT_TRUST_ROOT,loadB00106V2ConsentTrust}
 from './b00106-postnative-v2-signed-consent.mjs';
import {prepareB00106V2PublicTrustCandidate} from './b00106-v2-public-trust-candidate.mjs';

export const B00106_V2_LINUX_ENROLLMENT_ROOT='/etc/ai-task/b00106-v2-linux-enrollment';
export const B00106_V2_LINUX_ENROLLMENT_DOMAIN=
 'CST_DEV_B00106_V2_LINUX_ENROLLMENT_CONFIGURATION_V1\n';
export const B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256=
 'c2cac27149a89070fd51aaec056d514ce5769dfc4c6001bb02bc9eefbac59b48';
export const B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256=
 '26a3890cca73280882486eb8ec59cbc86acb338de465235ecc70a1b2df4046b3';
const FIELDS=Object.freeze(['kind','version','environment','projectRef','platform',
 'bridgeJobId','eventId','sourceCommit','hostIdentitySha256','principal','uid',
 'verifierPrincipal','verifierUid','custodianKeySha256','verifierKeySha256',
 'ownerIssuerKeySha256']);
const fail=code=>{throw Error('B00106_LINUX_ENROLLMENT_'+code)};
const sha=value=>createHash('sha256').update(value).digest('hex');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const principal=value=>typeof value==='string'&&/^cst[a-z0-9_-]{3,60}$/.test(value);
const uid=value=>Number.isSafeInteger(value)&&value>0&&value<4294967295;
const fixture=()=>process.env.NODE_TEST_CONTEXT==='child-v8'&&
 process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
function plain(value){
 return value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(value))&&
  Object.values(Object.getOwnPropertyDescriptors(value)).every(d=>'value' in d);
}
function optionsOnly(value,allowed){
 if(!plain(value)||Object.keys(value).some(key=>!allowed.includes(key)))
  fail('EXACT_OPTIONS_REQUIRED');
}

// This validates a configuration claim, not the truth of host identity.
export function inspectB00106V2LinuxEnrollmentSchema(enrollment){
 if(!plain(enrollment)||Object.keys(enrollment).sort().join('|')!==FIELDS.slice().sort().join('|'))
  fail('EXACT_SCHEMA_REQUIRED');
 if(enrollment.kind!=='B00106_V2_LINUX_CUSTODY_ENROLLMENT'||
  enrollment.version!==1||enrollment.environment!=='CST-DEV'||
  enrollment.projectRef!=='xssrfshdrtdfupgqwfdw'||enrollment.platform!=='linux'||
  enrollment.bridgeJobId!==B006_RECLAIM_BRIDGE||enrollment.eventId!==V2_CUSTODIAN_EVENT_ID||
  enrollment.sourceCommit!==POSTNATIVE_SOURCE)
  fail('EXACT_SCOPE_REQUIRED');
 if(!principal(enrollment.principal)||!principal(enrollment.verifierPrincipal)||
  !uid(enrollment.uid)||!uid(enrollment.verifierUid)||
  enrollment.principal===enrollment.verifierPrincipal||enrollment.uid===enrollment.verifierUid)
  fail('DISTINCT_LINUX_PRINCIPALS_REQUIRED');
 const pins=[enrollment.custodianKeySha256,enrollment.verifierKeySha256,enrollment.ownerIssuerKeySha256];
 if(!hex(enrollment.hostIdentitySha256)||!pins.every(hex)||new Set(pins).size!==3)
  fail('DISTINCT_PUBLIC_PINS_AND_HOST_BINDING_REQUIRED');
 if(enrollment.ownerIssuerKeySha256!==B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256)
  fail('OWNER_ISSUER_PIN_MUST_REMAIN_UNCHANGED');
 if(pins.slice(0,2).includes(B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256))
  fail('PREVIOUS_CUSTODIAN_PIN_CANNOT_BE_RELABELLED');
 return Object.freeze(Object.fromEntries(FIELDS.map(key=>[key,enrollment[key]])));
}

export function b00106V2LinuxEnrollmentSha256(enrollment){
 return sha(B00106_V2_LINUX_ENROLLMENT_DOMAIN+
  canonicalJson(inspectB00106V2LinuxEnrollmentSchema(enrollment))+'\n');
}

// Reuse the strict canonical PUBLIC-only PEM parser; createPublicKey alone
// would also accept private PEM input, which is forbidden at this boundary.
export function inspectB00106V2LinuxEnrollmentPublicConfiguration({
 enrollment,custodianPublicPem,ownerIssuerPublicPem,verifierPublicPem
}={}){
 const record=inspectB00106V2LinuxEnrollmentSchema(enrollment);
 const pair=prepareB00106V2PublicTrustCandidate({custodianPublicPem,ownerIssuerPublicPem});
 const verifier=prepareB00106V2PublicTrustCandidate({
  custodianPublicPem:verifierPublicPem,ownerIssuerPublicPem});
 if(record.custodianKeySha256!==pair.manifest.spkiSha256.custodian||
  record.ownerIssuerKeySha256!==pair.manifest.spkiSha256.ownerIssuer||
  record.verifierKeySha256!==verifier.manifest.spkiSha256.custodian)
  fail('PUBLIC_KEY_BINDING_MISMATCH');
 return Object.freeze({
  kind:'B00106_V2_LINUX_ENROLLMENT_PUBLIC_CONFIGURATION_ONLY',
  enrollment:record,enrollmentSha256:b00106V2LinuxEnrollmentSha256(record),
  verifierPublicPem,hostIdentityAuthenticated:false,
  signerPrincipalAuthenticated:false,verifierPrincipalAuthenticated:false,
  privateKeyPossessionAuthenticated:false,noncePersisted:false,
  event13Written:false,ownerApproved:false,grantsClaim:false,
  grantsWorker:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_HOST_CUSTODY_NONCE_AND_DB_REQUIRED'
 });
}

function rootContext(root,ownerUid,expectedRoot){
 const synthetic=fixture();
 if(typeof root!=='string'||!isAbsolute(root)||resolve(root)!==root||
  !Number.isSafeInteger(ownerUid)||ownerUid<0||
  (!synthetic&&(root!==expectedRoot||ownerUid!==0||process.platform!=='linux')))
  fail('FIXED_ROOT_OWNER_AND_LINUX_REQUIRED');
 const windowsFixture=synthetic&&process.platform==='win32';
 try{
  // A fixture lives below a temporary directory. Real enrollment additionally
  // checks every ancestor, so a writable or symlinked parent cannot redirect it.
  for(let current=root;;current=dirname(current)){
   const s=lstatSync(current);
   if(!s.isDirectory()||s.isSymbolicLink()||
    (!windowsFixture&&(s.uid!==ownerUid||(s.mode&0o022)!==0||(s.mode&0o500)!==0o500)))
    fail('ROOT_CUSTODY_UNSAFE');
   if(synthetic||dirname(current)===current)break;
  }
  if(realpathSync(root)!==root)fail('ROOT_CUSTODY_UNSAFE');
 }catch(error){
  if(String(error.message).startsWith('B00106_'))throw error;
  fail('ROOT_MISSING_OR_UNSAFE');
 }
 return {root,ownerUid,synthetic,windowsFixture};
}
function publicFile(context,file,max){
 let fd;
 const path=join(context.root,file);
 const safe=s=>s.isFile()&&s.nlink===1&&s.size>=2&&s.size<=max&&
  (context.windowsFixture||(s.uid===context.ownerUid&&(s.mode&0o022)===0));
 try{
  fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_CLOEXEC??0));
  const before=fstatSync(fd);
  if(!safe(before))fail('PUBLIC_FILE_UNSAFE');
  const link=lstatSync(path);
  if(link.isSymbolicLink()||realpathSync(path)!==path)fail('PUBLIC_FILE_UNSAFE');
  // Read at most max+1 bytes even if the file grows after fstat.
  const buffer=Buffer.alloc(max+1);
  let length=0;
  while(length<buffer.length){
   const read=readSync(fd,buffer,length,buffer.length-length,null);
   if(read===0)break;
   length+=read;
  }
  const after=fstatSync(fd);
  if(!safe(after)||length!==before.size||after.size!==before.size||
   before.dev!==after.dev||before.ino!==after.ino||length>max)
   fail('PUBLIC_FILE_CHANGED_OR_OVERSIZED');
  const bytes=buffer.subarray(0,length);
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  return {bytes,text};
 }catch(error){
  if(String(error.message).startsWith('B00106_'))throw error;
  fail('PUBLIC_FILE_MISSING_OR_UNSAFE');
 }finally{if(fd!==undefined)closeSync(fd)}
}

// Fixed-root public snapshot shared with the migration candidate. Raw file
// hash is a future CAS precondition; this reader never installs any artifact.
export function loadB00106V2ConsentPublicSnapshot(options={}){
 optionsOnly(options,['trustRoot','trustOwnerUid']);
 const {trustRoot=B00106_V2_CONSENT_TRUST_ROOT,trustOwnerUid=0}=options;
 const context=rootContext(trustRoot,trustOwnerUid,B00106_V2_CONSENT_TRUST_ROOT);
 const trust=loadB00106V2ConsentTrust({root:trustRoot,ownerUid:trustOwnerUid});
 const manifest=publicFile(context,'manifest.json',4096);
 const custodian=publicFile(context,'custodian-public.pem',2048);
 const owner=publicFile(context,'owner-issuer-public.pem',2048);
 const candidate=prepareB00106V2PublicTrustCandidate({
  custodianPublicPem:custodian.text,ownerIssuerPublicPem:owner.text});
 let parsed;
 try{parsed=JSON.parse(manifest.text)}catch{fail('MANIFEST_JSON_INVALID')}
 if(sha(canonicalJson(parsed))!==trust.manifestSha256||
  candidate.manifestSha256!==trust.manifestSha256)
  fail('TRUST_SNAPSHOT_CHANGED');
 return Object.freeze({
  kind:'B00106_V2_CONSENT_PUBLIC_SNAPSHOT_ONLY',
  root:trustRoot,manifest:candidate.manifest,manifestJson:manifest.text,
  manifestSha256:trust.manifestSha256,manifestFileSha256:sha(manifest.bytes),
  custodianPublicPem:custodian.text,ownerIssuerPublicPem:owner.text,
  fixtureMode:context.synthetic,privateKeysRead:false,writesPerformed:0
 });
}

export function loadB00106V2LinuxEnrollment(options={}){
 optionsOnly(options,['root','ownerUid','trustRoot','trustOwnerUid']);
 const {root=B00106_V2_LINUX_ENROLLMENT_ROOT,ownerUid=0,
  trustRoot=B00106_V2_CONSENT_TRUST_ROOT,trustOwnerUid=0}=options;
 const context=rootContext(root,ownerUid,B00106_V2_LINUX_ENROLLMENT_ROOT);
 const trust=loadB00106V2ConsentPublicSnapshot({trustRoot,trustOwnerUid});
 const file=publicFile(context,'enrollment.json',4096);
 const verifier=publicFile(context,'verifier-public.pem',2048);
 let enrollment;
 try{enrollment=JSON.parse(file.text)}catch{fail('ENROLLMENT_JSON_INVALID')}
 const checked=inspectB00106V2LinuxEnrollmentPublicConfiguration({
  enrollment,custodianPublicPem:trust.custodianPublicPem,
  ownerIssuerPublicPem:trust.ownerIssuerPublicPem,verifierPublicPem:verifier.text});
 return Object.freeze({
  ...checked,kind:'B00106_V2_LINUX_ENROLLMENT_CONFIGURATION_ONLY',
  root,trustRoot,trustManifestSha256:trust.manifestSha256,
  trustManifestFileSha256:trust.manifestFileSha256,
  enrollmentFileSha256:sha(file.bytes),verifierPublicPemFileSha256:sha(verifier.bytes),
  rootOwnedConfigurationChecked:!context.synthetic,fixtureMode:context.synthetic
 });
}
