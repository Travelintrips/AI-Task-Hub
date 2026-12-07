# CST-DEV B001-06: explicit, one-time paid advisory review. OFF unless -RunPaidReview.
# Do not run with a shared OAuth profile. No permanent credential storage.
param([switch]$RunPaidReview)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$source = Join-Path $repo 'scripts\dev\b00106-oc-bound-review-envelope.mjs'
$script = Join-Path $repo 'scripts\dev\b00106-paid-review-once.mjs'
$node = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.openclaw\tools\cli-node\tools\node\node.exe'
$openclaw = Join-Path $env:APPDATA 'npm\node_modules\openclaw\openclaw.mjs'
$output = Join-Path $env:LOCALAPPDATA 'AI-Core\b00106-paid-review-results'
if (-not (Test-Path $node) -or -not (Test-Path $openclaw)) {
    throw 'B00106_REVIEW_NODE_OR_OPENCLAW_NOT_AVAILABLE'
}
$sha = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()
if (-not $RunPaidReview) {
    & $node $script $repo $sha $output
    exit $LASTEXITCODE
}
$dirty = & git -C $repo status --porcelain
if ($LASTEXITCODE -ne 0 -or $dirty) {
    throw 'B00106_REVIEW_REQUIRES_CLEAN_PINNED_WORKTREE'
}
# The only key accepted is a dedicated OpenAI Platform API key, never OAuth.
$secure = Read-Host 'Paste dedicated B001-06 OpenAI Platform API key (hidden)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $env:B00106_REVIEW_OPENAI_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    $env:B00106_PAID_REVIEW_ENABLED = '1'
    $env:B00106_OPENCLAW_CLI = $openclaw
    & $node $script $repo $sha $output
    $status = $LASTEXITCODE
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    Remove-Item Env:\B00106_REVIEW_OPENAI_API_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:\B00106_PAID_REVIEW_ENABLED -ErrorAction SilentlyContinue
    Remove-Item Env:\B00106_OPENCLAW_CLI -ErrorAction SilentlyContinue
}
exit $status
