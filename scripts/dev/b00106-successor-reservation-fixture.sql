-- DESIGN PROOF ONLY: disposable database. Not a migration or runtime producer.
-- Models the existing jobs UNIQUE(source,idempotency_key) and immutable events.
-- The approval and exclusion inputs below are synthetic independent evidence;
-- no historical OTP, live role, claim, dispatch or supersession is authorized.
DO $$ BEGIN
 IF current_database()<>'b00106_successor_qa'
 OR current_setting('cst.b00106_successor_fixture',true) IS DISTINCT FROM 'DISPOSABLE_ONLY'
 THEN RAISE EXCEPTION 'DISPOSABLE_SUCCESSOR_FIXTURE_REQUIRED'; END IF;
END $$;
CREATE SCHEMA successor_qa;
CREATE TABLE successor_qa.jobs(
 id uuid PRIMARY KEY, source text NOT NULL, external_id text NOT NULL,
 idempotency_key text NOT NULL, status text NOT NULL,
 owner text, lease_token uuid, lease_until timestamptz,
 callback_id text, callback_received_at timestamptz,result_verified_at timestamptz,
 UNIQUE(source,idempotency_key)
);
CREATE TABLE successor_qa.job_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES successor_qa.jobs,
 event_id text NOT NULL UNIQUE,kind text NOT NULL,sender text NOT NULL,payload jsonb NOT NULL,
 received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Synthetic fixtures for authoritative predecessor and separately reviewed
-- exclusion/approval; these are NOT proposed live tables or credentials.
CREATE TABLE successor_qa.predecessor(
 parent_id uuid PRIMARY KEY, status text NOT NULL, checkpoint text NOT NULL,
 bridge_status text NOT NULL, independently_verified boolean NOT NULL
);
CREATE TABLE successor_qa.exclusion(
 parent_id uuid PRIMARY KEY,old_fence uuid NOT NULL,
 history_sha256 text NOT NULL,old_worker_quiescent boolean NOT NULL,
 supersession_verified boolean NOT NULL
);
CREATE TABLE successor_qa.approval(
 parent_id uuid PRIMARY KEY,successor_id uuid NOT NULL,action text NOT NULL,
 history_sha256 text NOT NULL,candidate_sha text NOT NULL,
 consent_sha256 text NOT NULL,issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,confirmed_at timestamptz NOT NULL
);
CREATE FUNCTION successor_qa.history_hash(p_parent uuid) RETURNS text
 LANGUAGE sql STABLE SECURITY INVOKER AS $$
 SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.received_at,e.id),'[]'::jsonb)::text,'UTF8')),'hex')
 FROM successor_qa.job_events e WHERE e.job_id=p_parent
 $$;
CREATE FUNCTION successor_qa.reserve_once(p_parent uuid,p_successor uuid,p_candidate text,p_consent text)
 RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,successor_qa AS $$
DECLARE p successor_qa.jobs%ROWTYPE; h text; a successor_qa.approval%ROWTYPE; t timestamptz; k text; n integer;
BEGIN
 -- Fixed parent scope, distinct successor and purpose; no generic fallback.
 IF p_parent IS DISTINCT FROM '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
 OR p_successor IS NULL OR p_successor=p_parent
 OR p_candidate IS NULL OR p_candidate !~ '^[a-f0-9]{40}$'
 OR p_consent IS NULL OR p_consent !~ '^[a-f0-9]{64}$' THEN RETURN 0; END IF;
 SELECT * INTO p FROM successor_qa.jobs WHERE id=p_parent FOR UPDATE;
 IF NOT FOUND THEN RETURN 0; END IF;
 -- Never infer exclusion from lease expiry alone. This design requires an
 -- independently verified terminal/superseded fence BEFORE reservation.
 t:=clock_timestamp();
 IF p.source<>'OPENCLAW' OR p.external_id<>'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'
 OR p.status<>'BLOCKED' OR p.owner IS DISTINCT FROM 'gpt02-dev'
 OR p.lease_token IS NULL OR p.lease_until IS NULL OR p.lease_until>=t
 OR p.callback_id IS NOT NULL OR p.callback_received_at IS NOT NULL
 OR p.result_verified_at IS NOT NULL THEN RETURN 0; END IF;
 IF (SELECT count(*) FROM successor_qa.job_events WHERE job_id=p_parent)<>13
 OR (SELECT count(*) FROM successor_qa.job_events WHERE job_id=p_parent AND kind='JOB_CLAIMED')<>3
 OR EXISTS(SELECT 1 FROM successor_qa.job_events WHERE job_id=p_parent
 AND kind IN ('WORKER_FAILED','RESULT_RECORDED','CALLBACK_ACK')) THEN RETURN 0; END IF;
 h:=successor_qa.history_hash(p_parent);
 IF NOT EXISTS(SELECT 1 FROM successor_qa.predecessor WHERE parent_id=p_parent
 AND status='PASS' AND checkpoint LIKE 'FUNCTIONAL_COMPLETE_B00105 %'
 AND bridge_status='COMPLETED' AND independently_verified) THEN RETURN 0; END IF;
 IF NOT EXISTS(SELECT 1 FROM successor_qa.exclusion WHERE parent_id=p_parent
 AND old_fence=p.lease_token AND history_sha256=h
 AND old_worker_quiescent AND supersession_verified) THEN RETURN 0; END IF;
 SELECT * INTO a FROM successor_qa.approval WHERE parent_id=p_parent;
 IF NOT FOUND OR a.successor_id<>p_successor OR a.action<>'FIXTURE_APPROVE_DISTINCT_SUCCESSOR'
 OR a.history_sha256<>h OR a.candidate_sha<>p_candidate OR a.consent_sha256<>p_consent
 OR a.expires_at<=a.issued_at OR a.expires_at-a.issued_at>interval '300 seconds'
 OR a.confirmed_at<a.issued_at OR a.confirmed_at>=a.expires_at
 OR a.confirmed_at>t OR t>=a.expires_at OR t-a.confirmed_at>interval '120 seconds' THEN RETURN 0; END IF;
 -- Reuse the existing registry's uniqueness scope. A caller cannot select
 -- another key for this parent. A reservation is deliberately BLOCKED,
 -- never QUEUED/RUNNING; no lease, worker, dispatch or result.
 k:='b00106-successor:'||p_parent::text;
 INSERT INTO successor_qa.jobs(id,source,external_id,idempotency_key,status)
 VALUES(p_successor,'OPENCLAW',k||':'||p_successor::text,k,'BLOCKED')
 ON CONFLICT (source,idempotency_key) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN 0; END IF;
 INSERT INTO successor_qa.job_events(job_id,event_id,kind,sender,payload)
 VALUES(p_successor,'b00106-successor-reserved:'||p_parent::text,
 'SUCCESSOR_RESERVED_FIXTURE','fixture-producer',
 jsonb_build_object('parentId',p_parent,'successorId',p_successor,'historySha256',h,
 'candidateSha',p_candidate,'consentSha256',p_consent,'grantsExecution',false));
 RETURN 1;
END $$;
REVOKE ALL ON FUNCTION successor_qa.reserve_once(uuid,uuid,text,text) FROM PUBLIC;
