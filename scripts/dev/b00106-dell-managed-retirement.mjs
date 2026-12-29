// Fixed DELL historical archive and managed-source retirement evidence.
// Pure verification alone is not administrative authorization. Live callers
// must read these exact bytes from the existing protected root custody.
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE,POSTNATIVE_IMMUTABLE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
export const DELL_ARCHIVE_MANIFEST_SHA256='8fcf4ae06257a100f222df6b17d5a2c53f14b5f3849734d9f6167f72a494492b';
export const HISTORICAL_ARCHIVE_FILES=Object.freeze({
 'initial-instruction.json':POSTNATIVE_IMMUTABLE.instructionSha256,
 'initial-native-intent.json':POSTNATIVE_IMMUTABLE.intentSha256,
 'initial-native.stdout.json':POSTNATIVE_IMMUTABLE.stdoutSha256,
 'initial-native.capture.json':POSTNATIVE_IMMUTABLE.captureSha256,
 'initial-native.receipt.json':POSTNATIVE_IMMUTABLE.receiptSha256,
 'original.json':POSTNATIVE_IMMUTABLE.originalSha256,
 'attempt1.json':POSTNATIVE_IMMUTABLE.qaArtifactSha256,
 'initial-first-lease-0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c.json':'0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c',
 'initial-intent.json':'eea302d604eb5c0d5d79538dea5cb147c94760aa8106235ef8ef12c75b8d9ae6',
 'initial-reclaim-stage-intent.json':'41f2392f2aa5ff1ad03b63fceba381ab9767fdff50029c0f596da5e9cdb2ceb8'
});
export const RETIRED_MANAGED_SOURCE_FILES=Object.freeze({
 'source-manifest.json':'4bce358b95d7febce9dcf5a66c225668d393f0bf276f1bc55eb1c4591321dab8',
 'artifacts/api-server/src/lib/b00106-openai-solution.mjs':'6c998e5739f4f46dc1f0b4fff178595afc9106fa2f72b3c841d7e3db75e0c010',
 'scripts/dev/b00106-openai-solution-worker.mjs':'8598737684d02b0534785f8efa62aace572fbb2048c1de9a7b65d976da5261da',
 'scripts/dev/b00106-qa-operation.mjs':'fdf1efb6569dd6b6fc699d705111431cf8d99b17361956e19678badea4e77f1f'
});
const deny=x=>{throw Error('B00106_DELL_CUSTODY_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
function decode(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>32768)deny('EXACT_BYTES_REQUIRED');
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{deny('JSON_REQUIRED')}
}
const base={version:1,host:'DELL',parentBridgeId:PARENT,originalNativeRunId:POSTNATIVE_RUN,frozenSourceCommit:POSTNATIVE_SOURCE};
const flags={grantsClaim:false,grantsExecution:false,grantsAck:false,releaseDecision:'NO_GO'};
export function inspectDellArchive({archiveBytes,archiveHashes}={}){
 const m=decode(archiveBytes),expected={kind:'B00106_HISTORICAL_ARCHIVE_READBACK_V1',...base,
  files:HISTORICAL_ARCHIVE_FILES,protectedArchiveAclVerified:true,originalPreserved:true,
  oldExecutionAdmissionRevoked:false,...flags};
 if(evidenceHash(archiveBytes)!==DELL_ARCHIVE_MANIFEST_SHA256||!same(m,expected)||!same(archiveHashes,HISTORICAL_ARCHIVE_FILES))
  deny('OWNER_ARCHIVE_MANIFEST_CHANGED');
 return Object.freeze({archiveManifestSha256:DELL_ARCHIVE_MANIFEST_SHA256,filesVerified:10,pinnedFilesVerified:7,grantsExecution:false});
}
export function inspectDellManagedRetirement({archiveBytes,archiveHashes,retirementBytes}={}){
 const a=inspectDellArchive({archiveBytes,archiveHashes}),r=decode(retirementBytes);
 const expected={kind:'B00106_MANAGED_SOURCE_RETIREMENT_V1',...base,archiveManifestSha256:a.archiveManifestSha256,
  sourceFiles:RETIRED_MANAGED_SOURCE_FILES,legacyManagedPathAbsent:true,protectedSourceAclVerified:true,
  originalEvidencePreserved:true,oldProcessCount:0,oldServiceCount:0,exactEnabledTaskCount:0,
  scope:'MANAGED_EXECUTION_ONLY',arbitraryOsExecutionExcluded:false,...flags};
 if(!same(r,expected))deny('EXACT_MANAGED_RETIREMENT_REQUIRED');
 return Object.freeze({...a,retirementManifestSha256:evidenceHash(retirementBytes),sourceFilesVerified:4,
  managedExecutionOnly:true,arbitraryOsExecutionExcluded:false,authorityAuthenticated:false});
}
