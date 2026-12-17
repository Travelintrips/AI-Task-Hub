$ErrorActionPreference='Stop'
$bin='C:\Program Files\PostgreSQL\17\bin'
$root=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$dir=Join-Path $env:TEMP 'b00106-v2-action-ledger-pg17-qa'
if(Test-Path $dir){throw 'ISOLATED_QA_PATH_ALREADY_EXISTS'}
New-Item -ItemType Directory -Path $dir | Out-Null
$started=$false
$oldOptions=$env:PGOPTIONS
$port='59467'
$job='978fd789-c82f-487a-8a6c-ba5039f0bf5c'
$action='APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT'
$issues='ai_task_bridge.b00106_v2_action_otp_issues'
$consumed='ai_task_bridge.b00106_v2_action_otp_consumptions'
function Invoke-Sql([string]$sql,[string]$role=''){
  $statement=if($role){"SET SESSION AUTHORIZATION $role; $sql"}else{$sql}
  $out= & "$bin\psql.exe" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $port -U qa_admin -d b00106_v2_action_qa -At -c $statement 2>&1
  if($LASTEXITCODE -ne 0){throw ('UNEXPECTED_SQL_FAILURE '+($out -join ' '))}
  return ($out -join "`n")
}
function Expect-Rejected([string]$sql,[string]$role=''){
  $statement=if($role){"SET SESSION AUTHORIZATION $role; $sql"}else{$sql}
  $ErrorActionPreference='Continue'
  $out= & "$bin\psql.exe" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $port -U qa_admin -d b00106_v2_action_qa -At -c $statement 2>$null
  if($LASTEXITCODE -eq 0){throw 'FAIL_OPEN_SQL_UNEXPECTEDLY_ACCEPTED'}
}
try {
  & "$bin\initdb.exe" -D (Join-Path $dir 'data') -A trust -U qa_admin --encoding UTF8 --no-instructions | Out-Null
  if($LASTEXITCODE -ne 0){throw 'INITDB_FAILED'}
  & "$bin\pg_ctl.exe" -D (Join-Path $dir 'data') -o "-h 127.0.0.1 -p $port" -l (Join-Path $dir 'server.log') -w start
  if($LASTEXITCODE -ne 0){throw 'PG17_START_FAILED'}
  $started=$true
  & "$bin\createdb.exe" -h 127.0.0.1 -p $port -U qa_admin b00106_v2_action_qa
  if($LASTEXITCODE -ne 0){throw 'QA_DATABASE_CREATE_FAILED'}
  $schema="CREATE SCHEMA ai_task_bridge;CREATE ROLE ai_task_b00106_v2_owner_issuer_dev LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;CREATE ROLE ai_task_b00106_owner_approval_reader_dev LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;"
  Invoke-Sql $schema | Out-Null
  # Simulate an already-consumed v1 OTP issue and old v2 nonce. Neither may be modified.
  Invoke-Sql ("CREATE TABLE ai_task_bridge.b00106_owner_otp_issue_reservations(job_id uuid PRIMARY KEY);"+
  "CREATE TABLE ai_task_bridge.v2_owner_nonce_intents(job_id uuid PRIMARY KEY);"+
  "INSERT INTO ai_task_bridge.b00106_owner_otp_issue_reservations VALUES ('$job');"+
  "INSERT INTO ai_task_bridge.v2_owner_nonce_intents VALUES ('$job');") | Out-Null
  $migration=Join-Path $root 'scripts\dev\b00106-v2-action-ledger-review-candidate.sql'
  $env:PGOPTIONS=$null
  $ErrorActionPreference='Continue'
  $off= & "$bin\psql.exe" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $port -U qa_admin -d b00106_v2_action_qa -f $migration 2>$null
  $ErrorActionPreference='Stop'
  if($LASTEXITCODE -eq 0){throw 'DEFAULT_OFF_GATE_FAILED'}
  if((Invoke-Sql "SELECT to_regclass('$issues') IS NULL") -notmatch 't'){throw 'DEFAULT_OFF_CREATED_TABLE'}
  Write-Output 'PG17_MIGRATION_DEFAULT_OFF=PASS'
  $env:PGOPTIONS='-c cst.b00106_v2_exact_action_review=EXPLICIT_DEV_OR_LOCAL_QA_REVIEWED'
  & "$bin\psql.exe" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $port -U qa_admin -d b00106_v2_action_qa -f $migration | Out-Null
  if($LASTEXITCODE -ne 0){throw 'SCOPED_MIGRATION_FAILED'}
  $roles="SELECT (SELECT count(*) FROM pg_class WHERE oid IN ('$issues'::regclass,'$consumed'::regclass) AND relrowsecurity AND relforcerowsecurity),"+
    "has_column_privilege('ai_task_b00106_v2_owner_issuer_dev','$issues','issue_nonce_sha256','INSERT'),"+
    "has_table_privilege('ai_task_b00106_v2_owner_issuer_dev','$issues','SELECT'),"+
    "has_column_privilege('ai_task_b00106_owner_approval_reader_dev','$issues','ticket_sha256','SELECT'),"+
    "has_column_privilege('ai_task_b00106_owner_approval_reader_dev','$consumed','otp_attempt_sha256','INSERT')"
  $privileges=Invoke-Sql $roles
  if($privileges -notmatch '2\|t\|f\|t\|f'){throw 'RLS_ROLE_PRIVILEGE_DRIFT'}
  Write-Output 'PG17_FORCE_RLS_AND_SCOPED_EXISTING_ROLES=PASS'
  $issueInsert="INSERT INTO $issues(job_id,action,custodian_receipt_sha256,owner_session_sha256,ticket_sha256,issue_nonce_sha256,issued_at,expires_at) VALUES ('$job','$action',repeat('a',64),repeat('b',64),repeat('c',64),repeat('d',64),statement_timestamp(),statement_timestamp()+interval '299 seconds')"
  Expect-Rejected ($issueInsert.Replace("interval '299 seconds'","interval '301 seconds'")) 'ai_task_b00106_v2_owner_issuer_dev'
  Invoke-Sql $issueInsert 'ai_task_b00106_v2_owner_issuer_dev' | Out-Null
  Expect-Rejected $issueInsert 'ai_task_b00106_v2_owner_issuer_dev'
  Expect-Rejected ($issueInsert.Replace($action,'APPROVE_DESIGN_ONLY').Replace("repeat('d',64)","repeat('e',64)")) 'ai_task_b00106_v2_owner_issuer_dev'
  Expect-Rejected ($issueInsert.Replace($job,'11111111-1111-4111-8111-111111111111').Replace("repeat('d',64)","repeat('e',64)")) 'ai_task_b00106_v2_owner_issuer_dev'
  Expect-Rejected "SELECT * FROM $issues" 'ai_task_b00106_v2_owner_issuer_dev'
  Expect-Rejected $issueInsert 'ai_task_b00106_owner_approval_reader_dev'
  Write-Output 'PG17_299_SECOND_ISSUE_ACCEPTED_301_DENIED=PASS'
  Write-Output 'PG17_ISSUE_ONCE_REPLAY_WRONG_ACTION_WRONG_JOB_DENIED=PASS'
  $consumeInsert="INSERT INTO $consumed(job_id,action,issue_nonce_sha256,consent_sha256,otp_attempt_sha256,custodian_receipt_sha256) VALUES ('$job','$action',repeat('d',64),repeat('e',64),repeat('f',64),repeat('a',64))"
  Expect-Rejected ($consumeInsert.Replace("repeat('a',64)","repeat('b',64)")) 'ai_task_b00106_v2_owner_issuer_dev'
  Expect-Rejected ($consumeInsert.Replace("repeat('d',64)","repeat('0',64)")) 'ai_task_b00106_v2_owner_issuer_dev'
  Invoke-Sql $consumeInsert 'ai_task_b00106_v2_owner_issuer_dev' | Out-Null
  Expect-Rejected $consumeInsert 'ai_task_b00106_v2_owner_issuer_dev'
  Expect-Rejected "DELETE FROM $consumed" 'ai_task_b00106_owner_approval_reader_dev'
  Expect-Rejected "UPDATE $consumed SET consent_sha256=repeat('9',64)" 'ai_task_b00106_v2_owner_issuer_dev'
  $counts=Invoke-Sql "SELECT (SELECT count(*) FROM $issues),(SELECT count(*) FROM $consumed)" 'ai_task_b00106_owner_approval_reader_dev'
  if($counts -notmatch '1\|1'){throw 'EXACT_ONE_ACTION_LEDGER_READBACK_FAILED'}
  Write-Output 'PG17_CONSUMPTION_ONCE_FK_BINDING_AND_READER=PASS'
  # Disposable QA only: reset candidate rows, never any historical tables.
  Invoke-Sql "DELETE FROM $consumed;DELETE FROM $issues;" | Out-Null
  $nearExpiry=$issueInsert.Replace(
    "statement_timestamp(),statement_timestamp()+interval '299 seconds'",
    "statement_timestamp()-interval '299 seconds',statement_timestamp()+interval '1 second'")
  Invoke-Sql $nearExpiry 'ai_task_b00106_v2_owner_issuer_dev' | Out-Null
  Start-Sleep -Seconds 2
  Expect-Rejected $consumeInsert 'ai_task_b00106_v2_owner_issuer_dev'
  $expiredCount=Invoke-Sql "SELECT COUNT(*) FROM $consumed"
  if($expiredCount -notmatch '(^|\n)0($|\n)'){throw 'EXPIRED_CONSUMPTION_NOT_REJECTED'}
  Write-Output 'PG17_EXPIRED_OTP_CONSUMPTION_REJECTED=PASS'
  $prior=Invoke-Sql "SELECT (SELECT count(*) FROM ai_task_bridge.b00106_owner_otp_issue_reservations),(SELECT count(*) FROM ai_task_bridge.v2_owner_nonce_intents)"
  if($prior -notmatch '1\|1'){throw 'HISTORICAL_LEDGER_CHANGED'}
  Write-Output 'PG17_HISTORIC_ISSUE_AND_NONCE_UNCHANGED=PASS'
  Write-Output 'PG17_V2_ACTION_PURPOSE_LEDGER_QA_FINAL=PASS'
} finally {
  $env:PGOPTIONS=$oldOptions
  if($started){& "$bin\pg_ctl.exe" -D (Join-Path $dir 'data') -m immediate -w stop 2>$null | Out-Null}
  if(Test-Path $dir){Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue}
}
