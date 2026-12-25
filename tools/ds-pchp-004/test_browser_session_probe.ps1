$ErrorActionPreference='Stop'
$script=Join-Path $PSScriptRoot 'browser-session-probe.ps1'
& powershell.exe -NoProfile -NonInteractive -File $script -FixtureHealthy
if($LASTEXITCODE -ne 0){throw 'healthy fixture failed'}
& powershell.exe -NoProfile -NonInteractive -File $script -FixtureRecovery
if($LASTEXITCODE -ne 0){throw 'bounded recovery fixture failed'}
& powershell.exe -NoProfile -NonInteractive -File $script -FixturePersistentFailure
if($LASTEXITCODE -ne 0){throw 'fail-closed fixture failed'}
'BROWSER_SESSION_PROBE_FIXTURES_PASS'
