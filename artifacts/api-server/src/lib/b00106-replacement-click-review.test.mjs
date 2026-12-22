import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Buffer} from 'node:buffer';
import {inspectClickConsent as verify, readClickConsent,requireAuthenticatedClickConsent,clickConsentStatement,canonicalClickBytes,clickConsentGitBlobSha,CLICK_KIND,CLICK_FILE,CLICK_TITLE,CLICK_BODY} from './b00106-replacement-click-review.mjs';
const now=Date.parse('2026-12-21T10:00:00Z'),head='a'.repeat(40);
const expected={deployedSha:'d'.repeat(40),consentBaseSha:'e'.repeat(40),kind:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',purpose:'master483-job05-b00106',intent:'AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK',authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false,environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-06',parentJobId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',archivedJobId:'279452c5-0ba9-4ddc-8666-b4bd6aa58819',replacementJobId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',priorCandidateSha:'52390b9007385ae152372f51cb05b5a50bec763b',priorManifestSha256:'1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a',priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',priorHistoricalReceiptSha256:'d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb',candidateSha:'b'.repeat(40),mergeSha:'c'.repeat(40),manifestSha256:'1'.repeat(64),exclusionSha256:'2'.repeat(64),reviewEvidenceSha256:'3'.repeat(64),parentHistorySha256:'4'.repeat(64),archiveHistorySha256:'5'.repeat(64),predecessorAcceptanceSha256:'6'.repeat(64),deadline:'2026-12-21T13:59:00Z'};
const repo={full_name:'Travelintrips/AI-Task-Hub'},owner={id:343134351,login:'bizportal',type:'User'};
const pr={number:900,state:'open',draft:false,merged:false,base:{repo,ref:'develop',sha:expected.consentBaseSha},head:{repo,sha:head},user:{id:99,login:'other'},title:CLICK_TITLE,body:CLICK_BODY,changed_files:1};
const ancestry={status:'ahead',ahead_by:2,behind_by:0,total_commits:2,commits:[{sha:'9'.repeat(40)},{sha:expected.consentBaseSha}],base_commit:{sha:expected.deployedSha},merge_base_commit:{sha:expected.deployedSha}};
const review={id:1234,user:owner,state:'APPROVED',commit_id:head,author_association:'OWNER',body:'',submitted_at:'2026-12-21T09:59:00Z'};
const bytes=canonicalClickBytes(clickConsentStatement(expected,now)),blob=clickConsentGitBlobSha(bytes);
const lines=bytes.slice(0,-1).split('\n'),n=lines.length;
const patchFor=b=>{const ls=b.slice(0,-1).split('\n');return '@@ -0,0 +1,'+ls.length+' @@\n'+ls.map(x=>'+'+x).join('\n')};
const files=[{filename:CLICK_FILE,status:'added',sha:blob,additions:n,deletions:0,changes:n,patch:patchFor(bytes)}];
const f=(patch={})=>verify({expected,prNumber:900,approvalHead:head,pr,reviews:[review],ancestry,files,now,...patch});
test('exact single consent artifact and Owner approve is source-only over 3h',()=>{
 const p=f();assert.equal(p.kind,CLICK_KIND);assert.equal(p.consentBlobSha,blob);assert.match(p.consentSha256,/^[a-f0-9]{64}$/);
 for(const k of ['githubReadAuthenticated','historicalOtpRenewed','grantsReservation','grantsClaim','grantsExecution','grantsAck'])assert.equal(p[k],false);
 assert.equal(p.sourceOnly,true);assert.equal(p.requiresAtomicOneShotConsumption,true);assert.equal(p.requiresIndependentLedgerReadback,true);
});
test('V2 expires beyond four hours, too near expiration, or old domain',()=>{
 for(const x of [{deadline:'2026-12-21T14:00:01Z'},{deadline:'2026-12-21T10:01:59Z'},{kind:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1'}])
 assert.throws(()=>f({expected:{...expected,...x}}));
 assert.throws(()=>f({reviews:[{...review,submitted_at:'2026-12-21T09:58:59Z'}]}),/STALE/);
});
test('reject noncanonical, duplicate JSON or tampered artifact and wrong blob',()=>{
 for(const x of [bytes.trim(),bytes.replace('{','{"environment":"PROD",'),bytes.replace('CST-DEV','PROD')]){
  assert.throws(()=>f({files:[{...files[0],patch:patchFor(x)}]}),/CANONICAL/);
 }
 assert.throws(()=>f({files:[{...files[0],sha:'f'.repeat(40)}]}));
 assert.throws(()=>f({files:[{...files[0],patch:undefined}]}));
});
test('reject extra file, wrong path, modified rather than added, or ordinary code PR',()=>{
 for(const x of [[...files,{...files[0],filename:'source.mjs'}],[{...files[0],filename:'other'}],[{...files[0],status:'modified'}]])
 assert.throws(()=>f({files:x}));
 for(const x of [{title:'normal code review'},{body:''},{changed_files:2},{draft:true},{merged:true},{user:owner},{head:{...pr.head,sha:'b'.repeat(40)}},{base:{...pr.base,sha:'f'.repeat(40)}}])
 assert.throws(()=>f({pr:{...pr,...x}}));
});
test('reject non-Owner, wrong commit, stale, objection, dismissal, future review',()=>{
 for(const x of [{user:{...owner,id:99}},{commit_id:'d'.repeat(40)},{state:'DISMISSED'},{submitted_at:'2026-12-21T05:59:59Z'},{submitted_at:'2026-12-21T10:00:01Z'}])
 assert.throws(()=>f({reviews:[{...review,...x}]}));
 assert.throws(()=>f({reviews:[review,{...review,id:1235,state:'CHANGES_REQUESTED',submitted_at:'2026-12-21T09:59:30Z'}]}));
 assert.throws(()=>f({ancestry:{...ancestry,status:'diverged'}}));
});
test('read-only fetch defaults OFF before network',async()=>{await assert.rejects(readClickConsent({expected,prNumber:900,approvalHead:head}),/DISABLED/);});

test('new V2 runtime guard rejects forged, cloned and pure-inspection proofs even when switches enabled',()=>{
 const flags=['APP_ENV','NODE_ENV','B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED','B00106_REPLACEMENT_CLICK_REVIEW_ENABLED'];
 const before=Object.fromEntries(flags.map(k=>[k,process.env[k]]));
 try{
  process.env.APP_ENV=process.env.NODE_ENV='development';
  process.env.B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED=process.env.B00106_REPLACEMENT_CLICK_REVIEW_ENABLED='true';
  const proof=f();
  for(const fake of [undefined,{},proof,{...proof,githubReadAuthenticated:true},JSON.parse(JSON.stringify({...proof,githubReadAuthenticated:true}))])
   assert.throws(()=>requireAuthenticatedClickConsent(fake),/AUTHENTICATED_REVIEW_REQUIRED/);
 }finally{
  for(const k of flags)if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k];
 }
});
