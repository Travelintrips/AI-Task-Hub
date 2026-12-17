-- B001-06 DEV ONLY, additive upgrade of an existing table.
-- Extend ONLY the Owner approval email-OTP issue reservation to 5 minutes.
-- No new privileges, no review-receipt extension, no worker/claim/ACK.
-- Must be executed explicitly after local PG17 QA and DEV release gates;
-- fail closed unless the dedicated DEV-only session acknowledgement is set.
BEGIN;
DO $cst$
BEGIN
 IF current_setting('cst.b00106_otp_ttl_dev_only', true)
    IS DISTINCT FROM 'B00106_DEV_APPROVED_5MIN'
 THEN RAISE EXCEPTION 'B00106_DEV_TTL_MIGRATION_NOT_AUTHORIZED';
 END IF;
END
$cst$;
ALTER TABLE ai_task_bridge.b00106_owner_otp_issue_reservations
 DROP CONSTRAINT b00106_issue_ttl;
ALTER TABLE ai_task_bridge.b00106_owner_otp_issue_reservations
 ADD CONSTRAINT b00106_issue_ttl
 CHECK (expires_at>created_at AND
        expires_at<=created_at + interval '5 minutes');
COMMIT;
