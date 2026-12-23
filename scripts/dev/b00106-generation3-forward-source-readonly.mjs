// Deterministic local Git object readback; no checkout, network, model, or DB.
// The review/source gate remains separate from this structural comparison.
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REVIEWED_FORWARD_SOURCE as p,inspectGeneration3ForwardSource} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {continuationRenewalBinding} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs';
const checkout=fileURLToPath(new URL('../../',import.meta.url));
export function readGeneration3ForwardSourceGit(manifest){
 const fileNames=[...Object.keys(p.reservedHashes),...Object.keys(p.dependencyHashes)];
 const hashes=commit=>Object.fromEntries(fileNames.map(path=>{
  const bytes=execFileSync('git',['show',commit+':'+path],{cwd:checkout,timeout:10000,maxBuffer:1048576,stdio:['ignore','pipe','ignore']});
  return [path,evidenceHash(bytes)];
 }));
 // Also compare the immutable reviewed merge, not only the candidate.
 const originalFiles=hashes(p.historicalHead),correctedFiles=hashes(p.head),merged=hashes(p.merge);
 if(canonicalJson(correctedFiles)!==canonicalJson(merged))throw Error('B00106_G3_FORWARD_SOURCE_MERGE_DRIFT');
 const expectedManifest={kind:'B00106_SOURCE_MANIFEST',sourceCommit:p.historicalHead,
  files:Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256:originalFiles[path]}))};
 const v=manifest??expectedManifest;
 return inspectGeneration3ForwardSource({reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,
  manifest:v,manifestSha256:evidenceHash(canonicalJson(v)+'\n'),originalFiles,correctedFiles});
}

