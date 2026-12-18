// Root-custodied successor admission plan and independent read-only DB
// checkpoint. No new signer. A plan is NOT created by this module; a separate
// authorized administrator must establish actual DELL exclusion and archive
// custody, then publish the receipt under the existing root trust boundary.
// No path, plan or evidence supplied by HTTP callers is accepted.
import {lstat,realpath,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {dirname,join} from 'node:path';
import {canonicalJson,evidenceHash,B006_BATCH} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as PARENT,B006_RECLAIM_CALLBACK} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE,POSTNATIVE_IMMUTABLE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {readSuccessorObserverSnapshot,successorIdentity,SUCCESSOR_PARENT_FACTS_SQL,inspectSuccessorParentFacts}
 from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {requireSuccessorObserverScope} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {requireParentDatabaseFence} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {inspectB00106ExpiredV2RecoveryCheckpoint} from '../../artifacts/api-server/src/lib/b00106-v2-recorded-custodian-otp-window.mjs';
import {inspectSuccessorHostCheckpoint} from '../../artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {REPLACEMENT_ID} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {HISTORICAL_ARCHIVE_FILES,inspectDellManagedRetirement} from './b00106-dell-managed-retirement.mjs';
export const SUCCESSOR_ACTIVATION_ROOT='/etc/ai-task/b00106-successor-activation';
const ROOT=SUCCESSOR_ACTIVATION_ROOT;
const deny=x=>{throw Error('B00106_SUCCESSOR_HOST_'+x)};
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===ks.slice().sort().join('|');
const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=v=>new Date(v).toISOString();
export const HISTORICAL_FILES=Object.freeze({
 'initial-instruction.json':POSTNATIVE_IMMUTABLE.instructionSha256,
 'initial-native-intent.json':POSTNATIVE_IMMUTABLE.intentSha256,
 'initial-native.stdout.json':POSTNATIVE_IMMUTABLE.stdoutSha256,
 'initial-native.capture.json':POSTNATIVE_IMMUTABLE.captureSha256,
 'initial-native.receipt.json':POSTNATIVE_IMMUTABLE.receiptSha256,
 'original.json':POSTNATIVE_IMMUTABLE.originalSha256,
 'attempt1.json':POSTNATIVE_IMMUTABLE.qaArtifactSha256
});
export function inspectAdministrativeExclusion({plan,receipt,archiveHashes,archiveBytes,retirementBytes,now=Date.now()}={}){
 const dell=inspectDellManagedRetirement({archiveBytes,archiveHashes,retirementBytes});
 if(!exact(plan,['kind','version','environment','successorId','candidateSha','mergeSha','exclusionReceiptSha256','config'])||
  plan.kind!=='B00106_SUCCESSOR_ACTIVATION_PLAN'||plan.version!==1||plan.environment!=='CST-DEV'||
  !commit(plan.candidateSha)||!commit(plan.mergeSha)||!hex(plan.exclusionReceiptSha256))
  deny('EXACT_PLAN_REQUIRED');
 // The protected root loader recognizes the fixed replacement identity,
 // but the legacy V4 action/identity parser must never reinterpret it.
 if(plan.successorId!==REPLACEMENT_ID)successorIdentity(plan.successorId);
 const cfg=plan.config;
 if(!exact(cfg,['releaseId','sourceCommit','provider','model','node'])||cfg.sourceCommit!==plan.candidateSha||cfg.provider!=='openai'||
 !/^[a-zA-Z0-9._:-]{1,120}$/.test(cfg.releaseId??'')||!/^[a-zA-Z0-9._:-]{1,100}$/.test(cfg.model??'')||/codex/i.test(cfg.model)||
 !/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(cfg.node??''))deny('REVIEWED_RUNTIME_CONFIG_REQUIRED');
 if(!exact(receipt,['kind','version','environment','host','parentBridgeId','originalNativeRunId','frozenSourceCommit',
  'successorId','candidateSha','mergeSha','configSha256','policy','historicalFiles','archiveManifestSha256','adminObservationId',
  'dellArchiveManifestSha256','dellRetirementManifestSha256','exclusionScope','arbitraryOsExecutionExcluded',
  'verifiedAt','oldProcessCount','oldServiceCount','protectedArchiveAclVerified','oldExecutionAdmissionRevoked',
  'adminReadbackVerified','grantsClaim','grantsExecution','grantsAck'])||
  receipt.kind!=='B00106_ADMINISTRATIVE_EXCLUSION_RECEIPT'||receipt.version!==1||receipt.environment!=='CST-DEV'||
  receipt.host!=='DELL'||receipt.parentBridgeId!==PARENT||receipt.originalNativeRunId!==POSTNATIVE_RUN||
  receipt.frozenSourceCommit!==POSTNATIVE_SOURCE||receipt.successorId!==plan.successorId||
  receipt.candidateSha!==plan.candidateSha||receipt.mergeSha!==plan.mergeSha||receipt.configSha256!==evidenceHash(cfg)||
  receipt.policy!=='MANAGED_LEGACY_OPERATION_PERMANENT_NO_GO_V1'||
  receipt.dellArchiveManifestSha256!==dell.archiveManifestSha256||receipt.dellRetirementManifestSha256!==dell.retirementManifestSha256||
  receipt.exclusionScope!=='MANAGED_EXECUTION_ONLY'||receipt.arbitraryOsExecutionExcluded!==false||
  !/^[a-z0-9_.:-]{12,180}$/i.test(receipt.adminObservationId??'')||
  !Number.isFinite(Date.parse(receipt.verifiedAt))||iso(receipt.verifiedAt)!==receipt.verifiedAt||
  Date.parse(receipt.verifiedAt)>now+5000||receipt.oldProcessCount!==0||receipt.oldServiceCount!==0||
  receipt.protectedArchiveAclVerified!==true||receipt.oldExecutionAdmissionRevoked!==true||receipt.adminReadbackVerified!==true||
  receipt.grantsClaim!==false||receipt.grantsExecution!==false||receipt.grantsAck!==false||
  canonicalJson(receipt.historicalFiles)!==canonicalJson(HISTORICAL_FILES)||
  Object.entries(HISTORICAL_FILES).some(([n,h])=>archiveHashes[n]!==h)||
  receipt.archiveManifestSha256!==evidenceHash(HISTORICAL_FILES)||
  plan.exclusionReceiptSha256!==evidenceHash(canonicalJson(receipt)+'\n'))
  deny('ADMINISTRATIVE_EXCLUSION_RECEIPT_REQUIRED');
 // Root custody is an explicit administrative trust boundary. These fields
 // are not a remotely verified Windows ACL by themselves. No API can mint it.
 return Object.freeze({successorId:plan.successorId,candidateSha:plan.candidateSha,
  mergeSha:plan.mergeSha,config:Object.freeze({...cfg}),configSha256:evidenceHash(cfg),exclusionSha256:plan.exclusionReceiptSha256,administrativeCustodyRequired:true});
}
export async function readSuccessorRootProtectedFile(path,max){
 if(!path.startsWith(ROOT+'/')||path.includes('/../')||path.includes('/./'))deny('FIXED_ROOT_REQUIRED');
 for(let p=dirname(path);;p=dirname(p)){
  const s=await lstat(p);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0||await realpath(p)!==p)deny('ROOT_ANCESTOR_REQUIRED');
  if(p==='/')break;
 }
 const before=await lstat(path);
 const valid=s=>s.isFile()&&!s.isSymbolicLink()&&s.uid===0&&s.nlink===1&&[0o400,0o600].includes(s.mode&0o777)&&s.size>0&&s.size<=max;
 if(!valid(before)||await realpath(path)!==path)deny('ROOT_FILE_REQUIRED');
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const s=await fd.stat(),b=await fd.readFile(),a=await fd.stat();
  const same=(x,y)=>['ino','dev','size','mtimeMs','ctimeMs'].every(k=>x[k]===y[k]);
  if(!valid(s)||!valid(a)||!same(before,s)||!same(s,a)||b.length!==s.size||!same(a,await lstat(path)))deny('ROOT_FILE_CHANGED');
  return b;
 }finally{await fd.close()}
}
function parseCanonical(b){
 let p;try{p=JSON.parse(b.toString('utf8'))}catch{deny('CANONICAL_JSON_REQUIRED')}
 if(b.toString('utf8')!==canonicalJson(p)+'\n')deny('CANONICAL_JSON_REQUIRED');
 return p;
}
export async function loadSuccessorRootPlan(){
 if(process.platform!=='linux'||process.geteuid?.()!==0||
  process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||
  process.env.B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED!=='true'||
  process.env.NODE_TEST_CONTEXT!==undefined)deny('ROOT_DEFAULT_OFF');
 const plan=parseCanonical(await readSuccessorRootProtectedFile(join(ROOT,'plan.json'),32768));
 const receipt=parseCanonical(await readSuccessorRootProtectedFile(join(ROOT,'exclusion.json'),32768));
 const archiveHashes={};
 for(const name of Object.keys(HISTORICAL_ARCHIVE_FILES))
  archiveHashes[name]=evidenceHash(await readSuccessorRootProtectedFile(join(ROOT,'archive',name),1048576));
 const archiveBytes=await readSuccessorRootProtectedFile(join(ROOT,'dell-archive-manifest.json'),32768);
 const retirementBytes=await readSuccessorRootProtectedFile(join(ROOT,'dell-retirement-manifest.json'),32768);
 const result=inspectAdministrativeExclusion({plan,receipt,archiveHashes,archiveBytes,retirementBytes});
 // Before OTP readiness, require both durable journals and the exact new
 // receiver directory to have been provisioned by the existing root operator.
 for(const p of [ROOT,join(ROOT,'archive'),join(ROOT,'coordinator'),join(ROOT,'receiver-journal'),
  join(ROOT,'receiver'),join(ROOT,'receiver',result.successorId),
  ...(result.successorId===REPLACEMENT_ID?[join(ROOT,'coordinator',REPLACEMENT_ID),join(ROOT,'receiver-journal',REPLACEMENT_ID)]:[])]){
  const stat=await lstat(p);
  if(!stat.isDirectory()||stat.isSymbolicLink()||stat.uid!==0||(stat.mode&0o777)!==0o700||await realpath(p)!==p)
   deny('PROTECTED_RUNTIME_DIRECTORY_REQUIRED');
 }
 return result;
}
async function historicalProof(c){
 let begun=false;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await c.query("SET LOCAL TIME ZONE 'UTC'");
  await requireSuccessorObserverScope(c);await requireParentDatabaseFence(c);
  const facts=(await c.query(SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,'B001-06',PARENT])).rows[0]?.facts;
  // Validate the frozen parent in the historical transaction. The exact
  // immutable digests are compared with the final snapshot below.
  inspectSuccessorParentFacts(facts,{payload:facts});
  const job=await c.query("SELECT a.id::text AS batch_id,j.job_key,j.status AS batch_status,j.evidence,j.bridge_callback_id AS expected_callback_id,b.id::text,b.source,b.external_id,b.status AS bridge_status,b.owner,b.lease_token::text,b.lease_until,b.callback_id,b.callback_received_at,b.result_verified_at FROM public.autonomous_batches a JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key='B001-06'",[B006_BATCH]);
  if(job.rowCount!==1||job.rows[0].id!==PARENT||job.rows[0].bridge_status!=='BLOCKED'||
   job.rows[0].expected_callback_id!==B006_RECLAIM_CALLBACK)deny('HISTORICAL_PARENT_REQUIRED');
  const events=await c.query("SELECT id::text,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1::uuid ORDER BY received_at,id LIMIT 14",[PARENT]);
  if(events.rowCount!==13)deny('HISTORICAL_EVENT13_REQUIRED');
  const observed=(await c.query('SELECT clock_timestamp() AS at')).rows[0].at;
  // This is an archival projection ONLY: the verified frozen original row
  // had RUNNING status before the approved quarantine. No database update.
  const row={...job.rows[0],bridge_status:'RUNNING',lease_until:iso(job.rows[0].lease_until)};
  const proof=inspectB00106ExpiredV2RecoveryCheckpoint({row,events:events.rows.map(e=>({...e,received_at:iso(e.received_at)})),dbObservedAt:iso(observed)});
  if(proof.historicalSignatureVerifiedAtReceipt!==true||proof.oldReceiptReusableForOtp!==false||
   proof.oldReceiptReusableForExecution!==false||proof.grantsClaim!==false)deny('ARCHIVED_RECEIPT_REQUIRED');
  await c.query('ROLLBACK');begun=false;return Object.freeze({
   parentFacts:Object.freeze(facts),historicalReceiptSha256:proof.historicalCustodianReceiptSha256
  });
 }finally{if(begun)await c.query('ROLLBACK').catch(()=>{})}
}
// Historical verification may take several network round trips. Do it first,
// then take a genuinely new independent operational snapshot. Never restamp
// the old observation or extend the unchanged five-second application gate.
async function collectFreshObserverFacts(client,readHistorical=historicalProof,readSnapshot=readSuccessorObserverSnapshot){
 const historical=await readHistorical(client);
 const s=await readSnapshot({client});
 if(s.scopePolicyVerified!==true||s.databaseFenceVerified!==true||
    s.parentFacts.bridgeStatus!=='BLOCKED'||s.parentFacts.batchStatus!=='PENDING')
  deny('QUARANTINED_PARENT_REQUIRED');
 // Both transactions must agree on the exact frozen parent row, original
 // events and old fence. A changed parent is denied, not cached or rebound.
 inspectSuccessorParentFacts(historical.parentFacts,{payload:historical.parentFacts});
 inspectSuccessorParentFacts(s.parentFacts,{payload:historical.parentFacts});
 const before=Date.parse(historical.parentFacts.dbObservedAt),after=Date.parse(s.parentFacts.dbObservedAt);
 if(!Number.isFinite(before)||!Number.isFinite(after)||after<before||
    !hex(historical.historicalReceiptSha256))deny('HISTORICAL_CURRENT_BINDING_REQUIRED');
 return Object.freeze({snapshot:s,historicalReceiptSha256:historical.historicalReceiptSha256});
}
// Explicit test-only composition seam. Live socket calls only the fixed
// historical signature verifier and scoped observer functions above.
export async function collectFreshObserverFactsFixture({readHistorical,readSnapshot}={}){
 if(process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development'||
    process.env.NODE_TEST_CONTEXT!=='child-v8'||typeof readHistorical!=='function'||typeof readSnapshot!=='function')
  deny('ORDERING_FIXTURE_ONLY');
 return collectFreshObserverFacts(undefined,readHistorical,readSnapshot);
}
export async function readSuccessorHostCheckpoint(){
 const plan=await loadSuccessorRootPlan();
 if(plan.successorId===REPLACEMENT_ID)deny('REPLACEMENT_REQUIRES_DISTINCT_CHECKPOINT');
 const client=await connectAuthenticatedB00106ObserverClient();
 try{
 const {snapshot:s,historicalReceiptSha256}=await collectFreshObserverFacts(client);
 return inspectSuccessorHostCheckpoint({kind:'B00106_SUCCESSOR_HOST_CHECKPOINT_V1',version:1,environment:'CST-DEV',
  candidateSha:plan.candidateSha,mergeSha:plan.mergeSha,configSha256:plan.configSha256,successorId:plan.successorId,
  parentFacts:{...s.parentFacts,dbObservedAt:iso(s.parentFacts.dbObservedAt)},predecessor:s.predecessor,
  historicalReceiptSha256,exclusionSha256:plan.exclusionSha256,oldWorkerExclusionVerified:true,oldWorkerExclusionScope:'MANAGED_EXECUTION_ONLY',
  databaseFenceVerified:true,guardSourceSha256:s.guardSourceSha256,scopePolicyVerified:true,
  independentDbAuthenticated:true,successor:s.successor,reservation:s.reservation,dbObservedAt:iso(s.parentFacts.dbObservedAt),
  grantsClaim:false,grantsExecution:false,grantsAck:false});
 }finally{await client.end()}
}
