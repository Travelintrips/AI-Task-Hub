# CST-DEV B001-06 distinct post-native generation QA wrapper.
# The existing OpenClaw gpt02-dev native exec may invoke this pinned file
# once ONLY after separate root/Owner/custodian release. Never auto-run.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$GenerationId)
$ErrorActionPreference='Stop'
$node='C:\Users\user\AppData\Local\OpenClaw\deps\node24-compatible\node-v24.22.1-win-x64\node.exe'
$child='C:\Users\user\ai-task-b00106-postnative-tools\scripts\dev\b00106-postnative-qa-child.mjs'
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
  # Do not print, pipe or run any successful command after the child process.
  exit $actualChildExit
} catch {
  [Console]::Error.WriteLine('B00106_POSTNATIVE_QA_WRAPPER_BLOCKED')
  exit 70
}
