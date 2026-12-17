-- Disposable PG17 test entry only. No live target or evidence deletion is allowed.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL search_path=pg_catalog;
SET LOCAL TimeZone='UTC';
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='5s';
CREATE TEMP TABLE b00106_linux_nonce_migration_context(target text NOT NULL,baseline jsonb) ON COMMIT DROP;
INSERT INTO pg_temp.b00106_linux_nonce_migration_context VALUES('ISOLATED_PG17_PREPARATION_TEST',NULL);
\ir b00106-linux-nonce-migration-common.sql
\ir b00106-linux-nonce-rollback-body.sql
COMMIT;
