import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validHubApprover,configuredScope,assertSingleton,verifySourceSnapshot,HOST,ORIGIN,PROJECT,GITHUB_OWNER_PREFIX} from '../src/lib/job08-isolated-contract.mjs';
const proof='d'.repeat(64),sha='a'.repeat(40),core='b'.repeat(40),id='fd68867a-42c3-4e77-acc1-88ee5a684c36',tag=GITHUB_OWNER_PREFIX+proof;
const env={NODE_ENV:'development',APP_ENV:'development',PUBLIC_APP_BASE_URL:ORIGIN,SUPABASE_URL_DEV:'https://'+PROJECT+'.supabase.co',JOB08_DEV_ENABLED:'true',JOB08_DEV_ACTIVATION_DEADLINE:new Date(Date.now()+20*60_000).toISOString(),AI_TASK_DEV_B00106_ADMIN_HOLD:'true',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:'false',JOB08_DEV_JOB_ID:id,JOB08_DEV_RELEASE_SHA:sha,JOB08_DEV_CORE_RELEASE_SHA:core,AI_DISPATCHER_ENABLED:'false',AI_DEV_SAFE_WORKERS_ENABLED:'false',AI_PRODUCTION_WORKERS_ALLOWED:'false',JOB08_DEV_GITHUB_OWNER_PROOF_SHA256:proof};
test('GitHub provenance is exact proof-bound, not impersonated Supabase UUID',()=>{
 assert.equal(validHubApprover(tag,proof),true);assert.equal(validHubApprover(tag,undefined),false);assert.equal(validHubApprover(tag,'e'.repeat(64)),false);assert.equal(validHubApprover(id,proof),false);assert.equal(validHubApprover('github-owner:1:'+proof,proof),false);
 const r={purpose:'master483-job08-v1',job_id:id,hub_task_id:196,hub_release_sha:sha,owner_approval_ref:'f'.repeat(64),approver:tag,approval_deadline:env.JOB08_DEV_ACTIVATION_DEADLINE};
 assert.equal(assertSingleton(r,sha,proof).approver,tag);assert.throws(()=>assertSingleton(r,sha));assert.throws(()=>assertSingleton(r,sha,'e'.repeat(64)));
});
test('alternate scope cannot activate PROD or generic worker',()=>{
 assert.equal(configuredScope(env,HOST,sha),true);assert.equal(configuredScope({...env,JOB08_DEV_GITHUB_OWNER_PROOF_SHA256:'invalid'},HOST,sha),false);assert.equal(configuredScope({...env,AI_DISPATCHER_ENABLED:'true'},HOST,sha),false);assert.equal(configuredScope(env,'ai-task.cstlogistic.co.id',sha),false);
});
test('registrar uses exact existing ACL gate and no Google token mint',()=>{
 const route=readFileSync(new URL('../src/routes/job08-dev-onejob.ts',import.meta.url),'utf8');
 const child=readFileSync(new URL('../../../scripts/dev/job08-github-register-executor.mjs',import.meta.url),'utf8');
 const root=readFileSync(new URL('../../../scripts/dev/job08-github-register.mjs',import.meta.url),'utf8');
 const sql=s=>s.match(/SELECT current_user=\$1 AND session_user=\$1[\s\S]+? AS allowed/)[0];
 assert.equal(sql(route),sql(child));
 assert.match(route,/JOB08_DEV_GITHUB_OWNER_PROOF_SHA256!==undefined\|\|req.query.companyId/);
 assert.match(route,/verifySourceSnapshot\(source,jobId,hubTaskId,resultId,buildSha!,coreSha\(\),process.env.JOB08_DEV_GITHUB_OWNER_PROOF_SHA256\)/);
 assert.match(root,/O_CREAT\|constants.O_EXCL\|constants.O_NOFOLLOW/);
 assert.match(root,/readJob08GithubOwnerReview\(manifest\)/);
 assert.ok(root.indexOf("createPrivate(ROOT+'/github-registration.marker'")<root.indexOf("spawnSync('docker'"));
 assert.match(child,/if\(prior!==null\)err\(\)/);
 assert.doesNotMatch(root+child,/signToken|SUPABASE_SERVICE_ROLE_KEY|AI_TASK_BRIDGE_TOKEN/);
});
