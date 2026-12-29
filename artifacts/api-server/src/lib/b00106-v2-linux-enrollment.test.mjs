import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,chmodSync,chownSync,
 realpathSync,renameSync,symlinkSync,linkSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {V2_CUSTODIAN_EVENT_ID} from './b00106-postnative-v2-contract.mjs';
import {prepareB00106V2PublicTrustCandidate} from './b00106-v2-public-trust-candidate.mjs';
import {B00106_V2_LINUX_ENROLLMENT_DOMAIN,
 B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256,
 B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256,
 inspectB00106V2LinuxEnrollmentSchema,inspectB00106V2LinuxEnrollmentPublicConfiguration,
 b00106V2LinuxEnrollmentSha256,loadB00106V2LinuxEnrollment}
 from './b00106-v2-linux-enrollment.mjs';

process.env.NODE_ENV='test';
process.env.APP_ENV='development';
// These are PUBLIC anchors only. New keys below are disposable test fixtures.
const OWNER_PUBLIC='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAYoRVy3d/34yNz/ms88XrlFwbKE3fC1lDrOBxzgn7dG4=\n-----END PUBLIC KEY-----\n';
const OLD_PUBLIC='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAPE0WuU5QOGtA4kJ2Qeq0DtH1Zu1cfEe5+F+VyP0vaJw=\n-----END PUBLIC KEY-----\n';
const sha=value=>createHash('sha256').update(value).digest('hex');
const publicKey=()=>generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'});
function fixture(){
 const base=realpathSync(mkdtempSync(join(tmpdir(),'b00106-linux-enrollment-')));
 const root=join(base,'enrollment'),trustRoot=join(base,'trust');
 mkdirSync(root,{mode:0o700});mkdirSync(trustRoot,{mode:0o700});
 const custodianPublicPem=publicKey(),verifierPublicPem=publicKey();
 const trust=prepareB00106V2PublicTrustCandidate({custodianPublicPem,ownerIssuerPublicPem:OWNER_PUBLIC});
 const verifier=prepareB00106V2PublicTrustCandidate({
  custodianPublicPem:verifierPublicPem,ownerIssuerPublicPem:OWNER_PUBLIC});
 const enrollment={
  kind:'B00106_V2_LINUX_CUSTODY_ENROLLMENT',version:1,environment:'CST-DEV',
  projectRef:'xssrfshdrtdfupgqwfdw',platform:'linux',bridgeJobId:B006_RECLAIM_BRIDGE,
  eventId:V2_CUSTODIAN_EVENT_ID,sourceCommit:POSTNATIVE_SOURCE,
  hostIdentitySha256:sha('SYNTHETIC_LOCAL_LINUX_HOST'),principal:'cst_fixture_custodian',
  uid:20001,verifierPrincipal:'cst_fixture_verifier',verifierUid:20002,
  custodianKeySha256:trust.manifest.spkiSha256.custodian,
  verifierKeySha256:verifier.manifest.spkiSha256.custodian,
  ownerIssuerKeySha256:B00106_V2_UNCHANGED_OWNER_ISSUER_SPKI_SHA256
 };
 const put=(dir,file,text)=>writeFileSync(join(dir,file),text,{mode:0o600});
 put(trustRoot,'manifest.json',trust.manifestJson);
 put(trustRoot,'custodian-public.pem',custodianPublicPem);
 put(trustRoot,'owner-issuer-public.pem',OWNER_PUBLIC);
 put(root,'enrollment.json',canonicalJson(enrollment)+'\n');
 put(root,'verifier-public.pem',verifierPublicPem);
 const ownerUid=process.getuid?.()??0;
 return {base,root,trustRoot,enrollment,custodianPublicPem,verifierPublicPem,put,
  options:{root,ownerUid,trustRoot,trustOwnerUid:ownerUid},
  publicInput:{enrollment,custodianPublicPem,ownerIssuerPublicPem:OWNER_PUBLIC,verifierPublicPem},
  cleanup(){rmSync(base,{recursive:true,force:true})}};
}
function using(run){const f=fixture();try{return run(f)}finally{f.cleanup()}}
function linkOrSkip(t,create){
 try{create();return true}catch(error){
  if(process.platform==='win32'&&['EPERM','EACCES','ENOSYS'].includes(error.code)){
   t.skip('Windows account lacks symlink privilege; POSIX run exercises this case');return false;
  }
  throw error;
 }
}

test('loads matching public configuration without authenticating host, signer or DB',()=>using(f=>{
 const before=readFileSync(join(f.root,'enrollment.json'));
 const result=loadB00106V2LinuxEnrollment(f.options);
 assert.equal(result.kind,'B00106_V2_LINUX_ENROLLMENT_CONFIGURATION_ONLY');
 assert.deepEqual(result.enrollment,f.enrollment);
 assert.equal(result.enrollmentSha256,b00106V2LinuxEnrollmentSha256(f.enrollment));
 for(const key of ['hostIdentityAuthenticated','signerPrincipalAuthenticated',
  'verifierPrincipalAuthenticated','privateKeyPossessionAuthenticated','noncePersisted',
  'event13Written','ownerApproved','grantsClaim','grantsWorker','grantsAck'])
  assert.equal(result[key],false,key);
 assert.equal(result.writesPerformed,0);
 assert.equal(result.fixtureMode,true);
 assert.equal(result.rootOwnedConfigurationChecked,false);
 assert.match(result.releaseDecision,/^NO_GO_/);
 assert.deepEqual(readFileSync(join(f.root,'enrollment.json')),before);
}));

