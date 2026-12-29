// Executed only by the reviewed root registrar in the exact live Hub DEV container.
// Stdin contains a bounded verified proof + reference. No HTTP route or generic auth.
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const err=()=>{throw Error('JOB08_GITHUB_REGISTER_HOLD')};
const input=JSON.parse(readFileSync(0,'utf8'));
const keys=['contractSource','proofSha256','jobId','coreSha','hubSha','activationDeadline','reference'];
const renewal=input?.mode==='RENEW_196', replacement=input?.mode==='REPLACE_196';
if(renewal||replacement)keys.push('mode');
if(!input||Object.keys(input).sort().join(',')!==keys.sort().join(','))err();
const m=await import('data:text/javascript;base64,'+Buffer.from(input.contractSource).toString('base64'));
const {configuredScope,dedicatedDbConfig,assertSingleton,HEX64,GITHUB_OWNER_PREFIX}=m;
const e=process.env,build=readFileSync('/app/artifacts/api-server/dist/build-sha','utf8').trim();
if(!configuredScope(e,m.HOST,build)||build!==input.hubSha||e.JOB08_DEV_CORE_RELEASE_SHA!==input.coreSha||
 e.JOB08_DEV_JOB_ID!==input.jobId||e.JOB08_DEV_ACTIVATION_DEADLINE!==input.activationDeadline||
 !HEX64.test(input.proofSha256)||e.JOB08_DEV_GITHUB_OWNER_PROOF_SHA256!==input.proofSha256||!HEX64.test(input.reference))err();
