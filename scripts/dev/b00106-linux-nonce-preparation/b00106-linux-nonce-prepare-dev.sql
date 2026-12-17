-- SOURCE PREPARATION ONLY. Requires separately authorized CST-DEV execution.
-- Use a fresh exclusive psql session: exact project DNS + pinned CA + sslmode=verify-full.
-- SQL catalog/TLS checks do not authenticate a project hostname or grant activation.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL search_path=pg_catalog;
SET LOCAL TimeZone='UTC';
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='5s';
CREATE TEMP TABLE b00106_linux_nonce_migration_context(target text NOT NULL,baseline jsonb) ON COMMIT DROP;
INSERT INTO pg_temp.b00106_linux_nonce_migration_context VALUES('CST_DEV_PREPARATION',NULL);
\ir b00106-linux-nonce-migration-common.sql
\ir b00106-linux-nonce-prepare-body.sql
COMMIT;
