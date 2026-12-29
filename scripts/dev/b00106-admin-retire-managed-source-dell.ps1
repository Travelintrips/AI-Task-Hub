# Fixed historical managed source retirement. No arbitrary source/destination,
# shared ACL edits, execution-policy changes, task changes or deletes.
# Requires the administrator's successful protected historical archive first.
[CmdletBinding()]
param([switch]$ApplyRetirement)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$parent='978fd789-c82f-487a-8a6c-ba5039f0bf5c'
$run='3974e24f-803f-44d5-8f92-94632e1ed161'
$sha='3f4fd7d8bdfd9254e987b462eb93dc56da718299'
$base='C:\ProgramData\CST-B00106-Retired'
$archive=Join-Path $base $parent
$src='C:\Users\user\AppData\Local\AI-Core\b00106-source\'+$sha
$dest=Join-Path $archive ('retired-source-'+$sha)
$manifestPath=Join-Path $archive 'archive-manifest.json'
$reportPath=Join-Path $archive 'retirement-manifest.json'
$expected=@{
 'source-manifest.json'='4bce358b95d7febce9dcf5a66c225668d393f0bf276f1bc55eb1c4591321dab8'
 'artifacts\api-server\src\lib\b00106-openai-solution.mjs'='6c998e5739f4f46dc1f0b4fff178595afc9106fa2f72b3c841d7e3db75e0c010'
 'scripts\dev\b00106-openai-solution-worker.mjs'='8598737684d02b0534785f8efa62aace572fbb2048c1de9a7b65d976da5261da'
 'scripts\dev\b00106-qa-operation.mjs'='fdf1efb6569dd6b6fc699d705111431cf8d99b17361956e19678badea4e77f1f'
}
$directories=@('artifacts','artifacts\api-server','artifacts\api-server\src','artifacts\api-server\src\lib','scripts','scripts\dev')
$archiveSha='8fcf4ae06257a100f222df6b17d5a2c53f14b5f3849734d9f6167f72a494492b'
$trusted=@('S-1-5-18','S-1-5-32-544')
$adminSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
$systemSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$me=[Security.Principal.WindowsIdentity]::GetCurrent()
$elevated=(New-Object Security.Principal.WindowsPrincipal($me)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
function CheckPath([string]$path){
 $x=Get-Item -LiteralPath $path -Force
 while($null -ne $x){
  if(($x.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'REPARSE_PATH_DENIED'}
  if($x -is [IO.FileInfo]){$x=$x.Directory}else{$x=$x.Parent}
 }
}
function CheckAcl([string]$path){
 CheckPath $path
 $acl=Get-Acl -LiteralPath $path
 $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
 $rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
 if($owner -notin $trusted -or !$acl.AreAccessRulesProtected -or $rules.Count -ne 2){throw 'PROTECTED_ARCHIVE_ACL_REQUIRED'}
 foreach($r in $rules){
  if($r.IdentityReference.Value -notin $trusted -or $r.IsInherited -or $r.AccessControlType -ne 'Allow' -or $r.FileSystemRights -ne 'FullControl'){throw 'PROTECTED_ARCHIVE_ACL_REQUIRED'}
 }
 if(@($rules|ForEach-Object {$_.IdentityReference.Value}|Sort-Object -Unique).Count -ne 2){throw 'ACL_PRINCIPAL_DUPLICATE'}
}
function NewAcl([bool]$directory){
 if($directory){$a=New-Object Security.AccessControl.DirectorySecurity}else{$a=New-Object Security.AccessControl.FileSecurity}
 $a.SetOwner($adminSid);$a.SetAccessRuleProtection($true,$false)
 foreach($sid in @($adminSid,$systemSid)){
  if($directory){$rule=New-Object Security.AccessControl.FileSystemAccessRule($sid,[Security.AccessControl.FileSystemRights]::FullControl,[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit',[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)}
  else{$rule=New-Object Security.AccessControl.FileSystemAccessRule($sid,[Security.AccessControl.FileSystemRights]::FullControl,[Security.AccessControl.AccessControlType]::Allow)}
  $a.AddAccessRule($rule)
 }
 return $a
}
function HashFile([string]$path){
 CheckPath $path
 $f=Get-Item -LiteralPath $path -Force
 if($f.PSIsContainer -or $f.Length -lt 1 -or $f.Length -gt 1048576){throw 'FILE_SHAPE_DENIED'}
 return (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
}
function CheckTree([string]$root){
 CheckPath $root
 $items=@(Get-ChildItem -LiteralPath $root -Recurse -Force)
 if(@($items|Where-Object {($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0}).Count){throw 'SOURCE_REPARSE_DENIED'}
 $files=@($items|Where-Object {!$_.PSIsContainer}|ForEach-Object {$_.FullName.Substring($root.Length+1)})
 $dirs=@($items|Where-Object {$_.PSIsContainer}|ForEach-Object {$_.FullName.Substring($root.Length+1)})
 if(@(Compare-Object ($expected.Keys|Sort-Object) ($files|Sort-Object)).Count -ne 0 -or @(Compare-Object ($directories|Sort-Object) ($dirs|Sort-Object)).Count -ne 0){throw 'FROZEN_SOURCE_INVENTORY_CHANGED'}
 foreach($n in $expected.Keys){if((HashFile (Join-Path $root $n)) -ne $expected[$n]){throw 'FROZEN_SOURCE_HASH_CHANGED'}}
}
function CheckProgramDataParent {
 foreach($path in @('C:\','C:\ProgramData')){
  CheckPath $path;$acl=Get-Acl -LiteralPath $path
  if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin (@($trusted)+@('S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))){throw 'ARCHIVE_PARENT_OWNER_UNTRUSTED'}
  $bad=[Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  foreach($r in @($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))){
   if($r.AccessControlType -eq 'Allow' -and $r.IdentityReference.Value -notin $trusted -and ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0 -and ($r.FileSystemRights -band $bad) -ne 0){throw 'ARCHIVE_PARENT_CAN_BE_REPLACED'}
  }
 }
}
function ProtectTree([string]$root){
 CheckTree $root
 Set-Acl -LiteralPath $root -AclObject (NewAcl $true)
 foreach($n in $directories){Set-Acl -LiteralPath (Join-Path $root $n) -AclObject (NewAcl $true)}
 foreach($n in $expected.Keys){Set-Acl -LiteralPath (Join-Path $root $n) -AclObject (NewAcl $false)}
 CheckAcl $root
 foreach($n in @($directories)+@($expected.Keys)){CheckAcl (Join-Path $root $n)}
 CheckTree $root
}
function CheckLaunchers {
 $all=@(Get-CimInstance Win32_Process);$ignore=@($PID);$cursor=$PID
 for($i=0;$i -lt 16;$i++){ $p=$all|Where-Object {$_.ProcessId -eq $cursor}|Select-Object -First 1;if(!$p -or !$p.ParentProcessId){break};$cursor=$p.ParentProcessId;$ignore+=$cursor}
 $pattern=$parent+'|'+$run+'|'+$sha
 $hits=@($all|Where-Object {$_.ProcessId -notin $ignore -and $_.CommandLine -and $_.CommandLine -match $pattern})
 $services=@(Get-CimInstance Win32_Service|Where-Object {$_.PathName -match $pattern})
 $tasks=@(Get-ScheduledTask|Where-Object {$_.State -ne 'Disabled' -and (($_.Actions|ForEach-Object {
  $a=$_;$exe=if($a.PSObject.Properties['Execute']){[string]$a.Execute}else{''};$args=if($a.PSObject.Properties['Arguments']){[string]$a.Arguments}else{''};$exe+' '+$args
 }) -join ' ') -match $pattern})
 if($hits.Count -or $services.Count -or $tasks.Count){throw 'MANAGED_LEGACY_LAUNCHER_STILL_PRESENT'}
}
if($env:COMPUTERNAME -ne 'DELL'){throw 'EXACT_DELL_HOST_REQUIRED'}
if(!$elevated){throw 'EXISTING_ELEVATED_ADMINISTRATOR_REQUIRED'}
CheckProgramDataParent;CheckAcl $base;CheckAcl $archive;CheckAcl $manifestPath
if((HashFile $manifestPath) -ne $archiveSha){throw 'OWNER_ARCHIVE_RECEIPT_CHANGED'}
CheckLaunchers
$haveSource=Test-Path -LiteralPath $src
$haveDest=Test-Path -LiteralPath $dest
if($haveSource -eq $haveDest){throw 'EXACT_ONE_SOURCE_LOCATION_REQUIRED'}
if($haveSource){CheckTree $src}else{CheckTree $dest;CheckAcl $dest}
if(!$ApplyRetirement){
 [pscustomobject]@{Status='MANAGED_SOURCE_RETIREMENT_PREFLIGHT_PASS';FrozenFiles=4;OriginalManagedSourcePresent=$haveSource;ProtectedSourcePresent=$haveDest;ArchiveManifestSha256=$archiveSha;ReleaseDecision='NO_GO'}|ConvertTo-Json -Compress;return
}
if($haveSource){
 # Restrict only the exact reviewed legacy tree before moving it. If the
 # operation is interrupted the source stays at one of two known locations,
 # still intact. No delete or overwrite of any path.
 ProtectTree $src
 CheckLaunchers
 [IO.Directory]::Move($src,$dest)
}
ProtectTree $dest
if(Test-Path -LiteralPath $src){throw 'LEGACY_MANAGED_PATH_RECREATED'}
CheckLaunchers
$files=[ordered]@{};foreach($n in ($expected.Keys|Sort-Object)){$files[$n.Replace('\','/')]=$expected[$n]}
$report=[ordered]@{kind='B00106_MANAGED_SOURCE_RETIREMENT_V1';version=1;host='DELL';parentBridgeId=$parent;originalNativeRunId=$run;frozenSourceCommit=$sha;archiveManifestSha256=$archiveSha;sourceFiles=$files;legacyManagedPathAbsent=$true;protectedSourceAclVerified=$true;originalEvidencePreserved=$true;oldProcessCount=0;oldServiceCount=0;exactEnabledTaskCount=0;scope='MANAGED_EXECUTION_ONLY';arbitraryOsExecutionExcluded=$false;grantsClaim=$false;grantsExecution=$false;grantsAck=$false;releaseDecision='NO_GO'}
$bytes=(New-Object Text.UTF8Encoding($false)).GetBytes(($report|ConvertTo-Json -Depth 6 -Compress)+[char]10)
if(Test-Path -LiteralPath $reportPath){
 CheckAcl $reportPath
 $old=[Convert]::ToBase64String([IO.File]::ReadAllBytes($reportPath));if($old -cne [Convert]::ToBase64String($bytes)){throw 'RETIREMENT_REPORT_CHANGED'}
}else{
 $f=[IO.File]::Open($reportPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$f.Write($bytes,0,$bytes.Length);$f.Flush($true)}finally{$f.Dispose()}
 Set-Acl -LiteralPath $reportPath -AclObject (NewAcl $false)
}
CheckAcl $reportPath
[pscustomobject]@{Status='MANAGED_LEGACY_SOURCE_RETIRED_PASS';FrozenFiles=4;Archive=$dest;ArchiveManifestSha256=$archiveSha;RetirementManifestSha256=(HashFile $reportPath);OriginalEvidencePreserved=$true;LegacyManagedPathAbsent=$true;ProtectedSourceAclVerified=$true;ArbitraryOsExecutionExcluded=$false;ReleaseDecision='NO_GO';RetirementManifest=$report}|ConvertTo-Json -Depth 7 -Compress
