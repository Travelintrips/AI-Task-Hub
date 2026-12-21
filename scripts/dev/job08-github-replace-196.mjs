// Root-only custodian, one exact DEV registration. No model/worker/ACK.
import {readFileSync,lstatSync,existsSync,openSync,writeFileSync,fsyncSync,closeSync,constants} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readJob08GithubReplacementReview} from '../../artifacts/api-server/src/lib/job08-github-replacement-review.mjs';
const ROOT='/etc/job08-dev-supervisor',SRC='/root/apps/ai-task/development',HUB='ai-task-development',CORE='core-ai-dev';
const SHA=/^[a-f0-9]{40}$/,HEX=/^[a-f0-9]{64}$/;
const need=(v)=>{if(!v)throw Error('JOB08_GITHUB_CUSTODY_HOLD');};
const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','ignore']}).trim();
function privateRead(path,max=16384,mode=0o400){
 const s=lstatSync(path);need(s.isFile()&&s.uid===0&&s.gid===0&&s.nlink===1&&(s.mode&0o777)===mode&&s.size>0&&s.size<=max);
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{return readFileSync(fd,'utf8')}finally{closeSync(fd)}
}
function createPrivate(path,data){
 const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o400);
 try{writeFileSync(fd,data);fsyncSync(fd)}finally{closeSync(fd)}
}
function profile(name,keys){
 const js='const keys=JSON.parse(process.argv[1]);console.log(JSON.stringify(Object.fromEntries(keys.map(k=>[k,process.env[k]??null]))))';
 return JSON.parse(run('docker',['exec',name,'node','-e',js,JSON.stringify(keys)]));
}
function exactProfile(name,expected){const actual=profile(name,Object.keys(expected));need(Object.keys(expected).every(k=>actual[k]===expected[k]));}
function source(path,sha){
 const p=SRC+'/'+path;
 const text=readFileSync(p,'utf8');need(run('git',['-C',SRC,'show',sha+':'+path])===text.trimEnd());return text;
}
async function main(){
 need(process.geteuid?.()===0&&process.argv.length===2&&process.env.APP_ENV==='development'&&process.env.NODE_ENV==='development');
 const root=lstatSync(ROOT);need(root.isDirectory()&&root.uid===0&&(root.mode&0o777)===0o700);
 const manifest=JSON.parse(privateRead(ROOT+'/github-replacement-consent.json'));
 need(Object.keys(manifest).sort().join(',')==='approvalHead,expected,prNumber');
 const expected=manifest.expected;
 need(SHA.test(expected?.hubReleaseSha??'')&&SHA.test(expected?.coreReleaseSha??''));
 const hubSha=expected.hubReleaseSha,coreSha=expected.coreReleaseSha;
 need(fileURLToPath(import.meta.url)===SRC+'/scripts/dev/job08-github-replace-196.mjs');
 need(run('git',['-C',SRC,'rev-parse','HEAD'])===hubSha);
 for(const path of ['scripts/dev/job08-github-replace-196.mjs','scripts/dev/job08-github-register-executor.mjs','artifacts/api-server/src/lib/job08-github-replacement-review.mjs','artifacts/api-server/src/lib/job08-isolated-contract.mjs'])source(path,hubSha);
 const hub=JSON.parse(run('docker',['inspect','--type','container',HUB]))[0],core=JSON.parse(run('docker',['inspect','--type','container',CORE]))[0];
 need(hub.State.Health.Status==='healthy'&&core.State.Health.Status==='healthy'&&hub.Config.Image==='ai-task-hub:dev-hold-'+hubSha.slice(0,12)&&core.Config.Labels['cst.dev.commit']===coreSha);
 const common={APP_ENV:'development',NODE_ENV:'development',AI_DISPATCHER_ENABLED:'false',AI_DEV_SAFE_WORKERS_ENABLED:'false',AI_PRODUCTION_WORKERS_ALLOWED:'false'};
 const proof=await readJob08GithubReplacementReview(manifest);
 need(HEX.test(proof.proofSha256)&&proof.coreAdmissionRequired===true&&proof.hubRegistrationPermitted===false);
 const activation=JSON.parse(privateRead('/etc/ai-task/dev-independent-release/release-'+hubSha+'/release.json',16384,0o600));
 need(activation.mergeSha===hubSha&&activation.environment==='CST-DEV'&&['grantsClaim','grantsExecution','grantsAck'].every(k=>activation[k]===false));
 const scope=activation.job08Activation;
 need(scope?.jobId===expected.jobId&&scope.coreReleaseSha===coreSha&&scope.deadline===expected.deadline&&scope.githubOwnerProofSha256===proof.proofSha256);
 exactProfile(CORE,{...common,B00106_REVIEWER_ISSUANCE_ENABLED:'false',JOB08_CORE_ADMISSION_ENABLED:'true',JOB08_CORE_EXPECTED_JOB_ID:scope.jobId,JOB08_CORE_REVIEWED_SHA:coreSha,JOB08_CORE_ACTIVATION_DEADLINE:scope.deadline});
 exactProfile(HUB,{...common,AI_TASK_DEV_B00106_ADMIN_HOLD:'true',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:'false',JOB08_DEV_ENABLED:'true',JOB08_DEV_JOB_ID:scope.jobId,JOB08_DEV_RELEASE_SHA:hubSha,JOB08_DEV_CORE_RELEASE_SHA:coreSha,JOB08_DEV_ACTIVATION_DEADLINE:scope.deadline,JOB08_DEV_GITHUB_OWNER_PROOF_SHA256:proof.proofSha256});
 need(Date.parse(scope.deadline)-Date.now()>120000);
 const prior=JSON.parse(privateRead(ROOT+'/github-renewal-196-result.json'));
 const priorProof=JSON.parse(privateRead(ROOT+'/github-renewal-196-proof.json'));
 need(scope.jobId==='433b9984-04c3-4adc-8f0f-80c058b11153'&&prior.jobId==='a8faaa0d-a9ec-4425-b9eb-b222f2984061'&&expected.priorJobId===prior.jobId&&prior.hubTaskId===196&&prior.sourceState==='RESERVED'&&prior.proofSha256===expected.priorProofSha256&&priorProof.proofSha256===expected.priorProofSha256&&Date.parse(prior.approvalDeadline)<=Date.now());
 need(!existsSync(ROOT+'/one-launch.marker')&&existsSync(ROOT+'/github-registration.marker')&&existsSync(ROOT+'/github-renewal-196.marker')&&!existsSync(ROOT+'/github-replacement-196.marker')&&expected.intent==='REPLACE_EXPIRED_JOB08_DEV_196_NO_MODEL'&&expected.priorHubTaskId===196);
 const ref=randomBytes(32).toString('hex');
 // O_EXCL marker first. An uncertain or interrupted SQL mutation requires
 // ledger reconciliation. Never automatically retry the registrar.
 createPrivate(ROOT+'/github-replacement-196.marker',JSON.stringify({jobId:scope.jobId,proofSha256:proof.proofSha256,at:new Date().toISOString()})+'\n');
 createPrivate(ROOT+'/github-replacement-196-ref',ref+'\n');
 createPrivate(ROOT+'/github-replacement-196-proof.json',JSON.stringify(proof)+'\n');
 const input={contractSource:source('artifacts/api-server/src/lib/job08-isolated-contract.mjs',hubSha),proofSha256:proof.proofSha256,jobId:scope.jobId,coreSha,hubSha,activationDeadline:scope.deadline,reference:ref,mode:'REPLACE_196'};
 const out=spawnSync('docker',['exec','-i',HUB,'node','--input-type=module','-e',source('scripts/dev/job08-github-register-executor.mjs',hubSha)],{input:JSON.stringify(input),encoding:'utf8',timeout:30000,maxBuffer:8192,stdio:['pipe','pipe','pipe']});
 need(out.status===0&&!out.error);const r=JSON.parse(out.stdout);
 need(r.jobId===scope.jobId&&Number.isSafeInteger(r.hubTaskId)&&r.hubTaskId>196&&r.sourceState==='RESERVED'&&r.proofSha256===proof.proofSha256);
 createPrivate(ROOT+'/github-replacement-196-result.json',JSON.stringify(r)+'\n');
 console.log(JSON.stringify(r));
 console.log('JOB08_GITHUB_REPLACED_196_AWAIT_FRESH_CORE_OWNER_NO_LAUNCH');
}
main().catch(()=>{console.error('JOB08_GITHUB_REGISTER_HOLD_RECONCILE_NO_RETRY');process.exitCode=1});
