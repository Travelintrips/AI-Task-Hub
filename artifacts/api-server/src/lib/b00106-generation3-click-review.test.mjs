import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Buffer} from 'node:buffer';
import {inspectConsentBaseSnapshot,inspectClickConsent as verify, readClickConsent,requireAuthenticatedClickConsent,clickConsentStatement,canonicalClickBytes,clickConsentGitBlobSha,CLICK_KIND,CLICK_FILE,CLICK_TITLE,CLICK_BODY} from './b00106-generation3-click-review.mjs';
const now=Date.parse('2026-12-21T10:00:00Z'),head='a'.repeat(40);
const expected={deployedSha:'d'.repeat(40),consentBaseSha:'e'.repeat(40),kind:'CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3',purpose:'master483-job05-b00106',intent:'AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK',authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false,environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-06',parentJobId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',archivedJobId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',replacementJobId:'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',generation:3,priorReplacementJobId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',priorReservationReceiptId:'7699bebd-b27e-4a11-96bd-37bc9094021f',priorRefreshProofSha256:'19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a',priorDispositionEventId:'11111111-1111-4111-8111-111111111111',priorDispositionSha256:'a'.repeat(64),priorR11LedgerSha256:'b'.repeat(64),priorCandidateSha:'52390b9007385ae152372f51cb05b5a50bec763b',priorManifestSha256:'1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a',priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',priorHistoricalReceiptSha256:'d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb',candidateSha:'b'.repeat(40),mergeSha:'c'.repeat(40),manifestSha256:'1'.repeat(64),exclusionSha256:'2'.repeat(64),reviewEvidenceSha256:'3'.repeat(64),parentHistorySha256:'4'.repeat(64),archiveHistorySha256:'5'.repeat(64),predecessorAcceptanceSha256:'6'.repeat(64),deadline:'2026-12-21T13:59:00Z'};
const repo={full_name:'Travelintrips/AI-Task-Hub'},owner={id:343134351,login:'bizportal',type:'User'};
const pr={number:900,state:'open',draft:false,merged:false,base:{repo,ref:'develop',sha:expected.consentBaseSha},head:{repo,sha:head},user:{id:99,login:'other'},title:CLICK_TITLE,body:CLICK_BODY,changed_files:1};
const ancestry={status:'ahead',ahead_by:2,behind_by:0,total_commits:2,commits:[{sha:'9'.repeat(40)},{sha:expected.consentBaseSha}],base_commit:{sha:expected.deployedSha},merge_base_commit:{sha:expected.deployedSha}};
const review={id:1234,user:owner,state:'APPROVED',commit_id:head,author_association:'OWNER',body:'',submitted_at:'2026-12-21T09:59:00Z'};
const bytes=canonicalClickBytes(clickConsentStatement(expected,now)),blob=clickConsentGitBlobSha(bytes);
const lines=bytes.slice(0,-1).split('\n'),n=lines.length;
const patchFor=b=>{const ls=b.slice(0,-1).split('\n');return '@@ -0,0 +1,'+ls.length+' @@\n'+ls.map(x=>'+'+x).join('\n')};
const files=[{filename:CLICK_FILE,status:'added',sha:blob,additions:n,deletions:0,changes:n,patch:patchFor(bytes)}];
const f=(patch={})=>verify({expected,prNumber:900,approvalHead:head,pr,reviews:[review],ancestry,files,now,...patch});

test('G3 accepts exact canonical separate four-hour consent artifact as structural only',()=>{
 const p=f();assert.equal(p.kind,CLICK_KIND);assert.equal(p.statement.generation,3);
 assert.equal(p.statement.priorDispositionEventId,expected.priorDispositionEventId);
 for(const k of ['githubReadAuthenticated','historicalOtpRenewed','grantsReservation','grantsClaim','grantsExecution','grantsResult','grantsAck'])assert.equal(p[k],false);
});
test('G3 cannot reuse R11 consent, identity, ledger, or disposition',()=>{
 assert.throws(()=>f({prNumber:549,pr:{...pr,number:549}}),/PR_BINDING/);
 for(const patch of [{generation:2},{replacementJobId:expected.priorReplacementJobId},{archivedJobId:'279452c5-0ba9-4ddc-8666-b4bd6aa58819'},{priorRefreshProofSha256:'f'.repeat(64)},{priorReservationReceiptId:'11111111-1111-4111-8111-111111111111'},{priorDispositionEventId:expected.priorReservationReceiptId},{priorR11LedgerSha256:'bad'},{priorDispositionSha256:'bad'},{globalWorkers:true},{productionChanges:true},{kind:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2'}])
 assert.throws(()=>f({expected:{...expected,...patch}}));
});
test('G3 fails wrong artifact, review HEAD, near-expiry, excessive deadline and objections',()=>{
 for(const patch of [{files:[{...files[0],filename:'docs/ops/b00106-replacement-click-consent-v2.json'}]},{files:[{...files[0],patch:undefined}]},{reviews:[{...review,commit_id:'b'.repeat(40)}]},{reviews:[{...review,submitted_at:'2026-12-21T09:58:59Z'}]},{expected:{...expected,deadline:'2026-12-21T14:00:01Z'}},{expected:{...expected,deadline:'2026-12-21T10:00:30Z'}},{reviews:[review,{...review,id:1235,state:'CHANGES_REQUESTED',submitted_at:'2026-12-21T09:59:30Z'}]}])assert.throws(()=>f(patch));
});
test('G3 authenticated reader default off; forged structural review never admitted',async()=>{
 await assert.rejects(readClickConsent({expected,prNumber:900,approvalHead:head}),/DISABLED/);
 const flags=['APP_ENV','NODE_ENV','B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED','B00106_REPLACEMENT_CLICK_REVIEW_ENABLED','B00106_GENERATION3_RUNTIME_ENABLED'];
 const before=Object.fromEntries(flags.map(k=>[k,process.env[k]]));
 try{process.env.APP_ENV=process.env.NODE_ENV='development';for(const k of flags.slice(2))process.env[k]='true';
 assert.throws(()=>requireAuthenticatedClickConsent({...f(),githubReadAuthenticated:true}),/AUTHENTICATED_REVIEW_REQUIRED/);
 }finally{for(const k of flags)if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k];}
});

test('G3 consumed repair distinguishes historical PR snapshot from independently authenticated develop tip',()=>{
 const historical='1'.repeat(40),forward='2'.repeat(40),other='3'.repeat(40),middle='4'.repeat(40);
 assert.equal(inspectConsentBaseSnapshot(historical,forward,forward,historical),historical);
 assert.equal(inspectConsentBaseSnapshot(historical,forward,forward,forward),forward);
 assert.equal(inspectConsentBaseSnapshot(historical,forward,forward,middle,middle,middle),middle);
 assert.throws(()=>inspectConsentBaseSnapshot(historical,forward,forward,other,other,middle),/PR_CHANGED/);
 assert.throws(()=>inspectConsentBaseSnapshot(historical,forward,other,historical),/REPAIR_BRANCH_CHANGED/);
 assert.throws(()=>inspectConsentBaseSnapshot(historical,forward,forward,other),/PR_CHANGED/);
 assert.throws(()=>inspectConsentBaseSnapshot(historical,forward,forward,historical,forward),/PR_CHANGED/);
 assert.throws(()=>inspectConsentBaseSnapshot(historical,null,null,forward),/PR_CHANGED/);
 assert.equal(inspectConsentBaseSnapshot(historical,null,null,historical),historical);
});
