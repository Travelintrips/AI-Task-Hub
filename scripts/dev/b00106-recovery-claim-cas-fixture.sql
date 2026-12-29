-- Disposable QA ONLY. Models transaction semantics, not live authorization.
CREATE SCHEMA recovery_claim_qa;
CREATE TABLE recovery_claim_qa.jobs(
 job_id uuid PRIMARY KEY, state text NOT NULL, lease_token uuid NOT NULL,
 lease_until timestamptz NOT NULL, snapshot_sha256 text NOT NULL,
 callback_id text, result_verified_at timestamptz
);
CREATE TABLE recovery_claim_qa.events(
 job_id uuid NOT NULL, event_id text NOT NULL, kind text NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}', PRIMARY KEY(job_id,event_id)
);
CREATE TABLE recovery_claim_qa.reservations(
 job_id uuid PRIMARY KEY, consent_sha256 text NOT NULL UNIQUE,
 issue_nonce_sha256 text NOT NULL UNIQUE
);
CREATE FUNCTION recovery_claim_qa.claim_once(
 p_job uuid,p_old uuid,p_new uuid,p_snapshot text,p_candidate text,p_consent text
) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE j recovery_claim_qa.jobs%ROWTYPE; proof record;
BEGIN
 SELECT * INTO j FROM recovery_claim_qa.jobs WHERE job_id=p_job FOR UPDATE;
 IF NOT FOUND OR j.state<>'RUNNING' OR j.lease_token<>p_old
  OR j.lease_until>=clock_timestamp() OR j.snapshot_sha256<>p_snapshot
  OR j.callback_id IS NOT NULL OR j.result_verified_at IS NOT NULL OR p_new=p_old
 THEN RETURN 0; END IF;
 IF (SELECT count(*) FROM recovery_claim_qa.events WHERE job_id=p_job)<>13
  OR (SELECT count(*) FROM recovery_claim_qa.events WHERE job_id=p_job AND kind='JOB_CLAIMED')<>3
  OR EXISTS(SELECT 1 FROM recovery_claim_qa.events WHERE job_id=p_job
    AND kind IN ('WORKER_FAILED','RESULT_RECORDED','CALLBACK_ACK'))
 THEN RETURN 0; END IF;
 SELECT c.consent_sha256,c.issue_nonce_sha256 INTO proof
 FROM ai_task_bridge.b00106_recovery_otp_issues i
 JOIN ai_task_bridge.b00106_recovery_otp_attempts a
 USING(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,
  review_evidence_sha256,ticket_sha256,issue_nonce_sha256)
 JOIN ai_task_bridge.b00106_recovery_otp_confirmations c
 USING(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,
  review_evidence_sha256,ticket_sha256,issue_nonce_sha256,consent_sha256,otp_attempt_sha256)
 WHERE i.job_id=p_job AND i.action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'
 AND i.snapshot_sha256=p_snapshot AND i.candidate_sha=p_candidate AND a.consent_sha256=p_consent
 AND i.created_at>=i.issued_at AND a.attempted_at>=i.created_at
 AND c.confirmed_at>=a.attempted_at AND c.confirmed_at<i.expires_at
 AND c.confirmed_at<=clock_timestamp()
 AND c.confirmed_at>=clock_timestamp()-interval '120 seconds';
 IF NOT FOUND THEN RETURN 0; END IF;
 INSERT INTO recovery_claim_qa.reservations VALUES(p_job,proof.consent_sha256,proof.issue_nonce_sha256)
 ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN 0; END IF;
 UPDATE recovery_claim_qa.jobs SET lease_token=p_new,lease_until=clock_timestamp()+interval '900 seconds'
 WHERE job_id=p_job AND lease_token=p_old AND lease_until<clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'fixture CAS failed'; END IF;
 INSERT INTO recovery_claim_qa.events(job_id,event_id,kind,payload)
 VALUES(p_job,'recovery-confirmed-once','RECOVERY_CONSENT_CONFIRMED',
  jsonb_build_object('consentSha256',proof.consent_sha256,'snapshotSha256',p_snapshot,'candidateSha',p_candidate));
 INSERT INTO recovery_claim_qa.events(job_id,event_id,kind,payload)
 VALUES(p_job,'claimed:'||p_new::text,'JOB_CLAIMED',jsonb_build_object('recoveryFixture',true));
 RETURN 1;
END $$;
REVOKE ALL ON FUNCTION recovery_claim_qa.claim_once(uuid,uuid,uuid,text,text,text) FROM PUBLIC;
