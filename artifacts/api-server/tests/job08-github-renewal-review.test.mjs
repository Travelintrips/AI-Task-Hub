import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectJob08GithubRenewalReview as verify} from '../src/lib/job08-github-renewal-review.mjs';
const now=Date.parse('2026-12-21T10:00:00Z'),head='a'.repeat(40);
const expected={kind:'CST_DEV_JOB08_GITHUB_RENEWAL_CONSENT_V1',purpose:'master483-job08-v1',intent:'RENEW_EXPIRED_JOB08_DEV_196_NO_MODEL',jobId:'a8faaa0d-a9ec-4425-b9eb-b222f2984061',coreReleaseSha:'b'.repeat(40),hubReleaseSha:'c'.repeat(40),deadline:'2026-12-21T10:20:00Z',hubTaskId:196,priorProofSha256:'aee1cbdd511834e48e47b508b146d3c29996e3cb4afccc0b8ef69a479e491a3e'};
const repo={full_name:'Travelintrips/AI-Task-Hub'},owner={id:343134351,login:'bizportal',type:'User'};
const pr={number:900,state:'open',draft:false,merged:false,base:{repo,ref:'develop'},head:{repo,sha:head},user:{id:99,login:'other'}};
const review={id:1234,user:owner,state:'APPROVED',commit_id:head,author_association:'OWNER',body:JSON.stringify(expected),submitted_at:'2026-12-21T09:59:00Z'};
const f=(patch={})=>verify({expected,prNumber:900,approvalHead:head,pr,reviews:[review],now,...patch});
test('renewal proof binds exact existing job, task and prior proof; evidence only',()=>{const p=f();assert.match(p.proofSha256,/^[a-f0-9]{64}$/);assert.equal(p.statement.hubTaskId,196);assert.equal(p.statement.priorProofSha256,expected.priorProofSha256);assert.equal(p.coreAdmissionRequired,true);assert.equal(p.hubRegistrationPermitted,false);assert.equal(p.genericDispatchPermitted,false);assert.equal(p.modelRequestsPermitted,false);});
test('renewal rejects old registration consent, different job, task or prior proof',()=>{for(const patch of [{intent:'REGISTER_EXACTLY_ONE_JOB08_DEV_NO_MODEL'},{kind:'CST_DEV_JOB08_GITHUB_OWNER_CONSENT_V1'},{hubTaskId:197},{jobId:'abbe9d76-f120-4e07-8668-abe5f54162ff'},{priorProofSha256:'0'.repeat(64)}]) {const x={...expected,...patch};assert.throws(()=>f({expected:x,reviews:[{...review,body:JSON.stringify(x)}]}));assert.throws(()=>f({reviews:[{...review,body:JSON.stringify(x)}]}));}});
test('renewal is fresh, exact head, distinct Owner approval; no blank review or comment',()=>{for(const patch of [{body:''},{state:'COMMENTED'},{submitted_at:'2026-12-21T09:49:59Z'},{commit_id:'d'.repeat(40)},{user:{...owner,id:99}}])assert.throws(()=>f({reviews:[{...review,...patch}]}));assert.throws(()=>f({pr:{...pr,user:owner}}));});
test('renewal change request, merged consent, or expiry fails closed',()=>{assert.throws(()=>f({reviews:[review,{...review,id:1235,state:'CHANGES_REQUESTED',submitted_at:'2026-12-21T09:59:30Z'}]}));assert.throws(()=>f({pr:{...pr,state:'closed',merged:true}}));assert.throws(()=>f({now:Date.parse('2026-12-21T10:19:30Z')}));});

test('renewal uses a different custody marker and preserves prior evidence',async()=>{
 const {readFileSync}=await import('node:fs');
 const read=p=>readFileSync(new URL('../../../scripts/dev/'+p,import.meta.url),'utf8');
 const root=read('job08-github-renew-196.mjs'), child=read('job08-github-register-executor.mjs'), sql=read('job08-renew-expired-196-DEV-only.sql');
 assert.match(root,/github-registration-result\.json/);
 assert.match(root,/!existsSync\(ROOT\+'\/one-launch\.marker'\)/);
 assert.ok(root.indexOf("createPrivate(ROOT+'/github-renewal-196.marker'")<root.indexOf("spawnSync('docker'"));
 assert.doesNotMatch(root,/createPrivate\(ROOT\+'\/github-registration/);
 assert.match(child,/if\(!renewal\)\{if\(prior!==null\)err\(\);\}/);
 assert.match(child,/renew_expired_196\(\$1::uuid,\$2::text,\$3::text,\$4::text,\$5::timestamptz\)/);
 for(const table of ['source_task','source_command','source_event','hub_ack'])assert.ok(sql.includes('EXISTS(SELECT 1 FROM job08_dev.'+table+' WHERE job_id=p_job_id)'));
 assert.match(sql,/7637214177080662943/);
 assert.doesNotMatch(sql,/INSERT INTO public\.ai_tasks|DELETE FROM job08_dev\.reservation/);
});