// The historical manifest is reconstructed from immutable Git objects, never
// from the corrected working-tree wrapper. The checkout remains exact and clean.
// This verifies bytes only; it does not authorize invocation or refresh consent.
export function inspectGeneration3ForwardCheckoutBinding({review,head,clean,currentFiles,candidateFiles,mergedFiles,forwardBinding,now=Date.now()}={}){
 const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
 const deny=()=>{throw Error('B00106_G3_FORWARD_CHECKOUT_BINDING')};
 const renewal=continuationRenewalBinding(review,now);
 const releaseHead=renewal?review.renewal.statement.reviewedReleaseHead:review?.candidateSha;
 const releaseMerge=renewal?review.renewal.statement.reviewedReleaseMerge:review?.mergeSha;
 const paths=[...Object.keys(p.reservedHashes),...Object.keys(p.dependencyHashes)];
 const worker='scripts/dev/b00106-openai-solution-worker.mjs';
 const expected={...p.reservedHashes,...p.dependencyHashes,[worker]:p.correctedWrapperSha256};
 if(review?.kind!=='B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY'||review.githubReadAuthenticated!==true||
 !sha(review.candidateSha)||!sha(review.mergeSha)||review.candidateSha===review.mergeSha||
 head!==releaseHead||clean!==true||
 forwardBinding?.kind!=='B00106_G3_FORWARD_SOURCE_BINDING_ONLY'||forwardBinding.sourceCommit!==G3_REPAIR.priorHead||
 forwardBinding.reservationSha256!==G3_REPAIR.reservationSha256||forwardBinding.receiptId!==G3_REPAIR.receiptId||
 forwardBinding.sourcePairSha256!==evidenceHash({original:{...p.reservedHashes,...p.dependencyHashes},corrected:expected})||
 ['grantsReservation','grantsClaim','grantsExecution','grantsAck'].some(k=>review[k]!==false))deny();
 for(const files of [currentFiles,candidateFiles,mergedFiles]){
  if(!files||Object.keys(files).sort().join('|')!==paths.slice().sort().join('|')||
   canonicalJson(files)!==canonicalJson(expected))deny();
 }
 return Object.freeze({kind:'B00106_G3_FORWARD_CHECKOUT_BINDING_ONLY',sourceCommit:p.historicalHead,
  candidateSha:releaseHead,mergeSha:releaseMerge,sourcePairSha256:forwardBinding.sourcePairSha256,
  ...(renewal?{historicalContinuationCandidateSha:review.candidateSha,historicalContinuationMergeSha:review.mergeSha,...renewal}:{}),
  historicalManifestSha256:forwardBinding.manifestSha256,structuralOnly:true,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
export async function readGeneration3ForwardCheckout(review){
 const options={cwd:checkout,timeout:10000,maxBuffer:1048576,stdio:['ignore','pipe','ignore']};
 const git=args=>execFileSync('git',args,options);
 if(typeof review?.candidateSha!=='string'||!/^[a-f0-9]{40}$/.test(review.candidateSha)||
 typeof review?.mergeSha!=='string'||!/^[a-f0-9]{40}$/.test(review.mergeSha))throw Error('B00106_G3_FORWARD_CHECKOUT_BINDING');
 const renewal=continuationRenewalBinding(review,Date.now());
 const releaseHead=renewal?review.renewal.statement.reviewedReleaseHead:review.candidateSha;
 const releaseMerge=renewal?review.renewal.statement.reviewedReleaseMerge:review.mergeSha;
 const paths=[...Object.keys(p.reservedHashes),...Object.keys(p.dependencyHashes)];
 const manifest={kind:'B00106_SOURCE_MANIFEST',sourceCommit:p.historicalHead,
  files:Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256}))};
 const currentFiles=Object.fromEntries(await Promise.all(paths.map(async path=>[path,evidenceHash(await readFile(join(checkout,path)))])));
 const fromGit=commit=>Object.fromEntries(paths.map(path=>[path,evidenceHash(git(['show',commit+':'+path]))]));
 const own=['scripts/dev/b00106-generation3-coordinator-cli.mjs','scripts/dev/b00106-successor-coordinator.mjs',
  'scripts/dev/b00106-generation3-continuation-coordinator.mjs','scripts/dev/b00106-generation3-continuation-worker.mjs',
  'scripts/dev/b00106-generation3-forward-source-readonly.mjs','scripts/dev/b00106-successor-native-readback.mjs',
  'scripts/dev/b00106-generation3-root-receiver.mjs','scripts/dev/b00106-generation3-receiver-candidate.mjs',
  'artifacts/api-server/src/lib/b00106-generation3-runtime.mjs','artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs',
  ...(renewal?['artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs',
   'artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs',
   'artifacts/api-server/src/lib/b00106-generation3-operational-checkpoint.mjs',
   'artifacts/api-server/src/lib/b00106-generation3-receiver-checkpoint.mjs',
   'artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs',
   'artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs',
   'scripts/dev/b00106-generation3-consumed-state-reader.mjs']:[])];
 for(const path of own){
  const actual=await readFile(join(checkout,path)),candidate=git(['show',releaseHead+':'+path]),merged=git(['show',releaseMerge+':'+path]);
  if(!actual.equals(candidate)||!candidate.equals(merged))throw Error('B00106_G3_FORWARD_CHECKOUT_BINDING');
 }
 const binding=inspectGeneration3ForwardCheckoutBinding({review,head:git(['rev-parse','HEAD']).toString().trim(),
 clean:git(['status','--porcelain=v1','--untracked-files=no']).toString().trim()==='',
 currentFiles,candidateFiles:fromGit(releaseHead),mergedFiles:fromGit(releaseMerge),
 forwardBinding:readGeneration3ForwardSourceGit(manifest)});
 return Object.freeze({binding,manifest:Object.freeze({...manifest,files:Object.freeze(manifest.files.map(Object.freeze))})});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==2)throw Error('B00106_G3_FORWARD_SOURCE_NO_ARGUMENTS');
 console.log(canonicalJson(readGeneration3ForwardSourceGit()));
}
