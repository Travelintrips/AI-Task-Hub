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

import {evidenceHash} from './b00106-openai-solution.mjs';
test('archival code approval alone identifies the missing evidence without requesting another code review',()=>{
 const x=archival();
 x.reviews.pop();
 assert.throws(()=>inspect(x),/GITHUB_ARCHIVAL_EVIDENCE_REVIEW_REQUIRED/);
 x.reviews=[];
 assert.throws(()=>inspect(x),/GITHUB_DISTINCT_EXACT_APPROVAL_REQUIRED/);
});
function archival(){
 const x=fixture();
 x.pr.number=x.prNumber=447;
 // Synthetic selector input only. Not a valid evidence attestation.
 const stub={kind:'CST_B00106_ARCHIVAL_EVIDENCE_REVIEW_V1',testOnly:true};
 x.reviewStatementSha256=evidenceHash(stub);
 x.reviews.push({...x.reviews[0],id:52,user:{login:'alternate-human',type:'User'},
  body:JSON.stringify(stub,null,2)});
 return x;
}
test('archival selection follows the pinned body across reviewers and ordering',()=>{
 const x=archival();
 assert.equal(inspect(x).reviewer,'alternate-human');
 x.reviews.reverse();
 assert.equal(inspect(x).reviewId,'52');
 x.reviews[0].user.login='different-human';
 assert.equal(inspect(x).reviewer,'different-human');
});
for(const [label,change] of [
 ['missing digest',x=>delete x.reviewStatementSha256],
 ['wrong digest',x=>x.reviewStatementSha256='0'.repeat(64)],
 ['empty',x=>x.reviews[1].body=''],
 ['malformed',x=>x.reviews[1].body='{'],
 ['oversized',x=>x.reviews[1].body+=' '.repeat(8193)],
 ['author',x=>x.reviews[1].user.login=x.pr.user.login],
 ['bot',x=>x.reviews[1].user.type='Bot'],
 ['wrong commit',x=>x.reviews[1].commit_id='d'.repeat(40)],
 ['other reviewer veto',x=>x.reviews[0].state='CHANGES_REQUESTED'],
 ['superseded',x=>x.reviews.push({...x.reviews[1],id:53,body:''})],
 ['dismissed',x=>x.reviews.push({...x.reviews[1],id:53,state:'DISMISSED'})],
 ['failed CI',x=>x.checks.check_runs[0].conclusion='failure']
])test('archival selection rejects '+label,()=>{
 const x=archival();change(x);assert.throws(()=>inspect(x),/B00106_RECOVERY_GITHUB_/);
});

test('automated window requires distinct technical approval, exact commit and CI',()=>{
 const x=archival();
 x.reviews.pop();
 delete x.reviewStatementSha256;
 x.reviewWindowSha256='c'.repeat(64);
 assert.equal(inspect(x).reviewId,'42');
 for(const change of [
  y=>y.reviewWindowSha256='bad',y=>y.reviewStatementSha256='d'.repeat(64),
  y=>y.reviews[0].user.login=y.pr.user.login,y=>y.reviews[0].commit_id='b'.repeat(40),
  y=>y.checks.check_runs[0].conclusion='failure',y=>y.pr.merged=false,
  y=>y.reviews[0].state='DISMISSED',y=>y.reviews[0].author_association='NONE'
 ]){
  const y=structuredClone(x);change(y);
  assert.throws(()=>inspect(y),/B00106_RECOVERY_GITHUB_/);
 }
});

 test('PR 464 needs its own exact V2 window review and CI',()=>{
 const x=fixture();x.prNumber=x.pr.number=464;
 assert.throws(()=>inspect(x),/ARCHIVAL_WINDOW_INVALID/);
 x.reviewWindowSha256='c'.repeat(64);assert.equal(inspect(x).reviewId,'42');
 x.prNumber=x.pr.number=465;assert.throws(()=>inspect(x),/ARCHIVAL_WINDOW_INVALID/);
});
