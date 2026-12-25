param([string]$FailureCode='EXECUTOR_UNAVAILABLE',[string]$Summary='OpenClaw/DeepSeek requires Human review')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$icon=New-Object System.Windows.Forms.NotifyIcon
try {
  $icon.Icon=[System.Drawing.SystemIcons]::Warning
  $icon.BalloonTipTitle='CST - DS-PCHP-004: HUMAN ACTION REQUIRED'
  $safe=($Summary -replace '[\r\n]+',' ').Trim()
  if($safe.Length -gt 180){$safe=$safe.Substring(0,180)}
  $icon.BalloonTipText=($FailureCode+': '+$safe)
  $icon.BalloonTipIcon=[System.Windows.Forms.ToolTipIcon]::Warning
  $icon.Visible=$true
  $icon.ShowBalloonTip(12000)
  Start-Sleep -Seconds 3
  if(-not $icon.Visible){throw 'NotifyIcon not visible'}
  'LOCAL_HUMAN_POPUP_ACCEPTED'
} finally { $icon.Dispose() }
