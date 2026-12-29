-- Least-privilege CST-DEV nonce writer group role.
-- Apply only to an isolated/approved CST-DEV database after independent review.
-- This migration creates NO LOGIN and provisions NO password or credential.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vps_storage_nonce_writer_dev') THEN
    CREATE ROLE vps_storage_nonce_writer_dev
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  ELSE
    ALTER ROLE vps_storage_nonce_writer_dev
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA vps_storage_private FROM PUBLIC;
REVOKE ALL ON TABLE vps_storage_private.deletion_permit_nonces FROM PUBLIC;
GRANT USAGE ON SCHEMA vps_storage_private TO vps_storage_nonce_writer_dev;
GRANT INSERT ON TABLE vps_storage_private.deletion_permit_nonces TO vps_storage_nonce_writer_dev;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'vps_storage_private'
      AND tablename = 'deletion_permit_nonces'
      AND policyname = 'vps_storage_nonce_writer_insert_dev'
  ) THEN
    CREATE POLICY vps_storage_nonce_writer_insert_dev
      ON vps_storage_private.deletion_permit_nonces
      FOR INSERT TO vps_storage_nonce_writer_dev
      WITH CHECK (
        environment = 'CST-DEV'
        AND requester_subject <> approver_subject
        AND expires_at > issued_at
        AND expires_at <= issued_at + interval '5 minutes'
      );
  END IF;
END
$$;

COMMIT;
