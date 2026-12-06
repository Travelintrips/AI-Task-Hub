-- CST-DEV B001-06 future migration candidate; NOT applied to any live DB.
-- Must be reviewed together with b00106-owner-confirmed-consent-dormant.sql.
-- Role identity intentionally NOLOGIN and no passwords; activation is separate.
-- No claim/lease/worker/ACK rights and no PROD use.
BEGIN;
CREATE ROLE ai_task_b00106_consent_writer_dev
 NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE ai_task_b00106_consent_reader_dev
 NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA ai_task_bridge
 TO ai_task_b00106_consent_writer_dev,ai_task_b00106_consent_reader_dev;
GRANT INSERT ON ai_task_bridge.b00106_owner_confirmed_consents
 TO ai_task_b00106_consent_writer_dev;
GRANT SELECT ON ai_task_bridge.b00106_owner_confirmed_consents
 TO ai_task_b00106_consent_reader_dev;
CREATE POLICY b00106_confirmed_writer
 ON ai_task_bridge.b00106_owner_confirmed_consents
 FOR INSERT TO ai_task_b00106_consent_writer_dev
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
CREATE POLICY b00106_confirmed_reader
 ON ai_task_bridge.b00106_owner_confirmed_consents
 FOR SELECT TO ai_task_b00106_consent_reader_dev
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
COMMIT;
