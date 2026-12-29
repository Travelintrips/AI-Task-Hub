-- SOURCE ROLLBACK ONLY. Requires separately authorized CST-DEV execution.
-- Fresh exclusive psql session with exact project DNS, pinned CA and verify-full.
-- Refuses populated evidence, event13, changed accounts/catalog and unknown dependencies.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL search_path=pg_catalog;
SET LOCAL TimeZone='UTC';
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='5s';
CREATE TEMP TABLE b00106_linux_nonce_migration_context(target text NOT NULL,baseline jsonb) ON COMMIT DROP;
INSERT INTO pg_temp.b00106_linux_nonce_migration_context VALUES('CST_DEV_PREPARATION',NULL);
\ir b00106-linux-nonce-migration-common.sql
\ir b00106-linux-nonce-rollback-body.sql
COMMIT;
