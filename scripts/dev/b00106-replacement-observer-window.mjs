// Source-only admission for ONE CST-DEV replacement archive observation.
// No credential creation, role renewal, DB write, worker authority or retry.
import {execFileSync} from 'node:child_process';
import {constants,readFileSync} from 'node:fs';
import {lstat,open,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

export const UNIT='b00106-replacement-observer-once.service';
const SOURCE='/opt/ai-task/review-tools/b00106-replacement/source';
const STATE='/var/lib/ai-task-b00106-replacement-observer';
const WINDOW='/etc/ai-task/b00106-successor-activation/replacement-observer/window.json';
const PROJECT='xssrfshdrtdfupgqwfdw';
const ROLE='ai_task_b00106_observer_dev';
const ARCHIVE='279452c5-0ba9-4ddc-8666-b4bd6aa58819';
const POLICY='50799eca5c94d6e666ba2f66182da393cfebf996426999b604a04fc7702d9385';
const SCOPE='0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae';
export const WINDOW_MAX_MS=180000;
const deny=x=>{throw Error('B00106_REPLACEMENT_ONESHOT_'+x)};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
function time(x){const n=Date.parse(x);if(typeof x!=='string'||!Number.isFinite(n)||new Date(n).toISOString()!==x)deny('CLOCK');return n}
export function requireOneShotEnvironment(e){
 if(e.APP_ENV!=='development'||e.NODE_ENV!=='development'||
  e.B00106_REPLACEMENT_ONESHOT_ENABLED!=='true'||
  e.B00106_REPLACEMENT_ARCHIVE_READ_ENABLED!=='true'||
  e.B00106_REPLACEMENT_SCOPE_READ_ENABLED!=='true'||
  e.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true'||
  e.PUBLIC_APP_BASE_URL!=='https://dev-ai-task.cstlogistic.co.id')
  deny('DEFAULT_OFF_OR_WRONG_ENVIRONMENT');
 const off=['AI_TASK_DEV_B00106_WORKER_EXECUTE','AI_TASK_DEV_B00106_EXECUTE',
  'AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED',
  'B00106_SUCCESSOR_COORDINATOR_ENABLED','B00106_SUCCESSOR_RECEIVER_EXECUTE'];
 if(off.some(k=>e[k]!=='false')||
  ['CI','NODE_TEST_CONTEXT','DATABASE_URL','SUPABASE_DATABASE_URL','SUPABASE_SERVICE_ROLE_KEY','NODE_OPTIONS','NODE_PATH','PGPASSWORD','PGHOST','PGUSER','PGSERVICE','PGSERVICEFILE'].some(k=>e[k]!==undefined)||
  Object.keys(e).some(k=>k.startsWith('B00106_')&&k.includes('FIXTURE')))
  deny('ISOLATED_READER_REQUIRED');
}
export function checkReplacementWindow(w,now){
 if(!exact(w,['kind','environment','projectRef','archiveId','policySha256','scopeSha256','unit','windowId',
  'issuedAt','expiresAt','reviewPr','sourceManifest','sourceManifestSha256'])||
  w.kind!=='B00106_REPLACEMENT_OBSERVER_WINDOW_V1'||w.environment!=='CST-DEV'||
  w.projectRef!==PROJECT||w.archiveId!==ARCHIVE||w.policySha256!==POLICY||w.scopeSha256!==SCOPE||w.unit!==UNIT||
  !uuid(w.windowId)||!Number.isSafeInteger(w.reviewPr)||w.reviewPr<=468||
  !exact(w.sourceManifest,['kind','reviewHead','reviewMerge','treeSha'])||
  w.sourceManifest.kind!=='B00106_EXPIRED_INITIAL_REVIEWED_SOURCE'||
  !['reviewHead','reviewMerge','treeSha'].every(k=>sha(w.sourceManifest[k]))||
  w.sourceManifest.reviewHead===w.sourceManifest.reviewMerge||
  w.sourceManifestSha256!==evidenceHash(w.sourceManifest))deny('EXACT_ENROLLMENT_REQUIRED');
 const start=time(w.issuedAt),end=time(w.expiresAt);
 if(!Number.isSafeInteger(now)||start>now||now>=end||end-start>WINDOW_MAX_MS||end<=start)
  deny('WINDOW_CLOSED');
}
// The role expiry must be verified using its actual authenticated read-only
// connection, after admission to the expanded catalog; not an admin receipt.
export const BOUNDED_ROLE_SQL=`SELECT current_user::text AS actor,session_user::text AS login,
 current_setting('transaction_read_only') AS ro,current_setting('transaction_isolation') AS isolation,
 r.rolconnlimit=1 AS one_connection,
 r.rolcanlogin AND r.rolvaliduntil>clock_timestamp() AND r.rolvaliduntil<=$1::timestamptz
  AND clock_timestamp()>=$2::timestamptz AND clock_timestamp()<$1::timestamptz AS bounded
 FROM pg_catalog.pg_roles r WHERE r.rolname=current_user`;
export async function requireBoundedObserverRole(client,w){
 const q=await client.query(BOUNDED_ROLE_SQL,[w.expiresAt,w.issuedAt]),r=q.rows?.[0];
 if(q.rowCount!==1||q.rows?.length!==1||r?.actor!==ROLE||r.login!==ROLE||
  r.ro!=='on'||r.isolation!=='repeatable read'||r.one_connection!==true||r.bounded!==true)
  deny('EXACT_BOUNDED_OBSERVER_ROLE_REQUIRED');
}
// This is a passive report only. No raw event, row, lease token or bearer
// authority. A separate reviewer must judge custody and source externally.
export function projectOneShotReport(r,w,now){
 checkReplacementWindow(w,now);
 const observed=time(r?.observedAt);
 const positives=['readOnly','observerTransportAuthenticated','archiveReadbackVerified','independentDbAuthenticated',
  'scopePolicyVerified','databaseFenceVerified','archivedSessionsVerified','replacementAbsenceVerified'];
 const negatives=['archivedNativeOriginAuthenticated','oldWorkerExclusionVerified','authorityAuthenticated',
  'grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'];
 if(r?.kind!=='B00106_REPLACEMENT_ARCHIVE_READ_ONLY_RESULT'||r.archivedSuccessorId!==ARCHIVE||
  !uuid(r.archivalReceiptId)||r.releaseDecision!=='NO_GO'||
  !positives.every(k=>r[k]===true)||!negatives.every(k=>r[k]===false)||
  observed<time(w.issuedAt)||observed>now||now-observed>10000)deny('EXACT_FRESH_PASSIVE_REPORT_REQUIRED');
 const keys=['archivalReceiptSha256','archivedJobSha256','archivedHistorySha256','originalEventsSha256',
  'parentRowSha256','parentHistorySha256','parentFenceSha256','predecessorAcceptanceSha256'];
 if(!keys.every(k=>hash(r[k])))deny('REPORT_HASH_REQUIRED');
 return Object.freeze({kind:'B00106_REPLACEMENT_ONESHOT_READ_ONLY_RESULT',environment:'CST-DEV',
  projectRef:PROJECT,sourceCommit:w.sourceManifest.reviewHead,windowId:w.windowId,scopePolicySha256:POLICY,
  archiveId:ARCHIVE,archivalReceiptId:r.archivalReceiptId,observedAt:r.observedAt,
  ...Object.fromEntries(keys.map(k=>[k,r[k]])),verification:'MATCH',releaseDecision:'NO_GO',
  readOnly:true,observerTransportAuthenticated:true,scopePolicyVerified:true,
  archivedSessionsVerified:true,replacementAbsenceVerified:true,oldWorkerExclusionVerified:false,
  archivedNativeOriginAuthenticated:false,authorityAuthenticated:false,grantsReservation:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}
async function consumeWindow(w){
 for(const p of ['/var','/var/lib',STATE]){
  const s=await lstat(p);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||(s.mode&0o022)!==0||await realpath(p)!==p||
   (p===STATE&&(s.mode&0o777)!==0o700))deny('ROOT_STATE_REQUIRED');
 }
 // The window ID survives restart; do not remove or retry a consumed ID,
 // even if DB connection/read/close failed or a result is unavailable.
 const f=await open(join(STATE,w.windowId+'.consumed'),constants.O_WRONLY|constants.O_CREAT|
  constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{await f.writeFile(evidenceHash(w)+'\n');await f.sync()}finally{await f.close()}
 const dir=await open(STATE,constants.O_RDONLY|constants.O_DIRECTORY);
 try{await dir.sync()}finally{await dir.close()}
}
export async function openReplacementObserverWindow(){
 if(arguments.length!==0)deny('NO_CALLER_INPUT');
 requireOneShotEnvironment(process.env);
 if(process.platform!=='linux'||process.geteuid?.()!==0||
  Number(process.versions.node.split('.')[0])<22||
  resolve(fileURLToPath(new URL('../..',import.meta.url)))!==SOURCE||
  process.cwd()!==SOURCE)deny('ROOT_REVIEW_SOURCE_REQUIRED');
 const {readSuccessorRootProtectedFile}=await import('./b00106-successor-host-checkpoint.mjs');
 const {checkSupervisor}=await import('./b00106-automated-review.mjs');
 const {verifyExpiredInitialReviewedSource}=await import('./b00106-expired-initial-reviewed-source.mjs');
 const {readB00106RecoveryGithubReview,requireB00106RecoveryGithubReview}=
  await import('../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs');
 const load=()=>readSuccessorRootProtectedFile(WINDOW,8192);
 const bytes=await load(),w=JSON.parse(bytes.toString('utf8'));
 if(canonicalJson(w)+'\n'!==bytes.toString('utf8'))deny('CANONICAL_WINDOW_REQUIRED');
 const context=()=>{
  requireOneShotEnvironment(process.env);
  const s=execFileSync('/usr/bin/systemctl',['show','--no-pager',
   '--property=Id,Type,Restart,ProtectSystem,NoNewPrivileges,ControlGroup,MainPID,InvocationID',UNIT],
   {encoding:'utf8',timeout:2000,maxBuffer:8192,stdio:['ignore','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C'}});
  checkSupervisor({unit:UNIT,properties:Object.fromEntries(s.trim().split('\n').map(l=>l.split('='))),
   pid:process.pid,cgroup:readFileSync('/proc/self/cgroup','utf8').trim(),
   invocation:process.env.INVOCATION_ID,credentials:process.env.CREDENTIALS_DIRECTORY});
  checkReplacementWindow(w,Date.now());
 };
 context();
 const m=w.sourceManifest;
 await verifyExpiredInitialReviewedSource({sourceManifest:m,sourceRoot:SOURCE,
  approval:{reviewHead:m.reviewHead,reviewMerge:m.reviewMerge,sourceManifestSha256:w.sourceManifestSha256}});
 const binding={prNumber:w.reviewPr,candidateSha:m.reviewHead,expectedMergeSha:m.reviewMerge};
 const prior={prNumber:468,candidateSha:'4c274fd07d1f4d34a3275c11e1e41afcc5a36a6d',
  expectedMergeSha:'1895ae276d1e7cdc9907aa6917a61f5486d1143f'};
 const [review,policyReview]=await Promise.all([readB00106RecoveryGithubReview(binding),readB00106RecoveryGithubReview(prior)]);
 async function recheck(){
  context();if(!(await load()).equals(bytes))deny('WINDOW_CHANGED');
  requireB00106RecoveryGithubReview(review,binding);
  requireB00106RecoveryGithubReview(policyReview,prior);
 }
 await recheck();
 await consumeWindow(w);
 await recheck();
 let phase=0,usedClient;
 return Object.freeze({
  async beginRead(client){
   if(phase!==0)deny('REPLAY');
   phase=1;usedClient=client;await recheck();await requireBoundedObserverRole(client,w);
  },
  async endRead(client){
   if(phase!==1||client!==usedClient)deny('REPLAY');
   phase=2;await recheck();await requireBoundedObserverRole(client,w);
  },
  async finish(r){
   if(phase!==2)deny('REPLAY');phase=3;await recheck();
   return projectOneShotReport(r,w,Date.now());
  }
 });
}
