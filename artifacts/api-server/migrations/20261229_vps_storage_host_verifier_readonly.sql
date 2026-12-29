-- VPS Storage host verifier: read-only access to consumed CST-DEV Owner confirmations.
-- Source-only. Apply only after independent review to the isolated CST-DEV database.
-- This grants SELECT only; it creates no login and no credential.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'ai_task_vps_identity_reader_dev'
  ) THEN
    RAISE EXCEPTION 'required existing least-privilege DEV identity reader role is missing';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA vps_storage_private TO ai_task_vps_identity_reader_dev;
GRANT SELECT ON TABLE vps_storage_private.deletion_permit_nonces
  TO ai_task_vps_identity_reader_dev;

DROP POLICY IF EXISTS vps_storage_nonce_identity_reader_select_dev
  ON vps_storage_private.deletion_permit_nonces;
CREATE POLICY vps_storage_nonce_identity_reader_select_dev
  ON vps_storage_private.deletion_permit_nonces
  FOR SELECT TO ai_task_vps_identity_reader_dev
  USING (environment = 'CST-DEV');

-- Explicitly preserve read-only scope; no mutation grants are introduced.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE vps_storage_private.deletion_permit_nonces
  FROM ai_task_vps_identity_reader_dev;

COMMIT;
