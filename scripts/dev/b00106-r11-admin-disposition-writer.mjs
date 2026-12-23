// Fixed R11 compare-and-append kernel. Source-only: no DB connection, CLI,
// route, or authority. Reviewed administrative admission must authenticate
// custody and Owner review, hold locks and revalidate predecessor/fence.
// Parameters 1..5 digests, 6 scope, 7/8 prior receipts, 9/10 custody/review,
// 11 disposition receipt, 12 fixture marker, 13/14 parent/archive row hashes.
export const R11_ADMIN_LOCK_SQL='LOCK TABLE ai_task_bridge.jobs, ai_task_bridge.job_events, ai_task_bridge.sessions, ai_task_bridge.b00106_replacement_refresh_consumption, public.autonomous_batches, public.autonomous_batch_jobs, public.autonomous_batch_dispatch_outbox IN SHARE ROW EXCLUSIVE MODE NOWAIT';
export const R11_ADMIN_COMPARE_APPEND_SQL=`
WITH eligible AS MATERIALIZED (
 SELECT j.id FROM ai_task_bridge.jobs j
 JOIN ai_task_bridge.job_events r ON r.id=$7::uuid AND r.job_id=j.id
 JOIN ai_task_bridge.job_events c ON c.id=$8::uuid AND c.job_id=j.id
 JOIN ai_task_bridge.b00106_replacement_refresh_consumption l ON l.replacement_id=j.id AND l.receipt_id=r.id
 JOIN ai_task_bridge.jobs p ON p.id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'
 JOIN ai_task_bridge.jobs a ON a.id='279452c5-0ba9-4ddc-8666-b4bd6aa58819'
 WHERE j.id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' AND j.source='OPENCLAW' AND j.idempotency_key='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND j.external_id='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'
 AND j.status='RUNNING' AND j.owner='gpt02-dev' AND j.lease_token IS NOT NULL
 AND j.lease_until < clock_timestamp() AND j.result_summary IS NULL
 AND j.callback_id IS NULL AND j.callback_received_at IS NULL AND j.result_verified_at IS NULL
 AND encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex')=$1
 AND (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=j.id)=2
 AND (SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'UTF8')),'hex') FROM ai_task_bridge.job_events e WHERE job_id=j.id)=$2
 AND r.kind='B00106_SUCCESSOR_RESERVED' AND r.sender='cst-dev-successor-producer'
 AND c.kind='JOB_CLAIMED' AND c.sender='gpt02-dev' AND c.payload->>'initial'='true'
 AND c.payload->>'reservationReceiptId'=r.id::text AND c.payload->>'leaseFenceHash'=encode(sha256(convert_to(j.lease_token::text,'UTF8')),'hex')
 AND c.received_at>=r.received_at AND c.received_at<j.lease_until
 AND l.approval_pr=549 AND l.proof_sha256=r.payload->>'refreshProofSha256'
 AND l.prior_disposition_event_id IS NULL AND l.prior_disposition_sha256 IS NULL
 AND (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE replacement_id=j.id)=1
 AND encode(sha256(convert_to((to_jsonb(l)-'prior_disposition_event_id'-'prior_disposition_sha256')::text,'UTF8')),'hex')=$3
 AND p.status='BLOCKED' AND p.callback_id IS NULL AND p.callback_received_at IS NULL AND p.result_verified_at IS NULL AND p.result_summary IS NULL
 AND a.status='FAILED'
 AND encode(sha256(convert_to(to_jsonb(p)::text,'UTF8')),'hex')=$13
 AND encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex')=$14
 AND (SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'UTF8')),'hex') FROM ai_task_bridge.job_events e WHERE job_id=p.id)=$4
 AND (SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'UTF8')),'hex') FROM ai_task_bridge.job_events e WHERE job_id=a.id)=$5
 AND EXISTS(SELECT 1 FROM public.autonomous_batches b JOIN public.autonomous_batch_jobs q ON q.batch_id=b.id WHERE b.id='cca69bba-0582-474b-aec8-1c478afbf09e' AND b.company_id='default' AND q.job_key='B001-06' AND q.status='PENDING' AND q.bridge_job_id=p.id)
 AND EXISTS(SELECT 1 FROM public.autonomous_batch_jobs q WHERE q.batch_id='cca69bba-0582-474b-aec8-1c478afbf09e' AND q.job_key='B001-07' AND q.status='PENDING')
 AND NOT EXISTS(SELECT 1 FROM public.autonomous_batch_dispatch_outbox WHERE batch_id='cca69bba-0582-474b-aec8-1c478afbf09e' AND job_key='B001-07')
 AND NOT EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92' OR (source='OPENCLAW' AND idempotency_key='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a') OR external_id='b00106-successor-replacement-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a:dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')
 AND NOT EXISTS(SELECT 1 FROM ai_task_bridge.sessions WHERE job_id IN (j.id,'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'))
 AND NOT EXISTS(SELECT 1 FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE replacement_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92')
 AND NOT EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE id=$11::uuid OR event_id IN ('b00106-successor-replacement-reserved-v2:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-r11-admin-no-effect:'||c.id::text))
 AND $6::text='e0e30b65d4b3e8475d9f12fc3dc6b03265e79ebc4717ab8cb60b2c645c300817'
 AND $9::text ~ '^[0-9a-f]{64}$' AND $10::text ~ '^[0-9a-f]{64}$'
 AND (($12::boolean AND current_database()='b00106_refresh_qa')
 OR (NOT $12::boolean AND current_database()='postgres' AND current_user='postgres' AND session_user='postgres'
 AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
 AND (SELECT system_identifier::text FROM pg_control_system())='7637214177080662943'
 AND current_setting('cst.verified_supabase_project_ref',true)='xssrfshdrtdfupgqwfdw'
 AND current_setting('cst.b00106_r11_admin_review',true)='EXPLICIT_CSTDEV_R11_DISPOSITION_REVIEWED'
 AND j.lease_until='2026-12-22T12:16:17.265Z'::timestamptz
 AND r.id='7699bebd-b27e-4a11-96bd-37bc9094021f' AND c.id='a4d01bcf-ffc3-48f9-8bd5-26861cb49e6c'
 AND l.proof_sha256='19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a' AND c.payload->>'reservationSha256'='7d27a10a8f363f9adb4bc50d86ac46d31dce94434fcd310001b8044067626a63'
 AND $1='f49bedf0a5beae69566286edb5df3ab791a657702e59299081eafceb5858e6f0'
 AND $2='02d6048b1295631b18692da46a344e66ce03616b008d14662cff921ee54e508d'
 AND $3='87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe'
 AND $4='f5a21f41c732fcf66403e08c1ae83b3e9796fab0305cb98600b5929c2d230cf5'
 AND $5='9332f12d8c500a8f53b32c6711894f850207d42138e0132e3ac8d8da6749d5b0'
 AND $13='acc8576386bb55748f1714d46a5e51f160d6207e52b724902782879be4467a2c'
 AND $14='aa4e724c373e290165bb81dc1e16d6535024b6c727785ce3c1330c05820d194d'))
), changed AS (
 UPDATE ai_task_bridge.jobs j SET status='FAILED',updated_at=clock_timestamp(),
 result_summary='{"kind":"B00106_R11_ADMIN_NO_EFFECT_DISPOSITION_V1","receiptId":"'||$11::uuid::text||'","scopeSha256":"e0e30b65d4b3e8475d9f12fc3dc6b03265e79ebc4717ab8cb60b2c645c300817"}'
 FROM eligible e WHERE j.id=e.id RETURNING j.id
), receipt AS (
 INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload,received_at)
 SELECT $11::uuid,id,'b00106-r11-admin-no-effect:'||$8::uuid::text,'B00106_R11_ADMIN_NO_EFFECT_DISPOSITION','cst-dev-successor-reconciler',
 jsonb_build_object('kind','B00106_R11_ADMIN_NO_EFFECT_DISPOSITION_V1','scopeSha256',$6::text,'r11Id','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','nextId','dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',
 'priorReservationReceiptId',$7::uuid::text,'claimReceiptId',$8::uuid::text,'priorEventHistorySha256',$2::text,'legacyLedgerSha256',$3::text,
 'administrativeOnly',true,'commandExecuted',false,'fixtureOnly',$12::boolean,'independentCustodySha256',$9::text,'ownerReviewSha256',$10::text,
 'grantsClaim',false,'grantsExecution',false,'grantsResult',false,'grantsAck',false),clock_timestamp()
 FROM changed RETURNING id
) SELECT id::text AS "receiptId" FROM receipt`;
