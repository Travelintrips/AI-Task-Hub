param([switch]$FixtureHealthy,[switch]$FixtureRecovery,[switch]$FixturePersistentFailure,[string]$TargetId='710EDC9EB5D8FC7864912621BD64B5D0')
$ErrorActionPreference='Stop'
$profile='chrome'
$target=$TargetId
$attempts=0
$recovery='NONE'
function Invoke-SnapshotProbe {
  param([int]$Attempt)
  if($FixtureHealthy){ return [pscustomobject]@{ok=$true;kind='AUTHENTICATED';detail='FIXTURE_HEALTHY'} }
  if($FixtureRecovery){ if($Attempt -eq 1){return [pscustomobject]@{ok=$false;kind='CONTROL_UNAVAILABLE';detail='FIXTURE_FIRST_PROBE_FAILURE'}}; return [pscustomobject]@{ok=$true;kind='AUTHENTICATED';detail='FIXTURE_RECOVERED'} }
  if($FixturePersistentFailure){ return [pscustomobject]@{ok=$false;kind='SESSION_LOST';detail='FIXTURE_PERSISTENT_FAILURE'} }
  try {
    $lines=& openclaw browser snapshot --browser-profile $profile --target-id $target --format ai --efficient --timeout 10000 --limit 120 2>&1
    $code=$LASTEXITCODE
    $out=($lines | Out-String)
  } catch {
    $code=1
    $out=$_.ToString()
  }
  if($code -eq 0 -and $out -match 'textbox "Message DeepSeek"'){
    return [pscustomobject]@{ok=$true;kind='AUTHENTICATED';detail='DEEPSEEK_COMPOSER_VISIBLE'}
  }
  if($code -eq 0 -and $out -match 'Browser profile.*not running'){
    return [pscustomobject]@{ok=$false;kind='CONTROL_UNAVAILABLE';detail='BROWSER_PROFILE_STOPPED'}
  }
  if($code -eq 0){ return [pscustomobject]@{ok=$false;kind='SESSION_LOST';detail='DEEPESEEK_COMPOSER_NOT_VISIBLE'} }
  return [pscustomobject]@{ok=$false;kind='CONTROL_UNAVAILABLE';detail=('SNAPSHOT_EXIT_'+$code)}
}
$attempts=1
$result=Invoke-SnapshotProbe -Attempt 1
if(!$result.ok -and !$FixtureHealthy -and !$FixtureRecovery -and !$FixturePersistentFailure){
  # Bounded recovery only: documented start command is a no-op if already running.
  # Never closes browser, logs out/in, opens tabs, or changes credentials.
  $startLines=& openclaw browser start --browser-profile $profile 2>&1
  $startCode=$LASTEXITCODE
  $recovery=if($startCode -eq 0){'BROWSER_START_NOOP_OR_STARTED'}else{'BROWSER_START_FAILED'}
  $attempts=2
  $result=Invoke-SnapshotProbe -Attempt 2
} elseif(!$result.ok -and $FixtureRecovery){
  $recovery='FIXTURE_BOUNDED_START_ACTION'
  $attempts=2
  $result=Invoke-SnapshotProbe -Attempt 2
}
$status=if($result.ok){'AUTHENTICATED'}else{$result.kind}
[ordered]@{time=(Get-Date).ToString('o');browserProfile=$profile;browserSession=$status;detail=$result.detail;attempts=$attempts;recovery=$recovery;dispatch='NONE'} | ConvertTo-Json -Compress
if($FixtureHealthy -and $status -ne 'AUTHENTICATED'){exit 1}
if($FixtureRecovery -and ($status -ne 'AUTHENTICATED' -or $attempts -ne 2)){exit 1}
if($FixturePersistentFailure -and ($status -ne 'SESSION_LOST' -or $attempts -ne 1)){exit 1}
