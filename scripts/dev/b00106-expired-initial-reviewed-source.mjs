// Source provenance for the separately reviewed administrative one-shot.
// The root administrator stages a clean detached checkout; no synthetic build
// marker or changed original V4 image is accepted. This file creates no trust.
import {execFileSync} from 'node:child_process';
import {lstat,realpath,readFile} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const deny=x=>{throw Error('B00106_EXPIRED_INITIAL_ADMIN_SOURCE_'+x)};
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===ks.slice().sort().join('|');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
export async function verifyExpiredInitialReviewedSource({sourceManifest:m,approval:a,sourceRoot}={}){
 if(!exact(m,['kind','reviewHead','reviewMerge','treeSha'])||m.kind!=='B00106_EXPIRED_INITIAL_REVIEWED_SOURCE'||
 !sha(m.reviewHead)||!sha(m.reviewMerge)||!sha(m.treeSha)||m.reviewHead!==a?.reviewHead||m.reviewMerge!==a?.reviewMerge||
 evidenceHash(m)!==a?.sourceManifestSha256)deny('EXACT_MANIFEST_REQUIRED');
 if(typeof sourceRoot!=='string'||resolve(sourceRoot)!==sourceRoot||await realpath(sourceRoot)!==sourceRoot)deny('CANONICAL_ROOT_REQUIRED');
 const stat=await lstat(sourceRoot);
 if(!stat.isDirectory()||stat.uid!==0||(stat.mode&0o022)!==0)deny('ROOT_CUSTODY_REQUIRED');
 const rawGit=(args)=>execFileSync('git',args,{cwd:sourceRoot,timeout:10000,maxBuffer:8388608,stdio:['ignore','pipe','ignore'],env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_OPTIONAL_LOCKS:'0',GIT_NO_REPLACE_OBJECTS:'1'}}).toString('utf8');
 const git=args=>rawGit(args).trim();
 if(git(['rev-parse','HEAD'])!==m.reviewHead||git(['rev-parse','HEAD^{tree}'])!==m.treeSha||
 git(['rev-parse',m.reviewMerge+'^{tree}'])!==m.treeSha||git(['status','--porcelain=v1','--untracked-files=all'])!=='')
  deny('REVIEWED_TREE_MISMATCH');
 // Do not trust status alone: assume-unchanged, index flags and filters
 // must not hide different working-tree bytes. Check the reviewed tree itself.
 const raw=rawGit(['ls-tree','-r','-z','--full-tree','HEAD']).split('\0').filter(Boolean);
 if(raw.length<1||raw.length>20000)deny('TRACKED_TREE_REQUIRED');
 const dirs=new Set([sourceRoot]);
 for(const entry of raw){
  const match=/^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
  if(!match)deny('TRACKED_REGULAR_FILES_REQUIRED');
  const [,mode,digest,name]=match,path=join(sourceRoot,name);
  if(name.startsWith('/')||name.split('/').some(v=>!v||v==='.'||v==='..')||
   !path.startsWith(sourceRoot+'/'))deny('TRACKED_PATH_REQUIRED');
  for(let d=dirname(path);!dirs.has(d);d=dirname(d)){
   const st=await lstat(d);
   if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==0||(st.mode&0o022)!==0||await realpath(d)!==d)
    deny('TRACKED_ROOT_CUSTODY_REQUIRED');
   dirs.add(d);
  }
  const before=await lstat(path,{bigint:true});
  if(!before.isFile()||before.isSymbolicLink()||before.uid!==0n||before.nlink!==1n||
   (before.mode&0o022n)!==0n||before.size>33554432n||await realpath(path)!==path||
   ((before.mode&0o111n)!==0n)!==(mode==='100755'))deny('TRACKED_ROOT_CUSTODY_REQUIRED');
  const bytes=await readFile(path),after=await lstat(path,{bigint:true});
  if(['dev','ino','size','mtimeNs','ctimeNs'].some(k=>before[k]!==after[k])||
   createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==digest)
   deny('TRACKED_SOURCE_BYTES_CHANGED');
 }
 return Object.freeze({head:m.reviewHead,tree:m.treeSha,filesVerified:raw.length,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
