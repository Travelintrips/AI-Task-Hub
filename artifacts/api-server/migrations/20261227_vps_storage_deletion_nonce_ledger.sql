-- VPS Storage one-use permit nonce ledger.
-- Source-only migration: NOT applied to any database by this PR.
BEGIN;
CREATE SCHEMA IF NOT EXISTS vps_storage_private;
REVOKE ALL ON SCHEMA vps_storage_private FROM PUBLIC;
CREATE TABLE IF NOT EXISTS vps_storage_private.deletion_permit_nonces (
  nonce uuid PRIMARY KEY,
  permit_id uuid NOT NULL UNIQUE,
  environment text NOT NULL CHECK (environment = 'CST-DEV'),
  preview_digest char(64) NOT NULL CHECK (preview_digest ~ '^[0-9a-f]{64}$'),
  resource_fingerprint char(64) NOT NULL CHECK (resource_fingerprint ~ '^[0-9a-f]{64}$'),
  requester_subject text NOT NULL CHECK (length(requester_subject) BETWEEN 1 AND 512),
  approver_subject text NOT NULL CHECK (length(approver_subject) BETWEEN 1 AND 512),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (requester_subject <> approver_subject),
  CHECK (expires_at > issued_at),
  CHECK (expires_at <= issued_at + interval '5 minutes')
);
REVOKE ALL ON TABLE vps_storage_private.deletion_permit_nonces FROM PUBLIC;
ALTER TABLE vps_storage_private.deletion_permit_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE vps_storage_private.deletion_permit_nonces FORCE ROW LEVEL SECURITY;
COMMIT;
