# CST-DEV B001-06 distinct post-native generation QA wrapper.
# The existing OpenClaw gpt02-dev native exec may invoke this pinned file
# once ONLY after separate root/Owner/custodian release. Never auto-run.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$GenerationId)
$ErrorActionPreference='Stop'
$node='C:\Users\user\AppData\Local\OpenClaw\deps\node24-compatible\node-v24.22.1-win-x64\node.exe'
$child='C:\Users\user\ai-task-b00106-postnative-tools\scripts\dev\b00106-postnative-qa-child.mjs'
# icacls success alone is not proof that pre-existing explicit grants vanished.
function Confirm-B00106PrivateAcl {
  param([string]$Path,[string]$OwnerSid)
  $acl=Get-Acl -LiteralPath $Path -ErrorAction Stop
  foreach($rule in @($acl.Access)) {
    $identity=$rule.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
    if ($identity -notin @($OwnerSid,'S-1-5-18') -or
        $rule.AccessControlType -ne [System.Security.AccessControl.AccessControlType]::Allow) {
      throw 'B00106_POSTNATIVE_WITNESS_ACL_UNEXPECTED_PRINCIPAL'
    }
  }
}
if ($GenerationId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' -or
  $GenerationId -ceq '978fd789-c82f-487a-8a6c-ba5039f0bf5c') {
  [Console]::Error.WriteLine('B00106_POSTNATIVE_GENERATION_DENIED')
  exit 70
}
try {
  if (-not (Test-Path -LiteralPath $node -PathType Leaf) -or
    -not (Test-Path -LiteralPath $child -PathType Leaf)) {
    [Console]::Error.WriteLine('B00106_POSTNATIVE_TOOL_SOURCE_MISSING')
    exit 70
  }
  $env:AI_TASK_DEV_B00106_POSTNATIVE_QA_EXECUTE='true'
  & $node $child initial $GenerationId
  $actualChildExit = $LASTEXITCODE
  if ($null -eq $actualChildExit) {
    [Console]::Error.WriteLine('B00106_POSTNATIVE_NATIVE_EXIT_UNKNOWN')
    exit 70
  }
  # QA must fail with the frozen parser's actual 65; no silent success.
  if ($actualChildExit -ne 65) {
    [Console]::Error.WriteLine('B00106_POSTNATIVE_UNEXPECTED_CHILD_EXIT')
    exit 70
  }
  # Capture a separate, one-shot OS witness. This is proof of the direct
  # QA child status, NOT proof of the OpenClaw exec tool status or a result.
  $bridge='978fd789-c82f-487a-8a6c-ba5039f0bf5c'
  $source='3f4fd7d8bdfd9254e987b462eb93dc56da718299'
  $operationDir=Join-Path (Join-Path 'C:\Users\user\AppData\Local\AI-Core\b00106-postnative-generations' $bridge) $GenerationId
  $operationInfo=Get-Item -LiteralPath $operationDir -ErrorAction Stop
  if (-not $operationInfo.PSIsContainer -or
      ($operationInfo.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'B00106_POSTNATIVE_OPERATION_DIR_UNSAFE'
  }
  $instructionPath=Join-Path $operationDir 'initial-instruction.json'
  $qaArtifactPath=Join-Path $operationDir 'attempt1.json'
  $originalPath=Join-Path $operationDir 'original.json'
  foreach($filePath in @($instructionPath,$qaArtifactPath,$originalPath)) {
    $item=Get-Item -LiteralPath $filePath -ErrorAction Stop
    if ($item.PSIsContainer -or $item.Length -le 0 -or
        $item.Length -gt 1048576 -or
        ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw 'B00106_POSTNATIVE_WITNESS_SOURCE_UNSAFE'
    }
  }
  $instruction=Get-Content -LiteralPath $instructionPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $artifact=Get-Content -LiteralPath $qaArtifactPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($instruction.kind -cne 'B00106_POSTNATIVE_GENERATION_INSTRUCTION' -or
      $instruction.generationId -cne $GenerationId -or
      $instruction.operationDir -cne $operationDir -or
      $instruction.bridgeJobId -cne $bridge -or
      $instruction.sourceCommit -cne $source -or
      $artifact.kind -cne 'B00106_QA_FAILURE' -or
      $artifact.operationId -cne $bridge -or
      $artifact.sourceCommit -cne $source -or
      $artifact.exitCode -ne 65 -or
      $artifact.failureCode -cne 'JSON_PARSE_ERROR') {
    throw 'B00106_POSTNATIVE_WITNESS_SCOPE_CHANGED'
  }
  $witnessBase='C:\Users\user\AppData\Local\AI-Core\b00106-postnative-exit-witnesses'
  if (Test-Path -LiteralPath $witnessBase) {
    $baseInfo=Get-Item -LiteralPath $witnessBase -ErrorAction Stop
    if (-not $baseInfo.PSIsContainer -or
        ($baseInfo.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw 'B00106_POSTNATIVE_WITNESS_BASE_UNSAFE'
    }
  }
  $witnessRoot=Join-Path $witnessBase $bridge
  $witnessPath=Join-Path $witnessRoot ($GenerationId+'.json')
  if (Test-Path -LiteralPath $witnessPath) { throw 'B00106_POSTNATIVE_WITNESS_DUPLICATE' }
  $null=New-Item -ItemType Directory -Path $witnessRoot -Force -ErrorAction Stop
  $rootInfo=Get-Item -LiteralPath $witnessRoot -ErrorAction Stop
  if (-not $rootInfo.PSIsContainer -or
      ($rootInfo.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'B00106_POSTNATIVE_WITNESS_ROOT_UNSAFE'
  }
  $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if ($sid -notmatch '^S-1-5-(?:[0-9]+-)+[0-9]+$') {
    throw 'B00106_POSTNATIVE_WITNESS_OWNER_UNVERIFIED'
  }
  & icacls.exe $witnessRoot '/inheritance:r' '/grant:r' ('*{0}:(OI)(CI)(F)' -f $sid) '*S-1-5-18:(OI)(CI)(F)' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'B00106_POSTNATIVE_WITNESS_ACL_DENIED' }
  Confirm-B00106PrivateAcl -Path $witnessRoot -OwnerSid $sid
  $payload=[ordered]@{
    kind='B00106_POSTNATIVE_DIRECT_CHILD_EXIT_WITNESS'
    version=1
    generationId=$GenerationId
    bridgeJobId=$bridge
    sourceCommit=$source
    oldNativeRunId=$instruction.oldNativeRunId
    sessionKey=$instruction.sessionKey
    rootReleaseSha256=$instruction.release.rootReleaseSha256
    instructionSha256=(Get-FileHash -LiteralPath $instructionPath -Algorithm SHA256).Hash.ToLowerInvariant()
    qaArtifactSha256=(Get-FileHash -LiteralPath $qaArtifactPath -Algorithm SHA256).Hash.ToLowerInvariant()
    originalSha256=(Get-FileHash -LiteralPath $originalPath -Algorithm SHA256).Hash.ToLowerInvariant()
    recordedAt=[DateTime]::UtcNow.ToString('o')
    childExitCode=$actualChildExit
    wrapperPlannedExitCode=$actualChildExit
    measurementSource='PINNED_WINDOWS_POWERSHELL_WRAPPER'
    nativeToolExecExitVerified=$false
    grantsClaim=$false
    grantsResult=$false
    grantsAck=$false
    releaseDecision='NO_GO'
  }
  $content=($payload | ConvertTo-Json -Compress -Depth 6)+"`n"
  $bytes=[System.Text.UTF8Encoding]::new($false).GetBytes($content)
  $stream=[System.IO.FileStream]::new($witnessPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try {
    $stream.Write($bytes,0,$bytes.Length)
    $stream.Flush($true)
  } finally { $stream.Dispose() }
  & icacls.exe $witnessPath '/inheritance:r' '/grant:r' ('*{0}:(F)' -f $sid) '*S-1-5-18:(F)' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'B00106_POSTNATIVE_WITNESS_FILE_ACL_DENIED' }
  Confirm-B00106PrivateAcl -Path $witnessPath -OwnerSid $sid
  # Never let ACL/metadata operations mask the previously captured child 65.
  # No result, ACK, claim or OpenClaw call is made by this witness.
  exit $actualChildExit
} catch {
  [Console]::Error.WriteLine('B00106_POSTNATIVE_QA_WRAPPER_BLOCKED')
  exit 70
}
