import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectB00106RecoveryGithubReview as inspect} from './b00106-recovery-github-review.mjs';
const sha='a'.repeat(40),repo={full_name:'Travelintrips/AI-Task-Hub'};
function fixture(){
 const review={id:42,user:{login:'bizportal',type:'User'},state:'APPROVED',commit_id:sha,
  submitted_at:'2026-12-13T10:00:00Z',author_association:'COLLABORATOR'};
 return {prNumber:432,candidateSha:sha,pr:{number:432,head:{sha,repo},base:{ref:'develop',repo},
  user:{login:'Travelintrips'},draft:false,merged:true,merge_commit_sha:'b'.repeat(40)},
  reviews:[review],checks:{total_count:2,check_runs:['AI Task DEV test, typecheck, build',
   'B00106 actual Linux OS and PostgreSQL 17 composition'].map((name,i)=>({name,head_sha:sha,
   app:{slug:'github-actions'},status:'completed',conclusion:'success',
   details_url:'https://github.com/Travelintrips/AI-Task-Hub/actions/runs/1/job/'+(i+1)}))}};
}
test('exact merged DEV source, distinct collaborator approval and required CI',()=>{
 assert.deepEqual(inspect(fixture()),{headSha:sha,ciHeadSha:sha,author:'Travelintrips',
 reviewer:'bizportal',reviewId:'42',state:'APPROVED',ciConclusion:'success',reviewedAt:'2026-12-13T10:00:00.000Z'});
});
for(const [name,mutate] of [
 ['wrong SHA',x=>x.pr.head.sha='c'.repeat(40)],
 ['wrong branch',x=>x.pr.base.ref='main'],
 ['not merged',x=>x.pr.merged=false],
 ['self review',x=>x.reviews[0].user.login='travelintrips'],
 ['stale approval',x=>x.reviews[0].commit_id='c'.repeat(40)],
 ['bot review',x=>x.reviews[0].user.type='Bot'],
 ['unrelated reviewer',x=>x.reviews[0].author_association='NONE'],
 ['dismissed approval',x=>x.reviews.push({...x.reviews[0],id:43,state:'DISMISSED'})],
 ['changes requested',x=>x.reviews.push({...x.reviews[0],id:43,state:'CHANGES_REQUESTED'})],
 ['incomplete CI',x=>x.checks.check_runs.pop()],
 ['failed CI',x=>x.checks.check_runs[0].conclusion='failure'],
 ['pending CI',x=>x.checks.check_runs[0].status='in_progress'],
 ['foreign check',x=>x.checks.check_runs[0].app.slug='other'],
 ['wrong check SHA',x=>x.checks.check_runs[0].head_sha='c'.repeat(40)],
 ['duplicate check',x=>{x.checks.check_runs.push(x.checks.check_runs[0]);x.checks.total_count++}],
]){
 test('rejects '+name,()=>{const x=fixture();mutate(x);assert.throws(()=>inspect(x),/B00106_RECOVERY_GITHUB_/);});
}