const cfg=dedicatedDbConfig(e,'hub');if(!cfg)err();
const {Client}=createRequire('/app/artifacts/api-server/package.json')('pg');
const client=new Client(cfg);
try{
 await client.connect();
 const legacyAcl=`SELECT current_user=$1 AND session_user=$1
      AND pg_catalog.pg_has_role(current_user,$2,'USAGE') AND NOT pg_catalog.pg_has_role(current_user,$3,'MEMBER')
      AND NOT pg_catalog.pg_has_role(current_user,'job08_dev_worker','MEMBER')
      AND NOT pg_catalog.pg_has_role(current_user,'aicore_dev_runtime','MEMBER')
      AND NOT pg_catalog.pg_has_role(current_user,'pg_write_all_data','MEMBER')
      AND NOT pg_catalog.pg_has_role(current_user,'pg_read_all_data','MEMBER')
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
      AND NOT pg_catalog.has_table_privilege(current_user,'public.ai_tasks','INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT pg_catalog.has_table_privilege(current_user,'public.ai_execution_jobs','INSERT,UPDATE,DELETE,TRUNCATE')
      -- The dedicated login intentionally has no USAGE on ai_task_bridge. Resolve the
      -- exact catalog relation OID, require it to exist, and check its ACL without granting USAGE.
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='ai_task_bridge' AND c.relname='jobs' AND c.relkind IN ('r','p')
        AND NOT pg_catalog.has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))
      AND NOT pg_catalog.has_table_privilege(current_user,'job08_dev.reservation','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT pg_catalog.has_table_privilege(current_user,'job08_dev.source_command','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT pg_catalog.has_table_privilege(current_user,'job08_dev.hub_ack','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.register(uuid,text,text,text,timestamp with time zone)','EXECUTE')=$4::boolean)
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.read_singleton()','EXECUTE')=$4::boolean)
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.source_snapshot(uuid)','EXECUTE')=(NOT $4::boolean))
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.ack(uuid,bigint,uuid,text)','EXECUTE')=(NOT $4::boolean))
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.read_receipt(uuid)','EXECUTE')=(NOT $4::boolean)) AS allowed`;
 const condition="(pg_catalog.has_function_privilege(current_user,'job08_dev.register(uuid,text,text,text,timestamp with time zone)','EXECUTE')=$4::boolean)";
 const aclSql=replacement?legacyAcl.replace(condition,condition.replace('=$4::boolean','=(NOT $4::boolean)')):legacyAcl;
 if(replacement&&aclSql===legacyAcl)err();
 const r=await client.query(aclSql,['job08_dev_hub_login','job08_dev_hub','job08_dev_receiver',true]);
 if(r.rows.length!==1||r.rows[0].allowed!==true)err();
 const prior=(await client.query("SELECT job08_dev.read_singleton() AS receipt")).rows[0]?.receipt;
 if(!replacement){if(!renewal){if(prior!==null)err();}} // original registration remains singleton-only
 if(renewal){
  if(input.jobId!=='a8faaa0d-a9ec-4425-b9eb-b222f2984061'||!prior||prior.job_id!==input.jobId||Number(prior.hub_task_id)!==196||
    prior.source_state!=='RESERVED'||prior.hub_approver!=='github-owner:343134351:aee1cbdd511834e48e47b508b146d3c29996e3cb4afccc0b8ef69a479e491a3e'||
    prior.hub_release_sha!=='80d664d09f103aa241cd68e6f447616d2b764abd'||!Number.isFinite(Date.parse(prior.approval_deadline))||Date.parse(prior.approval_deadline)>Date.now())err();
  const acl=(await client.query("SELECT pg_catalog.has_function_privilege(current_user,'job08_dev.renew_expired_196(uuid,text,text,text,timestamptz)','EXECUTE') AND NOT pg_catalog.has_table_privilege(current_user,'job08_dev.renewal_audit','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS allowed")).rows;
  if(acl.length!==1||acl[0].allowed!==true)err();
 }
 if(replacement){
 if(!prior||input.jobId!=='433b9984-04c3-4adc-8f0f-80c058b11153'||prior.job_id!=='a8faaa0d-a9ec-4425-b9eb-b222f2984061'||Number(prior.hub_task_id)!==196||
 prior.source_state!=='RESERVED'||prior.hub_approver!=='github-owner:343134351:699da4674c07d8bbe26f76f293f70a7f45cb2c0523a2bc5cbb2146c0e0cc18e9'||
 prior.hub_release_sha!=='584a0491d5f0785dd4dd214c95a29400e2533686'||!Number.isFinite(Date.parse(prior.approval_deadline))||Date.parse(prior.approval_deadline)>Date.now())err();
 const acl=(await client.query("SELECT pg_catalog.has_function_privilege(current_user,'job08_dev.register_replacement_196(uuid,text,text,text,timestamptz)','EXECUTE') AND NOT pg_catalog.has_table_privilege(current_user,'job08_dev.renewal_audit','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AND NOT pg_catalog.has_function_privilege(current_user,'job08_dev.renew_expired_196(uuid,text,text,text,timestamptz)','EXECUTE') AS allowed")).rows;
 if(acl.length!==1||acl[0].allowed!==true)err();
 }
 const remaining=Date.parse(input.activationDeadline)-Date.now();
 if(remaining<=120000||remaining>30*60_000)err();
 const deadline=new Date(Math.min(Date.now()+(replacement?14.5:10)*60_000,Date.parse(input.activationDeadline))).toISOString();
 const approver=GITHUB_OWNER_PREFIX+input.proofSha256;
 const result=await client.query(replacement?"SELECT job08_dev.register_replacement_196($1::uuid,$2::text,$3::text,$4::text,$5::timestamptz) AS registration":renewal?"SELECT job08_dev.renew_expired_196($1::uuid,$2::text,$3::text,$4::text,$5::timestamptz) AS registration":"SELECT job08_dev.register($1::uuid,$2::text,$3::text,$4::text,$5::timestamptz) AS registration",[input.jobId,input.reference,approver,build,deadline]);
 const persisted=assertSingleton((await client.query("SELECT job08_dev.read_singleton() AS receipt")).rows[0]?.receipt,build,input.proofSha256);
 if(!result.rows[0]?.registration||persisted.job_id!==input.jobId||persisted.owner_approval_ref!==input.reference||
 persisted.hub_approver!==approver||persisted.approver!==approver||persisted.source_state!=='RESERVED'||
 result.rows[0].registration.job_id!==input.jobId||(renewal&&Number(persisted.hub_task_id)!==196)||(replacement&&Number(persisted.hub_task_id)<=196))err();
 console.log(JSON.stringify({jobId:persisted.job_id,hubTaskId:Number(persisted.hub_task_id),approvalDeadline:persisted.approval_deadline,sourceState:persisted.source_state,proofSha256:input.proofSha256}));
}catch{console.error('JOB08_GITHUB_REGISTER_HOLD_RECONCILE_NO_RETRY');process.exitCode=1;}
finally{await client.end().catch(()=>{});}
