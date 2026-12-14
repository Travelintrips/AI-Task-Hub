-- Independent read-only verification. No role changes, termination or authorization.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '5s';
WITH scoped AS (
  SELECT oid, rolname, rolcanlogin, rolvaliduntil, rolsuper, rolbypassrls,
         rolcreatedb, rolcreaterole, rolreplication, rolinherit, rolconnlimit
  FROM pg_catalog.pg_roles WHERE rolname IN
    ('issue1968_owner_otp_issuer','issue1968_owner_decision_reader',
     'issue1968_owner_decision_writer','issue1968_owner_sign_claim_login',
     'issue1968_owner_window_reader_login')
)
SELECT count(*) = 5
 AND bool_and(NOT rolcanlogin AND rolvaliduntil IS NOT NULL AND rolvaliduntil < clock_timestamp()
     AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit)
     AND rolconnlimit = 1)
 AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members m JOIN scoped s
                 ON s.oid IN (m.roleid, m.member))
 AND NOT EXISTS (SELECT FROM pg_catalog.pg_stat_activity a JOIN scoped s ON a.usesysid = s.oid)
 AND NOT EXISTS (SELECT FROM pg_catalog.pg_prepared_xacts p JOIN scoped s ON p.owner = s.rolname)
 AS dormant_observed FROM scoped;
ROLLBACK;
