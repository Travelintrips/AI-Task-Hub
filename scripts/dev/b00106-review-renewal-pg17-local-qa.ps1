$ErrorActionPreference='Stop'
$bin='C:\Program Files\PostgreSQL\17\bin'
$d=Join-Path $env:TEMP 'b00106-review-renewal-pg17-local-qa'
if(Test-Path $d){throw 'TEST_PATH_ALREADY_EXISTS'}
New-Item -ItemType Directory -Path $d | Out-Null
$started=$false
try {
  & "$bin\initdb.exe" -D (Join-Path $d 'data') -A trust -U qa_admin --encoding UTF8 --no-instructions | Out-Null
  if($LASTEXITCODE -ne 0){throw 'INITDB_FAILED'}
  # Do not pipe pg_ctl stdout: Windows postgres descendants can retain pipe handles.
  & "$bin\pg_ctl.exe" -D (Join-Path $d 'data') -o '-h 127.0.0.1 -p 59439' -l (Join-Path $d 'server.log') -w start
  if($LASTEXITCODE -ne 0){throw 'START_FAILED'}
  $started=$true
  $repo=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
  & node (Join-Path $repo 'artifacts\api-server\src\lib\b00106-review-renewal-pg17-live-qa.mjs') --isolated-qa-only
  if($LASTEXITCODE -ne 0){throw 'PG17_NODE_E2E_FAILED'}
  Write-Output 'LOCAL_PG17_RENEWAL_E2E_FINAL=PASS'
}finally {
  if($started){& "$bin\pg_ctl.exe" -D (Join-Path $d 'data') -m immediate -w stop 2>$null | Out-Null}
  if(Test-Path $d){Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue}
}
