# CST-DEV B001-06, synthetic exit-code propagation only.
# NO OpenClaw, no real QA fixture, no claim, no worker, no credentials.
# This is a Windows proof of the PowerShell exit-code forwarding mechanism.
param(
  [ValidateSet('Synthetic65')]
  [string]$Mode = 'Synthetic65'
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($Mode -ne 'Synthetic65') {
  throw 'B00106_EXIT_WRAPPER_MODE_DENIED'
}
# Multiple node.exe installations may exist (system Node and portable OpenClaw).
# Choose exactly one executable; never let PowerShell stringify an array.
$node = @(Get-Command node.exe -CommandType Application -All -ErrorAction Stop) |
  Select-Object -First 1 -ExpandProperty Source
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) {
  throw 'B00106_SYNTHETIC_NODE_NOT_FOUND'
}
# Invoke a harmless disposable child which exits 65 by construction.
& $node -e 'process.exit(65)'
# CRITICAL: Capture the OS child status before ANY subsequent native command.
[int]$childExit = $LASTEXITCODE
if ($childExit -ne 65) {
  throw 'B00106_SYNTHETIC_CHILD_EXIT_CHANGED'
}
[pscustomobject]@{
  kind = 'B00106_WINDOWS_CHILD_EXIT_PROPAGATION_PROBE'
  mode = 'Synthetic65'
  childExitCode = $childExit
  shell = 'PowerShell'
  createsWorker = $false
  grantsClaim = $false
  grantsAck = $false
} | ConvertTo-Json -Compress
# Without this explicit exit, a trailing successful command can mask 65 as 0.
exit $childExit
