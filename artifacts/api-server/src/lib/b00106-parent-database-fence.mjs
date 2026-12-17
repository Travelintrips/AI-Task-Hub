// Read-only catalog attestation for the exact historical parent quarantine.
// The DB fence does not prove Windows process exclusion, consent or execution.
export const PARENT_GUARD_SOURCE_SHA='1836d3b425cb88fad8448dd40f5fc55f1da63f84d518548830c00d544ffdb06f';
export const PARENT_GUARD_SQL=`
WITH f AS (
 SELECT p.* FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('ai_task_bridge.b00106_frozen_parent_guard()')
), expected AS (
 SELECT to_regclass(rel) AS relation,'b00106_frozen_parent_'||stem||'_'||suffix AS name,typ
 FROM (VALUES ('ai_task_bridge.jobs','jobs'),('ai_task_bridge.job_events','events'),
 ('ai_task_bridge.sessions','sessions'),('public.autonomous_batch_jobs','batch'),
 ('public.autonomous_batch_dispatch_outbox','outbox')) r(rel,stem)
 CROSS JOIN (VALUES ('row',31),('truncate',34)) t(suffix,typ)
)
SELECT
 encode(sha256(convert_to(replace(f.prosrc,chr(13)||chr(10),chr(10)),'UTF8')),'hex') AS source_sha,
 NOT f.prosecdef AND f.pronargs=0 AND f.prorettype='trigger'::regtype
 AND pg_get_userbyid(f.proowner)='postgres'
 AND f.proconfig=ARRAY['search_path=pg_catalog']
 AND f.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
 AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
  WHERE a.grantee<>f.proowner AND a.privilege_type='EXECUTE') AS exact_function,
 (SELECT count(*)::int FROM pg_trigger t JOIN expected e ON e.relation=t.tgrelid AND e.name=t.tgname
  WHERE t.tgfoid=f.oid AND t.tgtype=e.typ AND t.tgenabled='A' AND NOT t.tgisinternal
  AND t.tgnargs=0 AND t.tgqual IS NULL AND t.tgconstraint=0 AND t.tgattr::text=''
  AND t.tgoldtable IS NULL AND t.tgnewtable IS NULL) AS exact_triggers,
 (SELECT count(*)::int FROM pg_trigger t WHERE t.tgfoid=f.oid OR t.tgname LIKE 'b00106_frozen_parent_%') AS all_triggers
FROM f`;
export function inspectParentDatabaseFenceResult(q){
 const r=q?.rows?.[0];
 if(q?.rowCount!==1||q.rows?.length!==1||r?.source_sha!==PARENT_GUARD_SOURCE_SHA||
  r.exact_function!==true||r.exact_triggers!==10||r.all_triggers!==10)
  throw Error('B00106_PARENT_DATABASE_FENCE_NOT_VERIFIED');
 return Object.freeze({databaseFenceVerified:true,guardSourceSha256:r.source_sha,
  triggerCount:10,oldWorkerExclusionVerified:false,grantsExecution:false});
}

export async function requireParentDatabaseFence(client){
 if(!client||typeof client.query!=='function')throw Error('B00106_PARENT_FENCE_READER_REQUIRED');
 return inspectParentDatabaseFenceResult(await client.query(PARENT_GUARD_SQL));
}