test('domain-separated canonical enrollment hash binds host and identities, independent of JSON order/LF',()=>using(f=>{
 const record=f.enrollment;
 const reordered=Object.fromEntries(Object.entries(record).reverse());
 const expected=sha(B00106_V2_LINUX_ENROLLMENT_DOMAIN+canonicalJson(record)+'\n');
 assert.equal(b00106V2LinuxEnrollmentSha256(reordered),expected);
 assert.notEqual(b00106V2LinuxEnrollmentSha256({...record,hostIdentitySha256:sha('other host')}),expected);
 assert.notEqual(b00106V2LinuxEnrollmentSha256({...record,principal:'cst_other_custodian'}),expected);
 f.put(f.root,'enrollment.json',JSON.stringify(reordered,null,2));
 const loaded=loadB00106V2LinuxEnrollment(f.options);
 assert.equal(loaded.enrollmentSha256,expected);
 assert.notEqual(loaded.enrollmentFileSha256,sha(canonicalJson(record)+'\n'));
}));

const invalidRecords=[
 ['missing field',r=>{delete r.hostIdentitySha256}],
 ['extra authority field',r=>{r.hostAuthenticated=true}],
 ['wrong environment',r=>{r.environment='PROD'}],
 ['wrong project',r=>{r.projectRef='different-project'}],
 ['wrong platform',r=>{r.platform='win32'}],
 ['wrong bridge',r=>{r.bridgeJobId='00000000-0000-4000-8000-000000000001'}],
 ['wrong event',r=>{r.eventId='B00106_V2_CUSTODIAN_EVENT13'}],
 ['merge SHA substituted for historical source',r=>{r.sourceCommit='3fe0c17450f90c5304150950131ef486636e0843'}],
 ['invalid principal',r=>{r.principal='root'}],
 ['principal collision',r=>{r.verifierPrincipal=r.principal}],
 ['UID collision',r=>{r.verifierUid=r.uid}],
 ['root UID',r=>{r.uid=0}],
 ['noninteger UID',r=>{r.uid=2.5}],
 ['UID outside Linux uint32 range',r=>{r.uid=4294967295}],
 ['verifier UID outside Linux uint32 range',r=>{r.verifierUid=4294967295}],
 ['noncanonical host hash',r=>{r.hostIdentitySha256=r.hostIdentitySha256.toUpperCase()}],
 ['custodian/verifier pin collision',r=>{r.verifierKeySha256=r.custodianKeySha256}],
 ['custodian/owner pin collision',r=>{r.custodianKeySha256=r.ownerIssuerKeySha256}],
 ['owner rotation',r=>{r.ownerIssuerKeySha256=sha('changed owner')}],
 ['old Windows custodian relabelled Linux',r=>{r.custodianKeySha256=B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256}],
 ['old custodian reused as verifier',r=>{r.verifierKeySha256=B00106_V2_PREVIOUS_CUSTODIAN_SPKI_SHA256}]
];
for(const [label,mutate] of invalidRecords)test('rejects '+label,()=>using(f=>{
 const record={...f.enrollment};mutate(record);
 assert.throws(()=>inspectB00106V2LinuxEnrollmentSchema(record),/B00106_LINUX_ENROLLMENT_/);
}));

test('maximum valid Linux uint32 UID is accepted',()=>using(f=>{
 assert.equal(inspectB00106V2LinuxEnrollmentSchema({...f.enrollment,uid:4294967294}).uid,4294967294);
}));

test('schema rejects getter properties without invoking them',()=>using(f=>{
 let read=false;
 const record={...f.enrollment};
 Object.defineProperty(record,'uid',{enumerable:true,get(){read=true;return 20001}});
 assert.throws(()=>inspectB00106V2LinuxEnrollmentSchema(record),/EXACT_SCHEMA_REQUIRED/);
 assert.equal(read,false);
}));

test('public configuration rejects private PEM and mismatched public key',()=>using(f=>{
 const privatePem=generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'});
 for(const field of ['custodianPublicPem','ownerIssuerPublicPem','verifierPublicPem'])
  assert.throws(()=>inspectB00106V2LinuxEnrollmentPublicConfiguration({
   ...f.publicInput,[field]:privatePem}),/CANONICAL_PUBLIC_PEM_REQUIRED/);
 assert.throws(()=>inspectB00106V2LinuxEnrollmentPublicConfiguration({
  ...f.publicInput,verifierPublicPem:publicKey()}),/PUBLIC_KEY_BINDING_MISMATCH/);
}));

