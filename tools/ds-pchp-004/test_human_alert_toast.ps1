$ErrorActionPreference='Stop'
$script=Join-Path $PSScriptRoot 'human-alert-toast.ps1'
$out=& powershell.exe -NoProfile -NonInteractive -File $script -FailureCode 'SYNTHETIC_TEST' -Summary 'Synthetic popup integration test.'
if($LASTEXITCODE -ne 0 -or $out -notcontains 'LOCAL_HUMAN_POPUP_ACCEPTED'){throw 'local Human popup test failed'}
'LOCAL_HUMAN_POPUP_TEST_PASS'
