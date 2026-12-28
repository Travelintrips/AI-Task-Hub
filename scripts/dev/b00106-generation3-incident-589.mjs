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
  s.prNumber===587&&s.approvalHead===consent&&s.deadline===deadline&&now<Date.parse(deadline));
 check(s.base===previous&&s.head===candidate&&s.merge===deployed&&
  s.develop===deployed&&s.build===deployed&&s.id===successor&&s.reservation===reservation);
 check(Object.keys(s.hashes).length===3&&Object.entries(journals).every(([k,v])=>s.hashes[k]===v));
 const stamp=Date.parse(s.observedAt);
 check(Number.isFinite(now)&&Number.isFinite(stamp)&&stamp<=now&&now-stamp<15000);
 return Object.freeze({kind:'B00106_INCIDENT_589_HOLD',historicalMerge:previous,observedRelease:deployed,
  successor,observedAt:new Date(stamp).toISOString(),remainingAttempts:0,grantsClaim:false,
  grantsReservation:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}

async function source(token,review,settings,inspect){
 const repo='Travelintrips/AI-Task-Hub';
 async function get(path){
  const r=await fetch('https://api.github.com/repos/'+repo+path,{redirect:'error',cache:'no-store',
   headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(8000)});
  check(r.ok&&!r.headers.get('link')?.includes('rel="next"'));
  return r.json();
 }
 const [pr,branch,historical,files,reviews,owner]=await Promise.all([
  get('/pulls/589'),get('/branches/develop'),get('/pulls/587'),
  get('/pulls/587/files?per_page=100'),get('/pulls/587/reviews?per_page=100'),
  review({prNumber:589,candidateSha:candidate,expectedMergeSha:deployed})]);
 check(owner.reviewer?.toLowerCase()==='bizportal'&&pr.number===589&&pr.merged===true&&pr.draft===false&&
  pr.base.ref==='develop'&&pr.base.repo.full_name===repo&&pr.head.repo.full_name===repo);
 // Validate the original artifact without registering authenticated transport authority.
 inspect({...settings,pr:historical,files,reviews});
 return {base:pr.base.sha,head:pr.head.sha,merge:pr.merge_commit_sha,develop:branch.commit.sha};
}

export async function readIncident589(){
 const e=process.env;
 check(arguments.length===0&&process.platform==='linux'&&process.geteuid?.()===0&&
  e.B00106_INCIDENT_589_READ_ONLY==='true'&&Date.now()<Date.parse(deadline));
 const {generation3RootObserverConfigured}=await import('../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs');
 check(generation3RootObserverConfigured(e));
 const {generation3ContinuationRenewalSettings,inspectGeneration3ContinuationRenewal}=await import('../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs');
 const {readIndependentDevHoldReview}=await import('../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs');
 const {readB00106GithubAppReviewToken}=await import('../../artifacts/api-server/src/lib/b00106-github-app-review-auth.mjs');
 const {readSuccessorRootProtectedFile:read,SUCCESSOR_ACTIVATION_ROOT:root}=await import('./b00106-successor-host-checkpoint.mjs');
 const {readGeneration3RecoveryCustody}=await import('./b00106-generation3-recovery-custody.mjs');
 const {generation3Identity}=await import('../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs');
 const {readGeneration3ConsumptionInTransaction}=await import('../../artifacts/api-server/src/lib/b00106-generation3-consumed-ledger.mjs');
 const {requireParentDatabaseFence}=await import('../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs');
 const {G3_STATE_SQL}=await import('./b00106-generation3-consumed-state-reader.mjs');
 const {connectAuthenticatedB00106ObserverClient}=await import('./b00106-postnative-direct-reader.mjs');
 const token=await readB00106GithubAppReviewToken();
 check(token);
 async function snapshot(observedAt){
  const settings=generation3ContinuationRenewalSettings(e);
  check(settings&&settings.prNumber===587&&settings.release.prNumber===586);
  const release=await source(token,readIndependentDevHoldReview,settings,inspectGeneration3ContinuationRenewal);
  const hashes={};
  for(const name of Object.keys(journals)){
   const bytes=await read(join(root,'coordinator',successor,name),4194304);
   hashes[name]=createHash('sha256').update(bytes).digest('hex');
  }
  const marker=execFileSync('/usr/bin/docker',['exec','ai-task-development','cat','/app/artifacts/api-server/dist/build-sha'],
   {env:{PATH:'/usr/bin:/bin'},timeout:3000,maxBuffer:64,stdio:['ignore','pipe','ignore']});
  check(marker.toString()===deployed+'\n');
  const custody=await readGeneration3RecoveryCustody();
  check(generation3RootObserverConfigured(e));
  const proof=inspectIncident589({...settings,...release,hashes,build:marker.toString().slice(0,-1),id:successor,reservation,
   observedAt:observedAt??new Date().toISOString()});
  return {proof,custody};
 }
 const before=await snapshot();
 const i=generation3Identity();
 check(i.bridgeJobId===successor);
 const c=await connectAuthenticatedB00106ObserverClient();
 let row;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
   await requireParentDatabaseFence(c);
   const ledger=await readGeneration3ConsumptionInTransaction(c,reservation);
   check(ledger.receiptId==='1b0c7f86-eb73-483d-8542-992b9f0f8ea8'&&ledger.replacementId===successor);
   const q=await c.query(G3_STATE_SQL,[successor,i.idempotencyKey,i.externalId]);
   row=q.rows[0];
   check(q.rowCount===1&&row.id===successor&&row.identityCount===1&&row.observedAt instanceof Date);
  }finally{await c.query('ROLLBACK')}
 }finally{await c.end()}
 const after=await snapshot(row.observedAt.toISOString());
 check(JSON.stringify(before.custody)===JSON.stringify(after.custody));
 return Object.freeze({...after.proof,status:row.status,eventCount:row.eventCount,
  hasResult:row.hasResult,resultVerified:row.resultVerified,commitOutcome:'UNDETERMINED'});
}
