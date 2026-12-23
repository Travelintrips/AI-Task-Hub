// Deterministic local Git object readback; no checkout, network, model, or DB.
// The review/source gate remains separate from this structural comparison.
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REVIEWED_FORWARD_SOURCE as p,inspectGeneration3ForwardSource} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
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
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==2)throw Error('B00106_G3_FORWARD_SOURCE_NO_ARGUMENTS');
 console.log(canonicalJson(readGeneration3ForwardSourceGit()));
}
