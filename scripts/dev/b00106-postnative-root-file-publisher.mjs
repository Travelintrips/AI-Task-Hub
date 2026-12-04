// CST-DEV B001-06 privileged-side, inert-by-default materializer.
// Stores only a candidate already verified by the immutable post-native
// contract. This module has NO CLI entrypoint, network, DB, claim or worker.
// The root caller MUST separately authenticate the producer response, dedicated
// PostgreSQL reader and root-publisher authorization; boolean caller assertions
// in the pure candidate builder do NOT prove those external identities.
import {constants} from 'node:fs';
import {mkdir,lstat,readdir,open,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {canonicalBytes,preparePostnativeGeneration} from './b00106-postnative-generation-contract.mjs';
import {AUTHORIZED_PREFIX} from './b00106-postnative-root-stage.mjs';

const SHA=b=>createHash('sha256').update(b).digest('hex');
const DENY=reason=>{throw Error('B00106_POSTNATIVE_ROOT_FILES_'+reason)};
const NAMES=Object.freeze(['claim.json','db-readback.json','plan.json','root-release.json']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const strictDir=async(path,owner)=>{
 const s=await lstat(path);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==owner.uid||s.gid!==owner.gid||
  (s.mode&0o7777)!==0o700)DENY('UNSAFE_DIRECTORY');
};
const strictBytes=(value)=>{
 if(!Buffer.isBuffer(value)||value.length===0||value.length>1048576)
  DENY('UNTRUSTED_BYTES');
 let parsed;try{parsed=JSON.parse(value.toString('utf8'))}
 catch{DENY('UNTRUSTED_JSON')}
 if(!value.equals(canonicalBytes(parsed)))DENY('NONCANONICAL_BYTES');
 return parsed;
};

/**
 * Only for a root-owned internal publisher holding authentic independently
 * obtained inputs; NEVER call with request-provided flags or test fixtures.
 * No live invocation is wired from this module.
 *
 * On write interruption, the new directory remains an immutable forensic
 * partial. Its generation id is not reusable; there is no automatic retry.
 */
export async function materializeCandidateOnce({
 candidate,parent=AUTHORIZED_PREFIX,owner={uid:0,gid:0},now=Date.now(),
 beforeWrite
}={}){
 if(process.platform!=='linux'||process.geteuid?.()!==owner?.uid||
  (parent===AUTHORIZED_PREFIX&&(owner.uid!==0||owner.gid!==0))||
  !Number.isFinite(now)||!candidate||typeof parent!=='string'||
  !Number.isInteger(owner.uid)||!Number.isInteger(owner.gid))
  DENY('PRIVILEGED_CALLER_REQUIRED');
 if(candidate.kind!=='B00106_POSTNATIVE_ROOT_RELEASE_CANDIDATE'||
  candidate.writesPerformed!==0||candidate.grantsClaim!==false||
  candidate.grantsExecution!==false||candidate.grantsAck!==false||
  !candidate.files||Object.keys(candidate.files).sort().join('|')!==NAMES.join('|'))
  DENY('NOT_A_NONAUTHORIZING_CANDIDATE');
 // Snapshot caller buffers before the first effect; no mutable input is read
 // again after this point (including during asynchronous filesystem calls).
 const files=Object.fromEntries(NAMES.map(k=>{
  if(!Buffer.isBuffer(candidate.files[k]))DENY('UNTRUSTED_BYTES');
  return [k,Buffer.from(candidate.files[k])];
 }));
 const parsed=Object.fromEntries(NAMES.map(k=>[k,strictBytes(files[k])]));
 const gen=parsed['root-release.json'].generationId;
 if(!UUID.test(gen??''))DENY('GENERATION_REQUIRED');
 // Revalidate all hashes, lineage and expiry immediately before disk effects.
 const checked=preparePostnativeGeneration({
  claimBytes:files['claim.json'],readbackBytes:files['db-readback.json'],
  planBytes:files['plan.json'],rootReleaseBytes:files['root-release.json'],now
 });
 if(checked.generationId!==gen||checked.grantsExecution!==false||
  checked.ackIssued!==0||checked.workerInvocations!==0)
  DENY('CANDIDATE_CHANGED');
 await strictDir(parent,owner);
 // Explicit mkdir without recursion: EEXIST always fails, never overwrites.
 const folder=join(parent,gen);
 await mkdir(folder,{mode:0o700});
 await strictDir(folder,owner);
 try{
  for(const name of NAMES){
   if(beforeWrite)await beforeWrite(name); // test fault injection only
   const path=join(folder,name);
   const h=await open(path,constants.O_CREAT|constants.O_EXCL|
     constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
   try{await h.writeFile(files[name]);await h.sync()}
   finally{await h.close()}
   const s=await lstat(path);
   if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||
    s.uid!==owner.uid||s.gid!==owner.gid||(s.mode&0o7777)!==0o600)
    DENY('UNSAFE_FILE');
   if(SHA(await readFile(path))!==SHA(files[name]))DENY('READBACK_CHANGED');
  }
  if((await readdir(folder)).sort().join('|')!==NAMES.join('|'))
   DENY('EXTRA_FILE');
  await strictDir(parent,owner);await strictDir(folder,owner);
  const rechecked=preparePostnativeGeneration({
   claimBytes:files['claim.json'],readbackBytes:files['db-readback.json'],
   planBytes:files['plan.json'],rootReleaseBytes:files['root-release.json'],
   now:Date.now() // expiry checked against real time, not a stale injected clock
  });
  if(rechecked.generationId!==gen)DENY('FINAL_GENERATION_CHANGED');
  const dirHandle=await open(folder,constants.O_RDONLY|constants.O_DIRECTORY);
  try{await dirHandle.sync()}finally{await dirHandle.close()}
  const parentHandle=await open(parent,constants.O_RDONLY|constants.O_DIRECTORY);
  try{await parentHandle.sync()}finally{await parentHandle.close()}
  return {stage:'B00106_POSTNATIVE_ROOT_CANDIDATE_MATERIALIZED',
   generationId:gen,rootReleaseSha256:SHA(files['root-release.json']),
   parentMode:'0700',fileMode:'0600',
   grantsClaim:false,grantsExecution:false,grantsAck:false,
   workerInvocations:0,ackIssued:0};
 }catch(e){
  // Fail closed: do NOT clean up. Uncertain partial stays blocked for review.
  throw e;
 }
}
