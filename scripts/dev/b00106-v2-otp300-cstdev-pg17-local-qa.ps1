# B001-06 disposable PostgreSQL 17 QA: source-only 90s -> 300s and rollback.
$ErrorActionPreference='Stop'
$bin='C:\Program Files\PostgreSQL\17\bin'
$root=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$dir=Join-Path $env:TEMP 'b00106-v2-otp300-cstdev-pg17-qa'
$port='59471'
$db='postgres'
$job='978fd789-c82f-487a-8a6c-ba5039f0bf5c'
$action='APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT'
$issues='ai_task_bridge.b00106_v2_action_otp_issues'
$consumed='ai_task_bridge.b00106_v2_action_otp_consumptions'
$started=$false
$oldOptions=$env:PGOPTIONS
if(Test-Path $dir){throw 'LOCAL_QA_PATH_ALREADY_EXISTS'}
New-Item -ItemType Directory -Path $dir | Out-Null
function Sql([string]$statement,[string]$role='') {
 $query=if($role){"SET SESSION AUTHORIZATION $role; $statement"}else{$statement}
 $ErrorActionPreference='Continue'
 $out= & "$bin\psql.exe" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $port -U postgres -d $db -At -c $query 2>&1
 $code=$LASTEXITCODE
 if($code -ne 0){throw 'QA_SQL_UNEXPECTED_FAILURE'}
 return ($out -join [Environment]::NewLine).Trim()
}
function Deny([string]$statement,[string]$role='') {
 $query=if($role){"SET SESSION AUTHORIZATION $role; $statement"}else{$statement}
 $ErrorActionPreference='Continue'
 $out= & "$bin\psql.exe" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $port -U postgres -d $db -At -c $query 2>$null
 if($LASTEXITCODE -eq 0){throw 'QA_FAIL_OPEN_STATEMENT_ACCEPTED'}
}
function SqlFile([string]$path,[string]$options='', [bool]$expectReject=$false) {
 $save=$env:PGOPTIONS
 try {
  $env:PGOPTIONS=$options
  $ErrorActionPreference='Continue'
  $out= & "$bin\psql.exe" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $port -U postgres -d $db -f $path 2>$null
  $code=$LASTEXITCODE
  if($expectReject -and $code -eq 0){throw 'QA_FAIL_OPEN_SQL_FILE_ACCEPTED'}
  if(!$expectReject -and $code -ne 0){throw 'QA_APPROVED_LOCAL_SQL_FILE_REJECTED'}
 } finally {$env:PGOPTIONS=$save}
}
function CheckBound([string]$expected) {
 $actual=Sql "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='$issues'::regclass AND conname='b00106_v2_action_otp_issues_check' AND convalidated"
 if($actual -notlike "*'$expected'::interval*"){throw 'QA_CONSTRAINT_BOUND_NOT_AS_EXPECTED'}
}
function VerifyUnchanged() {
 $roles=Sql "SELECT (SELECT count(*) FROM pg_class WHERE oid IN ('$issues'::regclass,'$consumed'::regclass) AND relrowsecurity AND relforcerowsecurity),has_column_privilege('ai_task_b00106_v2_owner_issuer_dev','$issues','issue_nonce_sha256','INSERT'),has_table_privilege('ai_task_b00106_v2_owner_issuer_dev','$issues','SELECT'),has_table_privilege('ai_task_b00106_owner_approval_reader_dev','$consumed','INSERT')"
 if($roles -ne '2|t|f|f'){throw 'QA_PRIVILEGE_RLS_DRIFT'}
 $trigger=Sql "SELECT count(*) FROM pg_trigger WHERE tgrelid='$consumed'::regclass AND tgname='b00106_v2_consumption_freshness_before_insert' AND tgenabled='O' AND NOT tgisinternal"
 if($trigger -ne '1'){throw 'QA_TRIGGER_MISSING'}
 $old=Sql "SELECT (SELECT count(*) FROM ai_task_bridge.b00106_owner_otp_issue_reservations),(SELECT count(*) FROM ai_task_bridge.v2_owner_nonce_intents)"
 if($old -ne '1|1'){throw 'QA_HISTORICAL_LEDGER_CHANGED'}
}
try {
 & "$bin\initdb.exe" -D (Join-Path $dir 'data') -A trust -U postgres --encoding UTF8 --no-instructions | Out-Null
 if($LASTEXITCODE -ne 0){throw 'QA_INITDB_FAILED'}
 & "$bin\pg_ctl.exe" -D (Join-Path $dir 'data') -o "-h 127.0.0.1 -p $port" -l (Join-Path $dir 'server.log') -w start
 if($LASTEXITCODE -ne 0){throw 'QA_PG17_START_FAILED'}
 $started=$true
 Sql "CREATE SCHEMA ai_task_bridge; CREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY,name text NOT NULL); CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE ai_task_b00106_v2_custodian_event_writer_dev NOLOGIN NOSUPERUSER NOBYPASSRLS; CREATE ROLE ai_task_b00106_v2_owner_issuer_dev LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 1; CREATE ROLE ai_task_b00106_owner_approval_reader_dev LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;" | Out-Null
 Sql "INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261209090638','b00106_v2_exact_action_dormant_otp_ledgers_20261209'),('20261207175104','b00106_v2_custodian_event13_nologin_stage_dev_20261208'),('20261207192103','b00106_event13_writer_expired_nologin_guard_dev_20261208');" | Out-Null
 Sql ("CREATE TABLE ai_task_bridge.b00106_owner_otp_issue_reservations(job_id uuid PRIMARY KEY);"+
  "CREATE TABLE ai_task_bridge.v2_owner_nonce_intents(job_id uuid PRIMARY KEY);"+
  "INSERT INTO ai_task_bridge.b00106_owner_otp_issue_reservations VALUES ('$job');"+
  "INSERT INTO ai_task_bridge.v2_owner_nonce_intents VALUES ('$job');") | Out-Null
 $base=Join-Path $root 'scripts\dev\b00106-v2-action-ledger-review-candidate.sql'
 SqlFile $base '-c cst.b00106_v2_exact_action_review=EXPLICIT_DEV_OR_LOCAL_QA_REVIEWED -c cst.verified_supabase_project_ref=xssrfshdrtdfupgqwfdw'
 CheckBound '00:05:00'
 # Replicate current CST-DEV 90-second CHECK only inside disposable cluster.
 Sql "ALTER TABLE $issues DROP CONSTRAINT b00106_v2_action_otp_issues_check,ADD CONSTRAINT b00106_v2_action_otp_issues_check CHECK(expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds');" | Out-Null
 CheckBound '00:01:30'
 VerifyUnchanged
 Write-Output 'PG17_90_SECOND_LIVE_SCHEMA_REPLICA=PASS'
 $upgrade=Join-Path $root 'scripts\dev\b00106-v2-otp300-cstdev-review-candidate.sql'
 $rollback=Join-Path $root 'scripts\dev\b00106-v2-otp300-cstdev-review-rollback.sql'
 SqlFile $upgrade '' $true
 CheckBound '00:01:30'
 SqlFile $rollback '' $true
 CheckBound '00:01:30'
 Write-Output 'PG17_DEFAULT_OFF_UPGRADE_ROLLBACK=PASS'
 $flag='-c cst.verified_supabase_project_ref=xssrfshdrtdfupgqwfdw -c cst.b00106_otp300_dev_change_approval=EXPLICIT_REVIEWED_CST_DEV_OTP300_ONCE'
 $wrongProject=$flag.Replace('xssrfshdrtdfupgqwfdw','wrong_supabase_project')
 SqlFile $upgrade $wrongProject $true
 CheckBound '00:01:30'
 Sql "DELETE FROM supabase_migrations.schema_migrations WHERE version='20261207192103';" | Out-Null
 SqlFile $upgrade $flag $true
 CheckBound '00:01:30'
 Sql "INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261207192103','b00106_event13_writer_expired_nologin_guard_dev_20261208');" | Out-Null
 Write-Output 'PG17_WRONG_PROJECT_AND_MISSING_LINEAGE_DENIED=PASS'
 SqlFile $upgrade $flag
 CheckBound '00:05:00'
 VerifyUnchanged
 Write-Output 'PG17_EXACT_90_TO_300_CONSTRAINT_MIGRATION=PASS'
 # Writer remains INSERT-column-only; test real SQL and database checks.
 $issue="INSERT INTO $issues(job_id,action,custodian_receipt_sha256,owner_session_sha256,ticket_sha256,issue_nonce_sha256,issued_at,expires_at) VALUES ('$job','$action',repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64),statement_timestamp(),statement_timestamp()+interval '299 seconds')"
 Deny ($issue.Replace('299 seconds','301 seconds')) 'ai_task_b00106_v2_owner_issuer_dev'
 Sql $issue 'ai_task_b00106_v2_owner_issuer_dev' | Out-Null
 Deny $issue 'ai_task_b00106_v2_owner_issuer_dev'
 Deny ($issue.Replace($action,'DESIGN_ONLY').Replace("repeat('d',64)","repeat('e',64)")) 'ai_task_b00106_v2_owner_issuer_dev'
 Deny ($issue.Replace($job,'11111111-1111-4111-8111-111111111111').Replace("repeat('d',64)","repeat('e',64)")) 'ai_task_b00106_v2_owner_issuer_dev'
 $consume="INSERT INTO $consumed(job_id,action,issue_nonce_sha256,consent_sha256,otp_attempt_sha256,custodian_receipt_sha256) VALUES ('$job','$action',repeat('d',64),repeat('e',64),repeat('f',64),repeat('a',64))"
 Deny ($consume.Replace("repeat('a',64)","repeat('b',64)")) 'ai_task_b00106_v2_owner_issuer_dev'
 Sql $consume 'ai_task_b00106_v2_owner_issuer_dev' | Out-Null
 Deny $consume 'ai_task_b00106_v2_owner_issuer_dev'
 Write-Output 'PG17_299_ALLOWED_301_REJECTED_WRONG_ACTION_AND_REPLAY_DENIED=PASS'
 SqlFile $rollback $flag $true
 CheckBound '00:05:00'
 Write-Output 'PG17_NONEMPTY_LEDGER_ROLLBACK_DENIED=PASS'
 Sql "DELETE FROM $consumed;DELETE FROM $issues;" | Out-Null
 $near=$issue.Replace("statement_timestamp(),statement_timestamp()+interval '299 seconds'","statement_timestamp()-interval '299 seconds',statement_timestamp()+interval '1 second'")
 Sql $near 'ai_task_b00106_v2_owner_issuer_dev' | Out-Null
 Start-Sleep -Seconds 2
 Deny $consume 'ai_task_b00106_v2_owner_issuer_dev'
 if((Sql "SELECT count(*) FROM $consumed") -ne '0'){throw 'QA_EXPIRED_CONSUMPTION_INSERTED'}
 Write-Output 'PG17_LATE_OTP_CONSUMPTION_DENIED=PASS'
 Sql "DELETE FROM $issues;" | Out-Null
 SqlFile $rollback $flag
 CheckBound '00:01:30'
 VerifyUnchanged
 $short=$issue.Replace('299 seconds','89 seconds')
 Deny ($short.Replace('89 seconds','91 seconds')) 'ai_task_b00106_v2_owner_issuer_dev'
 Sql $short 'ai_task_b00106_v2_owner_issuer_dev' | Out-Null
 Write-Output 'PG17_SAFE_ROLLBACK_90_SECOND_RESTORED=PASS'
 Write-Output 'PG17_HISTORIC_LEDGER_RLS_TRIGGER_UNCHANGED=PASS'
 Write-Output 'PG17_OTP300_LOCAL_QA_FINAL=PASS'
} finally {
 $env:PGOPTIONS=$oldOptions
 if($started){& "$bin\pg_ctl.exe" -D (Join-Path $dir 'data') -m immediate -w stop 2>$null}
 if(Test-Path $dir){Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue}
}