test('loader rejects caller authority flags and fixture override outside exact Node test context',()=>using(f=>{
 assert.throws(()=>loadB00106V2LinuxEnrollment({...f.options,hostAuthenticated:true}),/EXACT_OPTIONS_REQUIRED/);
 const original=process.env.NODE_TEST_CONTEXT;
 try{
  delete process.env.NODE_TEST_CONTEXT;
  assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/FIXED_ROOT_OWNER_AND_LINUX_REQUIRED/);
 }finally{if(original===undefined)delete process.env.NODE_TEST_CONTEXT;else process.env.NODE_TEST_CONTEXT=original}
}));

test('old consent root with new enrollment fails during partial migration',()=>using(f=>{
 const old=prepareB00106V2PublicTrustCandidate({custodianPublicPem:OLD_PUBLIC,ownerIssuerPublicPem:OWNER_PUBLIC});
 f.put(f.trustRoot,'manifest.json',old.manifestJson);
 f.put(f.trustRoot,'custodian-public.pem',OLD_PUBLIC);
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/PUBLIC_KEY_BINDING_MISMATCH/);
}));

test('missing, malformed and oversized enrollment files fail closed',()=>using(f=>{
 const path=join(f.root,'enrollment.json');
 unlinkSync(path);
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/PUBLIC_FILE_MISSING_OR_UNSAFE/);
 f.put(f.root,'enrollment.json','{broken');
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/ENROLLMENT_JSON_INVALID/);
 f.put(f.root,'enrollment.json',' '.repeat(4097));
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/PUBLIC_FILE_UNSAFE/);
}));

test('missing verifier or mismatched verifier public PEM fails closed',()=>using(f=>{
 unlinkSync(join(f.root,'verifier-public.pem'));
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/PUBLIC_FILE_MISSING_OR_UNSAFE/);
 f.put(f.root,'verifier-public.pem',publicKey());
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/PUBLIC_KEY_BINDING_MISMATCH/);
}));

test('hardlinked public configuration is rejected',()=>using(f=>{
 linkSync(join(f.root,'enrollment.json'),join(f.base,'linked-enrollment.json'));
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/PUBLIC_FILE_UNSAFE/);
}));

test('symlinked final public file is rejected',t=>using(f=>{
 const target=join(f.base,'real-enrollment.json');
 renameSync(join(f.root,'enrollment.json'),target);
 if(!linkOrSkip(t,()=>symlinkSync(target,join(f.root,'enrollment.json'),'file')))return;
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/PUBLIC_FILE_(MISSING_OR_)?UNSAFE/);
}));

test('symlinked enrollment root is rejected',t=>using(f=>{
 const target=join(f.base,'real-enrollment');
 renameSync(f.root,target);
 if(!linkOrSkip(t,()=>symlinkSync(target,f.root,'junction')))return;
 assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/ROOT_CUSTODY_UNSAFE/);
}));

test('symlinked parent cannot redirect a nested fixture root',t=>using(f=>{
 const alias=join(f.base,'alias-parent');
 const real=join(f.base,'real-parent');
 mkdirSync(real,{mode:0o700});
 renameSync(f.root,join(real,'enrollment'));
 if(!linkOrSkip(t,()=>symlinkSync(real,alias,'junction')))return;
 assert.throws(()=>loadB00106V2LinuxEnrollment({...f.options,root:join(alias,'enrollment')}),
  /ROOT_CUSTODY_UNSAFE/);
}));

test('POSIX writable roots and public files are rejected',{skip:process.platform==='win32'},()=>using(f=>{
 for(const [path,mode,pattern] of [
  [f.root,0o777,/ROOT_CUSTODY_UNSAFE/],
  [join(f.root,'enrollment.json'),0o666,/PUBLIC_FILE_UNSAFE/],
  [join(f.root,'verifier-public.pem'),0o666,/PUBLIC_FILE_UNSAFE/],
  [join(f.trustRoot,'manifest.json'),0o666,/PUBLIC_FILE_UNSAFE/]
 ]){
  chmodSync(path,mode);
  try{assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),pattern)}
  finally{chmodSync(path,path===f.root?0o700:0o600)}
 }
}));

test('POSIX wrong expected owner is rejected',{skip:process.platform==='win32'},()=>using(f=>{
 assert.throws(()=>loadB00106V2LinuxEnrollment({...f.options,ownerUid:f.options.ownerUid+1}),
  /ROOT_CUSTODY_UNSAFE/);
 assert.throws(()=>loadB00106V2LinuxEnrollment({...f.options,trustOwnerUid:f.options.trustOwnerUid+1}),
  /ROOT_CUSTODY_UNSAFE/);
}));

test('POSIX file owner mismatch is rejected by fstat',
 {skip:process.platform==='win32'||process.getuid?.()!==0},()=>using(f=>{
 const path=join(f.root,'enrollment.json');
 chownSync(path,1,1);
 try{assert.throws(()=>loadB00106V2LinuxEnrollment(f.options),/PUBLIC_FILE_UNSAFE/)}
 finally{chownSync(path,0,0)}
}));
