// Incident #591 only. No operational review object, socket or transport.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
const previous='155d683503706e147cd6f927f48aa83e31e8b062';
const deployed='da85faf950d3a108f9e32ac3c8271ad8ec9d5ee5';
const candidate='964b407d2903497d149975e794e97dbff4e0a667';
const consent='fa584f7e9872d888051c17e7c73ff96ac6bf2902';
const successor='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92';
const reservation='83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879';
import {readFileSync} from 'node:fs';
const until=Date.parse('2026-12-24T17:00:00.000Z');
const deadline='2026-12-24T13:00:00.000Z';
const journals={
 'state.json':'f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836',
 'native-continuation-transport.json':'7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17',
 'native-continuation-transport-recovery.json':'996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0'
};
function check(ok){if(!ok)throw Error('B00106_INCIDENT_589_HOLD')}

// Structural inspection alone is never evidence of a commit.
export function inspectIncident589(s,now=Date.now()){
 check(s.release.prNumber===586&&s.release.mergeSha===previous&&
  s.release.candidateSha==='c7848d4cff46b1d38d4821f1c42c248304f64cbb'&&
  s.prNumber===587&&s.approvalHead===consent&&s.deadline===deadline&&now>=Date.parse(deadline)&&now<until);
 check(s.base===previous&&s.head===candidate&&s.merge===deployed&&
  s.develop===deployed&&s.build===deployed&&s.id===successor&&s.reservation===reservation);
 check(Object.keys(s.hashes).length===3&&Object.entries(journals).every(([k,v])=>s.hashes[k]===v));
 const stamp=Date.parse(s.observedAt);
 check(Number.isFinite(now)&&Number.isFinite(stamp)&&stamp<=now&&now-stamp<15000);
 return Object.freeze({kind:'B00106_INCIDENT_589_HOLD',historicalMerge:previous,observedRelease:deployed,
  successor,observedAt:new Date(stamp).toISOString(),remainingAttempts:0,grantsClaim:false,
  grantsReservation:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}

// #587 is historical only. No renewal, registration or operational credentials.
const component='scripts/dev/b00106-generation3-reservation-reconciliation.mjs';
const branchName='review/b00106-589-integrate-597';
const digest=b=>createHash('sha256').update(b).digest('hex');
const readerPath='scripts/dev/b00106-generation3-reservation-reconciliation-reader.mjs';
const consentPath='docs/ops/b00106-589-reconciliation.json';
export function inspectWindow(e,now=Date.now()){
 check(Number.isFinite(now)&&now>=Date.parse(deadline)&&now<until);
 check(e.APP_ENV==='development'&&e.NODE_ENV==='development'&&!('NODE_TEST_CONTEXT' in e)&&
  e.PUBLIC_APP_BASE_URL==='https://dev-ai-task.cstlogistic.co.id'&&e.AI_TASK_DEV_B00106_ADMIN_HOLD==='true'&&
  e.B00106_INCIDENT_589_READ_ONLY==='true'&&e.B00106_GITHUB_APP_REVIEW_AUTH_ENABLED==='true'&&
  e.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED==='true'&&
  ['AI_DISPATCHER_ENABLED','AI_DEV_SAFE_WORKERS_ENABLED','AI_PRODUCTION_WORKERS_ALLOWED',
   'B00106_GENERATION3_RUNTIME_ENABLED','B00106_GENERATION3_EXECUTION_ENABLED',
   'B00106_GENERATION3_RECEIVER_ENABLED','B00106_GENERATION3_RESERVATION_ENABLED'].every(k=>e[k]==='false')&&
  !Object.keys(e).some(k=>/FIXTURE|DATABASE_URL|AI_TASK_BRIDGE.*TOKEN|DISPOSABLE_REGISTRY/.test(k))&&
  /^[a-f0-9]{40}$/.test(e.INCIDENT_HEAD)&&/^[1-9][0-9]+$/.test(e.INCIDENT_PR)&&Number(e.INCIDENT_PR)>597);
}
export function inspectApproval(pr,reviews,head,now=Date.now()){
 check(pr.user.login==='Travelintrips'&&pr.state==='open'&&pr.merged===false&&pr.draft===false&&
  pr.base.ref==='develop'&&pr.base.sha===deployed&&pr.head.sha===head&&pr.head.ref===branchName&&
  [pr.head,pr.base].every(x=>x.repo.full_name==='Travelintrips/AI-Task-Hub')&&pr.changed_files===8);
 const relevant=reviews.filter(r=>!['COMMENTED','PENDING'].includes(r.state));
 const a=relevant.filter(r=>r.user.id===343134351).at(-1);
 check(!relevant.some(r=>r.state==='CHANGES_REQUESTED')&&a?.state==='APPROVED'&&a.user.login==='bizportal'&&
  a.user.type==='User'&&['OWNER','MEMBER','COLLABORATOR'].includes(a.author_association)&&a.commit_id===head&&
  Date.parse(a.submitted_at)>=Date.parse(deadline)&&Date.parse(a.submitted_at)<=now&&now<until);
}

async function source(token,review,ci){
 const repo='Travelintrips/AI-Task-Hub',e=process.env;
 async function get(path){
  const r=await fetch('https://api.github.com/repos/'+repo+path,{redirect:'error',cache:'no-store',
   headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(8000)});
  check(r.ok&&!r.headers.get('link')?.includes('rel="next"'));return r.json();
 }
 const endpoint='/pulls/'+e.INCIDENT_PR;
 const [pr,branch,owner,p,reviews,files,checks,history]=await Promise.all([
  get('/pulls/589'),get('/branches/develop'),review({prNumber:589,candidateSha:candidate,expectedMergeSha:deployed}),
  get(endpoint),get(endpoint+'/reviews?per_page=100'),get(endpoint+'/files?per_page=100'),
  get('/commits/'+e.INCIDENT_HEAD+'/check-runs?per_page=100&filter=latest'),get('/pulls/587')]);
 check(owner.reviewer==='bizportal'&&pr.number===589&&pr.merged===true&&pr.draft===false&&
  pr.base.ref==='develop'&&pr.base.repo.full_name===repo&&pr.head.repo.full_name===repo&&
  history.head.sha===consent&&history.base.sha===previous&&p.number===Number(e.INCIDENT_PR));
 inspectApproval(p,reviews,e.INCIDENT_HEAD);ci(e.INCIDENT_HEAD,checks);
 check(files.length===8);
 for(const path of [readerPath,readerPath.replace('.mjs','.test.mjs'),consentPath,...[".github/workflows/b00106-reservation-reconciliation.yml", "scripts/dev/b00106-generation3-reservation-reconciliation-pg17.sh", "scripts/dev/b00106-generation3-reservation-reconciliation.mjs", "scripts/dev/b00106-generation3-reservation-reconciliation.test.mjs", "scripts/dev/b00106-generation3-reservation-reconciliation-reader.smoke.mjs"]]){
  const f=files.find(x=>x.filename===path),b=readFileSync(new URL('../../'+path,import.meta.url));
  check(f?.status==='added'&&f.sha===createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'));
 }
 const doc=JSON.parse(readFileSync(new URL('../../'+consentPath,import.meta.url)));
 check(doc.readerSha256===digest(readFileSync(new URL(import.meta.url)))&&
  doc.reconciliationSha256===digest(readFileSync(new URL('../../'+component,import.meta.url)))&&
  doc.reconciliationHead==='5ca82ed2a66f006d4b8023bcb6385aeb86ae0364'&&
  doc.kind==='CST_DEV_B00106_RECONCILIATION_READ_ONLY_V1'&&doc.environment==='CST-DEV'&&doc.deployedSha===deployed&&
  doc.validFrom===deadline&&doc.deadline===new Date(until).toISOString()&&doc.successorId===successor&&
  doc.reservationSha256===reservation&&doc.historicalConsentHead===consent&&doc.historicalReleaseMerge===previous&&
  doc.maxRecoveryTransportAttempts===0&&doc.maxAdditionalReservations===0&&doc.scope==='READ_ONLY_EXISTING_SUCCESSOR_ONLY'&&
  ['grantsAck','grantsClaim','grantsResult','grantsExecution','globalWorkers','productionChanges'].every(k=>doc[k]===false));
 return {base:pr.base.sha,head:pr.head.sha,merge:pr.merge_commit_sha,develop:branch.commit.sha};
}

export async function readIncident589(){
 const e=process.env;
 check(arguments.length===0&&process.platform==='linux'&&process.geteuid?.()===0&&
  e.B00106_INCIDENT_589_READ_ONLY==='true'&&Date.now()>=Date.parse(deadline)&&Date.now()<until);
 inspectWindow(e);
 const {readIndependentDevHoldReview,inspectIndependentDevMergeChecks}=await import('../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs');
 const {readB00106GithubAppReviewToken}=await import('../../artifacts/api-server/src/lib/b00106-github-app-review-auth.mjs');
 const {readSuccessorRootProtectedFile:read,SUCCESSOR_ACTIVATION_ROOT:root}=await import('./b00106-successor-host-checkpoint.mjs');
 const {inspectGeneration3RecoveryCustody}=await import('./b00106-generation3-recovery-custody.mjs');
 const {reconcileExistingReservationInTransaction}=await import('./b00106-generation3-reservation-reconciliation.mjs');
 const {connectAuthenticatedB00106ObserverClient}=await import('./b00106-postnative-direct-reader.mjs');
 const token=await readB00106GithubAppReviewToken();
 check(token);
 async function snapshot(observedAt){
  inspectWindow(e);
  const settings={prNumber:587,approvalHead:consent,deadline,release:{prNumber:586,mergeSha:previous,candidateSha:'c7848d4cff46b1d38d4821f1c42c248304f64cbb'}};
  const release=await source(token,readIndependentDevHoldReview,inspectIndependentDevMergeChecks);
  const hashes={};
  for(const name of Object.keys(journals)){
   const bytes=await read(join(root,'coordinator',successor,name),4194304);
   hashes[name]=createHash('sha256').update(bytes).digest('hex');
  }
  const marker=execFileSync('/usr/bin/docker',['exec','ai-task-development','cat','/app/artifacts/api-server/dist/build-sha'],
   {env:{PATH:'/usr/bin:/bin'},timeout:3000,maxBuffer:64,stdio:['ignore','pipe','ignore']});
  check(marker.toString()===deployed+'\n');
  const flags=JSON.parse(execFileSync('/usr/bin/docker',['inspect','--format','{{json .Config.Env}}','ai-task-development'],
   {env:{PATH:'/usr/bin:/bin'},timeout:3000,stdio:['ignore','pipe','ignore']}));
  check(flags.includes('AI_TASK_DEV_B00106_ADMIN_HOLD=true')&&flags.includes('B00106_GENERATION3_RUNTIME_ENABLED=false'));
  const path=join(root,'generation3-activation','custody.json'),bytes=await read(path,32768);
  const {canonicalJson}=await import('../../artifacts/api-server/src/lib/b00106-openai-solution.mjs');
  const raw=JSON.parse(bytes);
  check(bytes.toString()===canonicalJson(raw)+'\n'&&(await read(path,32768)).equals(bytes));
  const custody=inspectGeneration3RecoveryCustody(raw);
  inspectWindow(e);
  const proof=inspectIncident589({...settings,...release,hashes,build:marker.toString().slice(0,-1),id:successor,reservation,
   observedAt:observedAt??new Date().toISOString()});
  return {proof,custody};
 }
 const before=await snapshot();
 const c=await connectAuthenticatedB00106ObserverClient();
 let row;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
   inspectWindow(e);
   const role=await c.query("SELECT current_user AS name,current_setting('transaction_read_only') AS ro,rolvaliduntil AS expiry FROM pg_roles WHERE rolname=current_user");
   check(role.rowCount===1&&role.rows[0].name==='ai_task_b00106_observer_dev'&&role.rows[0].ro==='on'&&role.rows[0].expiry?.getTime()===until);
   row=await reconcileExistingReservationInTransaction(c);
   check(row.decision==='HOLD'&&row.remainingAttempts===0&&row.successorId===successor&&
    row.reservationSha256===reservation&&row.finalAckVerified===false&&row.externalEffectsExcluded===false&&
    ['grantsClaim','grantsReservation','grantsExecution','grantsResult','grantsAck'].every(k=>row[k]===false));
  }finally{await c.query('ROLLBACK')}
 }finally{await c.end()}
 const after=await snapshot(row.observedAt);
 check(JSON.stringify(before.custody)===JSON.stringify(after.custody));
 return Object.freeze({...after.proof,reconciliation:row});
}
